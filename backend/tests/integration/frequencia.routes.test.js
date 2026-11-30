jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));

const request = require('supertest');
const app = require('../../src/app');
const { query, encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { comoPerfil } = require('../helpers/autenticacao');
const { esperarSemCpfCompleto } = require('../helpers/varreduraCpf');
const { criarUsuario, criarProjeto, criarAtividade, criarBeneficiario, criarFrequencia } = require('../helpers/fabricas');
const { completarCpf } = require('../../src/utils/cpf');
const { dataDeHoje } = require('../../src/utils/validacao');
const { somarDias } = require('../../src/services/frequencia');

const HOJE = dataDeHoje();
const u = {};
let projeto;
let atividade;
let maria;
let joao;
let rita;

async function vincular(beneficiario, projetoId = projeto.id, entrada = '2026-01-01') {
  await query('INSERT INTO beneficiario_projeto (beneficiario_id, projeto_id, data_entrada) VALUES ($1, $2, $3)', [beneficiario.id, projetoId, entrada]);
}

beforeEach(async () => {
  await limparBanco();
  for (const perfil of ['admin', 'supervisor', 'operador', 'visualizador']) {
    u[perfil] = await criarUsuario({ perfil, nome: `Pessoa ${perfil}` });
  }
  projeto = await criarProjeto({ nome: 'Reforço', status: 'em_andamento', data_inicio: '2026-01-01', data_fim: null });
  atividade = await criarAtividade({ projeto_id: projeto.id, nome: 'Aula 1', data: '2026-03-10', turno: 'tarde' });
  maria = await criarBeneficiario({ nome: 'Maria', cpf: completarCpf('123456789') });
  joao = await criarBeneficiario({ nome: 'João' });
  rita = await criarBeneficiario({ nome: 'Rita' });
  for (const b of [maria, joao, rita]) await vincular(b);
});
afterAll(encerrar);

const como = (perfil, req) => comoPerfil(req, perfil, u[perfil].id);
const chamada = (dados, perfil = 'operador') => como(perfil, request(app).post('/api/frequencia')).send(dados);
const lote = (registros, atividadeId = atividade.id) => ({ atividade_id: atividadeId, registros });
async function totalDeRegistros() {
  const { rows } = await query('SELECT count(*)::int AS total FROM frequencia');
  return rows[0].total;
}

describe('POST /api/frequencia — chamada em lote (RF25)', () => {
  test('cria todos os registros, com registrado_por = usuário da sessão', async () => {
    const res = await chamada(lote([
      { beneficiario_id: maria.id, status: 'presente' },
      { beneficiario_id: joao.id, status: 'falta' },
      { beneficiario_id: rita.id, status: 'falta_justificada', justificativa: 'Atestado médico' },
    ]));
    expect(res.status).toBe(201);
    expect(res.body.dados).toHaveLength(3);
    expect(res.body.dados[0]).toMatchObject({
      atividade_id: atividade.id, atividade_nome: 'Aula 1', atividade_data: '2026-03-10', atividade_turno: 'tarde',
      projeto_nome: 'Reforço', beneficiario_nome: 'Maria', beneficiario_cpf: '***.456.789-**',
      status: 'presente', justificativa: null, registrado_por: u.operador.id, registrado_por_nome: 'Pessoa operador',
    });
    esperarSemCpfCompleto(res);
  });

  test('registrado_por no corpo é ignorado', async () => {
    const res = await chamada(lote([{ beneficiario_id: maria.id, status: 'presente', registrado_por: u.admin.id }]));
    expect(res.body.dados[0].registrado_por).toBe(u.operador.id);
  });

  test('UM item inválido faz o lote inteiro falhar, com o erro indexado (regra 9)', async () => {
    const res = await chamada(lote([
      { beneficiario_id: maria.id, status: 'presente' },
      { beneficiario_id: joao.id, status: 'falta', justificativa: 'não pode' },
      { beneficiario_id: rita.id, status: 'falta_justificada' },
      { beneficiario_id: maria.id, status: 'presente' },
      { status: 'atrasado' },
    ]));
    expect(res.status).toBe(400);
    expect(res.body.erro.campos).toEqual({
      'registros[1].justificativa': 'só é aceita para falta_justificada',
      'registros[2].justificativa': 'obrigatória para falta_justificada',
      'registros[3].beneficiario_id': 'repetido no lote',
      'registros[4].beneficiario_id': 'obrigatório',
      'registros[4].status': expect.stringMatching(/valor inválido/),
    });
    expect(await totalDeRegistros()).toBe(0);
  });

  test('lote vazio ou com mais de 200 itens → 400', async () => {
    expect((await chamada(lote([]))).body.erro.campos.registros).toMatch(/1 a 200/);
    const grande = Array.from({ length: 201 }, (_, i) => ({ beneficiario_id: i + 1, status: 'presente' }));
    expect((await chamada(lote(grande))).status).toBe(400);
  });

  test('falha no meio da gravação desfaz tudo (rollback)', async () => {
    // Uma restrição temporária faz o banco recusar só o ÚLTIMO item (justificativa 'FALHAR'), depois que
    // os dois primeiros já foram gravados na transação. Prova que o lote é tudo ou nada.
    await query("ALTER TABLE frequencia ADD CONSTRAINT teste_falha CHECK (justificativa IS DISTINCT FROM 'FALHAR')");
    try {
      const res = await chamada(lote([
        { beneficiario_id: maria.id, status: 'presente' },
        { beneficiario_id: joao.id, status: 'presente' },
        { beneficiario_id: rita.id, status: 'falta_justificada', justificativa: 'FALHAR' },
      ]));
      expect(res.status).toBe(400);
      expect(await totalDeRegistros()).toBe(0);
    } finally {
      await query('ALTER TABLE frequencia DROP CONSTRAINT teste_falha');
    }
  });

  test('beneficiário inexistente → 400; inativo ou sem vínculo → 409 indexado; nada gravado', async () => {
    const semVinculo = await criarBeneficiario({ nome: 'Sem vínculo' });
    const inativo = await criarBeneficiario({ nome: 'Inativo', ativo: false });
    await vincular(inativo);

    const inexistente = await chamada(lote([{ beneficiario_id: maria.id, status: 'presente' }, { beneficiario_id: 99999, status: 'presente' }]));
    expect(inexistente.status).toBe(400);
    expect(inexistente.body.erro.campos).toEqual({ 'registros[1].beneficiario_id': 'beneficiário não encontrado' });

    const impedido = await chamada(lote([
      { beneficiario_id: maria.id, status: 'presente' },
      { beneficiario_id: semVinculo.id, status: 'presente' },
      { beneficiario_id: inativo.id, status: 'presente' },
    ]));
    expect(impedido.status).toBe(409);
    expect(impedido.body.erro.campos).toEqual({
      'registros[1].beneficiario_id': 'sem vínculo com o projeto na data da atividade',
      'registros[2].beneficiario_id': 'beneficiário inativo',
    });
    expect(await totalDeRegistros()).toBe(0);
  });

  test('vínculo encerrado antes da data da atividade → 409', async () => {
    await query("UPDATE beneficiario_projeto SET data_saida = '2026-02-28' WHERE beneficiario_id = $1", [maria.id]);
    expect((await chamada(lote([{ beneficiario_id: maria.id, status: 'presente' }]))).status).toBe(409);
  });

  test('regra 6: quem já tem marcação → 409 listando quem; nada do lote é gravado', async () => {
    await criarFrequencia({ atividade_id: atividade.id, beneficiario_id: joao.id, registrado_por: u.operador.id });
    const res = await chamada(lote([{ beneficiario_id: maria.id, status: 'presente' }, { beneficiario_id: joao.id, status: 'falta' }]));
    expect(res.status).toBe(409);
    expect(res.body.erro.campos).toEqual({ 'registros[1].beneficiario_id': 'já tem frequência nesta atividade' });
    expect(await totalDeRegistros()).toBe(1);
  });

  test('regra 2: atividade futura → 400; atividade inexistente → 400', async () => {
    const futura = await criarAtividade({ projeto_id: projeto.id, data: somarDias(HOJE, 1) });
    expect((await chamada(lote([{ beneficiario_id: maria.id, status: 'presente' }], futura.id))).body.erro.campos)
      .toEqual({ atividade_id: 'não é possível registrar frequência de atividade futura' });
    expect((await chamada(lote([{ beneficiario_id: maria.id, status: 'presente' }], 99999))).body.erro.campos)
      .toEqual({ atividade_id: 'atividade não encontrada' });
  });

  test('regra 1: projeto pendente ou cancelado → 409; concluído aceita até 30 dias depois do fim', async () => {
    const registrosMaria = [{ beneficiario_id: maria.id, status: 'presente' }];
    for (const status of ['pendente', 'cancelado']) {
      await query('UPDATE projeto SET status = $1 WHERE id = $2', [status, projeto.id]);
      expect((await chamada(lote(registrosMaria))).status).toBe(409);
    }

    await query("UPDATE projeto SET status = 'concluido', data_fim = $1 WHERE id = $2", [somarDias(HOJE, -30), projeto.id]);
    expect((await chamada(lote(registrosMaria))).status).toBe(201);

    const outra = await criarAtividade({ projeto_id: projeto.id, data: '2026-03-11' });
    await query("UPDATE projeto SET data_fim = $1 WHERE id = $2", [somarDias(HOJE, -31), projeto.id]);
    expect((await chamada(lote(registrosMaria, outra.id))).status).toBe(409);
  });

  test('visualizador → 403; sem sessão → 401', async () => {
    expect((await chamada(lote([{ beneficiario_id: maria.id, status: 'presente' }]), 'visualizador')).status).toBe(403);
    expect((await request(app).post('/api/frequencia').send({})).status).toBe(401);
  });
});

describe('consultas (RF26)', () => {
  let outraAtividade;
  beforeEach(async () => {
    outraAtividade = await criarAtividade({ projeto_id: projeto.id, nome: 'Aula 2', data: '2026-04-15', turno: 'manha' });
    const reg = (a, b, status) => criarFrequencia({
      atividade_id: a.id, beneficiario_id: b.id, registrado_por: u.operador.id, status,
      justificativa: status === 'falta_justificada' ? 'Atestado' : null,
    });
    await reg(atividade, maria, 'presente');
    await reg(atividade, rita, 'falta');
    await reg(outraAtividade, maria, 'falta_justificada');
  });

  const listar = (params = '', perfil = 'operador') => como(perfil, request(app).get(`/api/frequencia${params}`));
  const resumo = (res) => res.body.dados.map((r) => `${r.atividade_nome}:${r.beneficiario_nome}:${r.status}`);

  test('lista pela data da atividade, mais recentes primeiro, sem CPF completo', async () => {
    const res = await listar();
    expect(res.status).toBe(200);
    expect(resumo(res)).toEqual(['Aula 2:Maria:falta_justificada', 'Aula 1:Rita:falta', 'Aula 1:Maria:presente']);
    esperarSemCpfCompleto(res);
  });

  test.each([
    [() => `?beneficiario_id=${maria.id}`, ['Aula 2:Maria:falta_justificada', 'Aula 1:Maria:presente']],
    [() => `?atividade_id=${atividade.id}&status=falta`, ['Aula 1:Rita:falta']],
    [() => '?data_inicio=2026-04-01&data_fim=2026-04-30', ['Aula 2:Maria:falta_justificada']],
    [() => '?turno=tarde', ['Aula 1:Rita:falta', 'Aula 1:Maria:presente']],
    [() => `?projeto_id=${projeto.id}&beneficiario_id=${rita.id}`, ['Aula 1:Rita:falta']],
  ])('filtro %#', async (params, esperado) => {
    expect(resumo(await listar(params()))).toEqual(esperado);
  });

  test('com ?atividade_id= a lista é a chamada: em ordem de nome', async () => {
    const res = await listar(`?atividade_id=${atividade.id}`);
    expect(res.body.dados.map((r) => r.beneficiario_nome)).toEqual(['Maria', 'Rita']);
  });

  test('visualizador → 403 na lista e no detalhe', async () => {
    expect((await listar('', 'visualizador')).status).toBe(403);
    expect((await como('visualizador', request(app).get('/api/frequencia/1'))).status).toBe(403);
  });
});

describe('PUT /api/frequencia/:id — correção (RF29)', () => {
  let registro;
  beforeEach(async () => {
    registro = await criarFrequencia({ atividade_id: atividade.id, beneficiario_id: maria.id, registrado_por: u.operador.id, status: 'falta' });
  });
  const corrigir = (dados, perfil = 'supervisor', usuarioId = u[perfil].id) =>
    comoPerfil(request(app).put(`/api/frequencia/${registro.id}`), perfil, usuarioId).send(dados);

  test('corrige, grava UMA auditoria e mantém registrado_por e registrado_em', async () => {
    const res = await corrigir({ status: 'falta_justificada', justificativa: 'Atestado' });
    expect(res.status).toBe(200);
    expect(res.body.dados).toMatchObject({ status: 'falta_justificada', justificativa: 'Atestado', registrado_por: u.operador.id });
    expect(new Date(res.body.dados.registrado_em).getTime()).toBe(new Date(registro.registrado_em).getTime());

    const detalhe = await como('operador', request(app).get(`/api/frequencia/${registro.id}`));
    expect(detalhe.body.dados.correcoes).toEqual([expect.objectContaining({
      acao: 'corrigir', usuario_id: u.supervisor.id,
      detalhes: { antes: { status: 'falta', justificativa: null }, depois: { status: 'falta_justificada', justificativa: 'Atestado' } },
    })]);
  });

  test('corrigir para outro status apaga a justificativa', async () => {
    await corrigir({ status: 'falta_justificada', justificativa: 'Atestado' });
    expect((await corrigir({ status: 'presente' })).body.dados.justificativa).toBeNull();
  });

  test('sem mudança → 200 sem auditoria; regras da justificativa valem na correção', async () => {
    expect((await corrigir({ status: 'falta' })).status).toBe(200);
    const { rows } = await query("SELECT count(*)::int AS total FROM log_auditoria WHERE acao = 'corrigir'");
    expect(rows[0].total).toBe(0);
    expect((await corrigir({ status: 'falta_justificada' })).status).toBe(400);
  });

  test('operador → 403; inexistente → 404', async () => {
    expect((await corrigir({ status: 'presente' }, 'operador')).status).toBe(403);
    expect((await comoPerfil(request(app).put('/api/frequencia/99999'), 'supervisor', u.supervisor.id).send({ status: 'presente' })).status).toBe(404);
  });

  test('falha na auditoria desfaz a correção', async () => {
    expect((await corrigir({ status: 'presente' }, 'supervisor', 999999)).status).toBe(409);
    const { rows } = await query('SELECT status FROM frequencia WHERE id = $1', [registro.id]);
    expect(rows[0].status).toBe('falta');
  });
});
