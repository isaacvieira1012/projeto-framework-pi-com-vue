jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));

const request = require('supertest');
const app = require('../../src/app');
const { query, encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { comoPerfil } = require('../helpers/autenticacao');
const { esperarSemCpfCompleto } = require('../helpers/varreduraCpf');
const { criarUsuario, criarUnidade, criarProjeto, criarBeneficiario, criarAtendimento } = require('../helpers/fabricas');
const { completarCpf } = require('../../src/utils/cpf');
const { dataDeHoje } = require('../../src/utils/validacao');

const CPF_MARIA = completarCpf('123456789');
const AMANHA = (() => { const d = new Date(); d.setDate(d.getDate() + 1); return dataDeHoje(d); })();

const u = {};
let unidade;
let projeto;
let maria;

beforeEach(async () => {
  await limparBanco();
  for (const perfil of ['admin', 'supervisor', 'operador', 'visualizador']) {
    u[perfil] = await criarUsuario({ perfil, nome: `Pessoa ${perfil}` });
  }
  unidade = await criarUnidade({ nome: 'Unidade Centro' });
  projeto = await criarProjeto({ nome: 'Reforço', unidade_id: unidade.id, status: 'em_andamento' });
  maria = await criarBeneficiario({ nome: 'Maria', cpf: CPF_MARIA });
  await query('INSERT INTO beneficiario_projeto (beneficiario_id, projeto_id, data_entrada) VALUES ($1, $2, $3)', [maria.id, projeto.id, '2026-01-01']);
});
afterAll(encerrar);

const como = (perfil, req) => comoPerfil(req, perfil, u[perfil].id);
const corpo = (extra = {}) => ({
  beneficiario_id: maria.id, projeto_id: projeto.id, unidade_id: unidade.id,
  data: '2026-03-10', tipo: 'psicologico', situacao: 'concluido', observacoes: 'Primeira escuta', ...extra,
});
const registrar = (dados, perfil = 'operador') => como(perfil, request(app).post('/api/atendimentos')).send(dados);

async function auditoria(acao) {
  const { rows } = await query('SELECT usuario_id, acao, detalhes FROM log_auditoria WHERE acao = $1 ORDER BY id', [acao]);
  return rows.map((linha) => ({ ...linha, detalhes: JSON.parse(linha.detalhes) }));
}

describe('POST /api/atendimentos (RF24)', () => {
  test('o operador registra em nome próprio; resposta com nomes e CPF mascarado', async () => {
    const res = await registrar(corpo());
    expect(res.status).toBe(201);
    expect(res.body.dados).toMatchObject({
      beneficiario_nome: 'Maria', beneficiario_cpf: '***.456.789-**', projeto_nome: 'Reforço',
      unidade_nome: 'Unidade Centro', responsavel_id: u.operador.id, responsavel_nome: 'Pessoa operador',
      data: '2026-03-10', tipo: 'psicologico', situacao: 'concluido',
    });
    esperarSemCpfCompleto(res);
  });

  test('responsavel_id mandado pelo operador é ignorado; supervisor pode registrar por outra pessoa', async () => {
    expect((await registrar(corpo({ responsavel_id: u.admin.id }))).body.dados.responsavel_id).toBe(u.operador.id);
    expect((await registrar(corpo({ responsavel_id: u.operador.id }), 'supervisor')).body.dados.responsavel_id).toBe(u.operador.id);
  });

  test('sem projeto = serviço avulso', async () => {
    const res = await registrar(corpo({ projeto_id: null }));
    expect(res.status).toBe(201);
    expect(res.body.dados.projeto_id).toBeNull();
  });

  test('obrigatórios e listas fechadas → 400 com tudo junto', async () => {
    const res = await registrar({ tipo: 'outra coisa', situacao: 'feito' });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.erro.campos).sort()).toEqual(['beneficiario_id', 'data', 'situacao', 'tipo', 'unidade_id']);
  });

  test('referências inexistentes → 400 por campo', async () => {
    const res = await registrar(corpo({ beneficiario_id: 9999, unidade_id: 9999, projeto_id: 9999 }));
    expect(res.status).toBe(400);
    expect(res.body.erro.campos).toEqual({
      beneficiario_id: 'beneficiário não encontrado', unidade_id: 'unidade não encontrada', projeto_id: 'projeto não encontrado',
    });
  });

  test('beneficiário inativo → 409', async () => {
    await query('UPDATE beneficiario SET ativo = false WHERE id = $1', [maria.id]);
    expect((await registrar(corpo())).status).toBe(409);
  });

  test.each(['concluido', 'cancelado'])('projeto %s → 409', async (status) => {
    await query('UPDATE projeto SET status = $1 WHERE id = $2', [status, projeto.id]);
    expect((await registrar(corpo())).status).toBe(409);
  });

  test('regra 3: sem vínculo com o projeto na data → 409; antes da entrada também', async () => {
    const joao = await criarBeneficiario({ nome: 'João' });
    expect((await registrar(corpo({ beneficiario_id: joao.id }))).status).toBe(409);
    expect((await registrar(corpo({ data: '2025-12-31' }))).status).toBe(409);
  });

  test('unidade inativa → 400', async () => {
    await query("UPDATE unidade SET status = 'inativa' WHERE id = $1", [unidade.id]);
    expect((await registrar(corpo())).body.erro.campos).toEqual({ unidade_id: 'unidade inativa' });
  });

  test('regra 4: data futura só pendente (ou cancelado)', async () => {
    expect((await registrar(corpo({ data: AMANHA, situacao: 'concluido' }))).status).toBe(400);
    expect((await registrar(corpo({ data: AMANHA, situacao: 'pendente' }))).status).toBe(201);
  });

  test('visualizador → 403; sem sessão → 401', async () => {
    expect((await registrar(corpo(), 'visualizador')).status).toBe(403);
    expect((await request(app).post('/api/atendimentos').send(corpo())).status).toBe(401);
  });
});

describe('GET /api/atendimentos (RF26)', () => {
  let joao;
  beforeEach(async () => {
    joao = await criarBeneficiario({ nome: 'João' });
    const base = { unidade_id: unidade.id, responsavel_id: u.operador.id };
    await criarAtendimento({ ...base, beneficiario_id: maria.id, projeto_id: projeto.id, data: '2026-03-10', tipo: 'social', situacao: 'concluido' });
    await criarAtendimento({ ...base, beneficiario_id: maria.id, data: '2026-04-05', tipo: 'saude', situacao: 'pendente' });
    await criarAtendimento({ ...base, beneficiario_id: joao.id, responsavel_id: u.supervisor.id, data: '2026-05-01', tipo: 'social', situacao: 'cancelado' });
  });

  const listar = (params = '', perfil = 'operador') => como(perfil, request(app).get(`/api/atendimentos${params}`));
  const datas = (res) => res.body.dados.map((a) => a.data);

  test('mais recentes primeiro, paginado, sem CPF completo', async () => {
    const res = await listar();
    expect(datas(res)).toEqual(['2026-05-01', '2026-04-05', '2026-03-10']);
    expect(res.body.paginacao.total).toBe(3);
    esperarSemCpfCompleto(res);
  });

  test.each([
    [() => `?beneficiario_id=${maria.id}`, ['2026-04-05', '2026-03-10']],
    [() => `?projeto_id=${projeto.id}`, ['2026-03-10']],
    [() => `?responsavel_id=${u.supervisor.id}`, ['2026-05-01']],
    [() => '?tipo=social', ['2026-05-01', '2026-03-10']],
    [() => '?situacao=pendente', ['2026-04-05']],
    [() => '?data_inicio=2026-04-01&data_fim=2026-04-30', ['2026-04-05']],
    [() => `?beneficiario_id=${maria.id}&data_inicio=2026-01-01&data_fim=2026-03-31&projeto_id=${projeto.id}`, ['2026-03-10']],
  ])('filtro %#', async (params, esperado) => {
    expect(datas(await listar(params()))).toEqual(esperado);
  });

  test('o admin vê o CPF completo', async () => {
    const res = await listar(`?beneficiario_id=${maria.id}`, 'admin');
    expect(res.body.dados[0].beneficiario_cpf).toBe(CPF_MARIA);
  });

  test('visualizador → 403; filtros inválidos → 400', async () => {
    expect((await listar('', 'visualizador')).status).toBe(403);
    expect(Object.keys((await listar('?tipo=x&situacao=y')).body.erro.campos).sort()).toEqual(['situacao', 'tipo']);
  });
});

describe('PUT /api/atendimentos/:id — correção (RF29)', () => {
  let atendimento;
  beforeEach(async () => {
    atendimento = (await registrar(corpo())).body.dados;
  });
  const corrigir = (dados, perfil = 'supervisor', usuarioId = u[perfil].id) =>
    comoPerfil(request(app).put(`/api/atendimentos/${atendimento.id}`), perfil, usuarioId).send(dados);

  test('corrige e grava UMA linha de auditoria só com o que mudou; aparece em `correcoes`', async () => {
    const res = await corrigir(corpo({ tipo: 'social', observacoes: 'Corrigido' }));
    expect(res.status).toBe(200);
    expect(res.body.dados).toMatchObject({ tipo: 'social', observacoes: 'Corrigido', responsavel_id: u.operador.id });

    expect(await auditoria('corrigir')).toEqual([{
      usuario_id: u.supervisor.id, acao: 'corrigir',
      detalhes: { antes: { tipo: 'psicologico', observacoes: 'Primeira escuta' }, depois: { tipo: 'social', observacoes: 'Corrigido' } },
    }]);

    const detalhe = await como('operador', request(app).get(`/api/atendimentos/${atendimento.id}`));
    expect(detalhe.body.dados.correcoes).toEqual([expect.objectContaining({
      acao: 'corrigir', usuario_id: u.supervisor.id, usuario_nome: 'Pessoa supervisor',
      detalhes: { antes: { tipo: 'psicologico', observacoes: 'Primeira escuta' }, depois: { tipo: 'social', observacoes: 'Corrigido' } },
    })]);
  });

  test('sem mudança → 200 e nenhuma auditoria', async () => {
    expect((await corrigir(corpo())).status).toBe(200);
    expect(await auditoria('corrigir')).toEqual([]);
  });

  test('a situação não muda pelo PUT', async () => {
    expect((await corrigir(corpo({ situacao: 'cancelado' }))).body.dados.situacao).toBe('concluido');
  });

  test('operador → 403 (nem o próprio atendimento)', async () => {
    expect((await corrigir(corpo({ tipo: 'social' }), 'operador')).status).toBe(403);
  });

  test('falha ao gravar a auditoria desfaz a correção', async () => {
    const res = await corrigir(corpo({ tipo: 'social' }), 'supervisor', 999999);
    expect(res.status).toBe(409);
    const { rows } = await query('SELECT tipo FROM atendimento WHERE id = $1', [atendimento.id]);
    expect(rows[0].tipo).toBe('psicologico');
  });

  test('cancelado: só o admin corrige', async () => {
    await query("UPDATE atendimento SET situacao = 'cancelado' WHERE id = $1", [atendimento.id]);
    expect((await corrigir(corpo({ tipo: 'social' }))).status).toBe(409);
    expect((await corrigir(corpo({ tipo: 'social' }), 'admin')).status).toBe(200);
  });

  test('trocar para um projeto sem vínculo → 409; inexistente → 404', async () => {
    const outro = await criarProjeto({ unidade_id: unidade.id, status: 'em_andamento' });
    expect((await corrigir(corpo({ projeto_id: outro.id }))).status).toBe(409);
    const res = await comoPerfil(request(app).put('/api/atendimentos/99999'), 'supervisor', u.supervisor.id).send(corpo());
    expect(res.status).toBe(404);
  });

  test('corrigir outros campos de atendimento antigo de beneficiário hoje inativo continua possível', async () => {
    await query('UPDATE beneficiario SET ativo = false WHERE id = $1', [maria.id]);
    expect((await corrigir(corpo({ observacoes: 'Ajuste' }))).status).toBe(200);
  });
});

describe('PATCH /api/atendimentos/:id/status (regra 7)', () => {
  async function atendimentoCom(situacao, data = '2026-03-10') {
    return criarAtendimento({ beneficiario_id: maria.id, unidade_id: unidade.id, responsavel_id: u.operador.id, situacao, data });
  }
  const mudar = (id, dados, perfil = 'supervisor') => como(perfil, request(app).patch(`/api/atendimentos/${id}/status`)).send(dados);

  test.each([
    ['pendente', 'em_andamento'], ['pendente', 'concluido'], ['pendente', 'cancelado'],
    ['em_andamento', 'concluido'], ['em_andamento', 'cancelado'],
  ])('%s → %s permitida, com auditoria', async (de, para) => {
    const a = await atendimentoCom(de);
    const res = await mudar(a.id, { situacao: para });
    expect(res.status).toBe(200);
    expect(res.body.dados.situacao).toBe(para);
    expect((await auditoria('alterar_status'))[0].detalhes).toEqual({ antes: { situacao: de }, depois: { situacao: para } });
  });

  test.each([['em_andamento', 'pendente'], ['concluido', 'cancelado'], ['pendente', 'pendente']])('%s → %s → 400', async (de, para) => {
    const a = await atendimentoCom(de);
    expect((await mudar(a.id, { situacao: para })).status).toBe(400);
  });

  test('reabrir: só admin, com motivo (que vai para a auditoria)', async () => {
    const a = await atendimentoCom('concluido');
    expect((await mudar(a.id, { situacao: 'em_andamento', motivo: 'x' })).status).toBe(403);
    expect((await mudar(a.id, { situacao: 'em_andamento' }, 'admin')).body.erro.campos).toEqual({ motivo: 'obrigatório para reabrir o atendimento' });
    const res = await mudar(a.id, { situacao: 'em_andamento', motivo: 'Registrado por engano' }, 'admin');
    expect(res.status).toBe(200);
    expect((await auditoria('alterar_status'))[0].detalhes.motivo).toBe('Registrado por engano');
  });

  test('atendimento futuro: cancelar pode, concluir não', async () => {
    const a = await atendimentoCom('pendente', AMANHA);
    expect((await mudar(a.id, { situacao: 'concluido' })).status).toBe(400);
    expect((await mudar(a.id, { situacao: 'cancelado' })).status).toBe(200);
  });

  test('aparece em `correcoes` do detalhe; operador → 403', async () => {
    const a = await atendimentoCom('pendente');
    await mudar(a.id, { situacao: 'cancelado' });
    const detalhe = await como('operador', request(app).get(`/api/atendimentos/${a.id}`));
    expect(detalhe.body.dados.correcoes.map((c) => c.acao)).toEqual(['alterar_status']);
    expect((await mudar(a.id, { situacao: 'cancelado' }, 'operador')).status).toBe(403);
  });
});
