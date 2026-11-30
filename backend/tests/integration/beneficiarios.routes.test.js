jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));

const request = require('supertest');
const app = require('../../src/app');
const { query, encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { comoPerfil } = require('../helpers/autenticacao');
const { esperarSemCpfCompleto } = require('../helpers/varreduraCpf');
const { criarUsuario, criarBeneficiario, criarProjeto } = require('../helpers/fabricas');
const { completarCpf } = require('../../src/utils/cpf');
const { estaVinculado } = require('../../src/services/beneficiarios');
const { pool } = require('../../src/config/database');

// CPFs fictícios, montados pela regra dos dígitos verificadores.
const CPF_MARIA = completarCpf('123456789'); // 123.456.789-09
const CPF_JOAO = completarCpf('987654321');

const usuarios = {};

beforeEach(async () => {
  await limparBanco();
  for (const perfil of ['admin', 'supervisor', 'operador', 'visualizador']) {
    usuarios[perfil] = await criarUsuario({ perfil });
  }
});
afterAll(encerrar);

const como = (perfil, req) => comoPerfil(req, perfil, usuarios[perfil].id);
const criar = (corpo, perfil = 'operador') => como(perfil, request(app).post('/api/beneficiarios')).send(corpo);

async function auditoria() {
  const { rows } = await query('SELECT acao, entidade, detalhes FROM log_auditoria ORDER BY id');
  return rows;
}

describe('POST /api/beneficiarios', () => {
  test('o operador cadastra; a resposta já vem com o CPF mascarado e a idade', async () => {
    const res = await criar({ nome: 'Maria Souza', cpf: '123.456.789-09', data_nascimento: '2012-04-09', contato: '(88) 99999-0000' });
    expect(res.status).toBe(201);
    expect(res.body.dados).toMatchObject({
      nome: 'Maria Souza', cpf: '***.456.789-**', data_nascimento: '2012-04-09', idade: expect.any(Number),
      contato: '(88) 99999-0000', status: 'ativo',
    });
    esperarSemCpfCompleto(res);

    const { rows } = await query('SELECT cpf FROM beneficiario');
    expect(rows[0].cpf).toBe(CPF_MARIA); // guardado sem máscara
  });

  test('cadastro vai para a auditoria com o CPF mascarado', async () => {
    await criar({ nome: 'Maria', cpf: CPF_MARIA });
    const [linha] = await auditoria();
    expect(linha).toMatchObject({ acao: 'criar', entidade: 'beneficiario' });
    expect(linha.detalhes).toContain('***.456.789-**');
    expect(linha.detalhes).not.toContain(CPF_MARIA);
  });

  test('CPF é opcional', async () => {
    const res = await criar({ nome: 'Sem Documento' });
    expect(res.status).toBe(201);
    expect(res.body.dados.cpf).toBeNull();
  });

  test('CPF repetido → 409 sem dizer de quem é', async () => {
    await criarBeneficiario({ nome: 'Maria Souza', cpf: CPF_MARIA });
    const res = await criar({ nome: 'Outra Pessoa', cpf: '123.456.789-09' });
    expect(res.status).toBe(409);
    expect(res.body.erro).toEqual({ codigo: 'CONFLITO', mensagem: 'CPF já cadastrado', campos: { cpf: 'já cadastrado' } });
    expect(JSON.stringify(res.body)).not.toMatch(/Maria/);
  });

  test('CPF inválido e nascimento no futuro → 400', async () => {
    const res = await criar({ nome: 'X', cpf: '123.456.789-00', data_nascimento: '2999-01-01' });
    expect(res.status).toBe(400);
    expect(res.body.erro.campos).toEqual({ cpf: 'CPF inválido', data_nascimento: 'não pode ser no futuro' });
  });

  test('visualizador → 403; sem sessão → 401', async () => {
    expect((await criar({ nome: 'X' }, 'visualizador')).status).toBe(403);
    expect((await request(app).post('/api/beneficiarios').send({ nome: 'X' })).status).toBe(401);
  });
});

describe('GET /api/beneficiarios', () => {
  beforeEach(async () => {
    await criarBeneficiario({ nome: 'Maria Souza', cpf: CPF_MARIA });
    await criarBeneficiario({ nome: 'João Lima', cpf: CPF_JOAO });
    await criarBeneficiario({ nome: 'Ana Inativa', ativo: false });
  });

  const listar = (params = '', perfil = 'operador') => como(perfil, request(app).get(`/api/beneficiarios${params}`));
  const nomes = (res) => res.body.dados.map((b) => b.nome);

  test('padrão: só ativos, em ordem alfabética', async () => {
    const res = await listar();
    expect(res.status).toBe(200);
    expect(nomes(res)).toEqual(['João Lima', 'Maria Souza']);
  });

  test('filtros nome e status', async () => {
    expect(nomes(await listar('?nome=souza'))).toEqual(['Maria Souza']);
    expect(nomes(await listar('?status=inativo'))).toEqual(['Ana Inativa']);
  });

  test('busca por CPF: o admin pode (com ou sem máscara); os outros → 403', async () => {
    const res = await listar('?cpf=123.456.789-09', 'admin');
    expect(nomes(res)).toEqual(['Maria Souza']);
    expect(res.body.dados[0].cpf).toBe(CPF_MARIA);
    expect((await listar(`?cpf=${CPF_MARIA}`, 'supervisor')).status).toBe(403);
    expect((await listar(`?cpf=${CPF_MARIA}`, 'operador')).status).toBe(403);
  });

  test('visualizador não acessa a lista nem o detalhe (dados pessoais)', async () => {
    expect((await listar('', 'visualizador')).status).toBe(403);
    expect((await como('visualizador', request(app).get('/api/beneficiarios/1'))).status).toBe(403);
  });

  test('detalhe: idade, status e projetos vinculados; inexistente → 404', async () => {
    const maria = (await query("SELECT id FROM beneficiario WHERE nome = 'Maria Souza'")).rows[0];
    const res = await como('operador', request(app).get(`/api/beneficiarios/${maria.id}`));
    expect(res.body.dados).toMatchObject({ nome: 'Maria Souza', cpf: '***.456.789-**', status: 'ativo', projetos: [] });
    expect((await como('operador', request(app).get('/api/beneficiarios/99999'))).status).toBe(404);
  });
});

describe('PUT /api/beneficiarios/:id', () => {
  let maria;
  beforeEach(async () => {
    maria = await criarBeneficiario({ nome: 'Maria Souza', cpf: CPF_MARIA, contato: '(88) 1111-1111' });
  });
  const editar = (corpo, perfil = 'supervisor', id = maria.id) => como(perfil, request(app).put(`/api/beneficiarios/${id}`)).send(corpo);

  test('o supervisor edita sem mandar o CPF: o CPF guardado é mantido', async () => {
    const res = await editar({ nome: 'Maria S. Souza', contato: '(88) 2222-2222' });
    expect(res.status).toBe(200);
    expect(res.body.dados).toMatchObject({ nome: 'Maria S. Souza', contato: '(88) 2222-2222', cpf: '***.456.789-**' });
    const { rows } = await query('SELECT cpf FROM beneficiario WHERE id = $1', [maria.id]);
    expect(rows[0].cpf).toBe(CPF_MARIA);
  });

  test('regra 4: não-admin mandando cpf (mesmo null) → 403', async () => {
    expect((await editar({ nome: 'X', cpf: CPF_JOAO })).status).toBe(403);
    expect((await editar({ nome: 'X', cpf: null })).status).toBe(403);
  });

  test('o admin troca ou apaga o CPF', async () => {
    expect((await editar({ nome: 'Maria', cpf: CPF_JOAO }, 'admin')).body.dados.cpf).toBe(CPF_JOAO);
    expect((await editar({ nome: 'Maria', cpf: null }, 'admin')).body.dados.cpf).toBeNull();
  });

  test('o admin não pode usar o CPF de outra pessoa → 409', async () => {
    await criarBeneficiario({ nome: 'João', cpf: CPF_JOAO });
    expect((await editar({ nome: 'Maria', cpf: CPF_JOAO }, 'admin')).status).toBe(409);
  });

  test('a edição vai para a auditoria só com o que mudou, CPF mascarado', async () => {
    await editar({ nome: 'Maria', cpf: CPF_JOAO }, 'admin');
    const [linha] = await auditoria();
    const detalhes = JSON.parse(linha.detalhes);
    expect(detalhes).toEqual({
      antes: { nome: 'Maria Souza', cpf: '***.456.789-**' },
      depois: { nome: 'Maria', cpf: '***.654.321-**' },
    });
  });

  test('operador → 403; inexistente → 404', async () => {
    expect((await editar({ nome: 'X' }, 'operador')).status).toBe(403);
    expect((await editar({ nome: 'X' }, 'supervisor', 99999)).status).toBe(404);
  });
});

describe('PATCH /api/beneficiarios/:id/status', () => {
  test('inativa e reativa, com auditoria; inativo continua consultável', async () => {
    const maria = await criarBeneficiario({ nome: 'Maria' });
    const mudar = (status) => como('supervisor', request(app).patch(`/api/beneficiarios/${maria.id}/status`)).send({ status });

    expect((await mudar('inativo')).body.dados.status).toBe('inativo');
    expect((await como('operador', request(app).get(`/api/beneficiarios/${maria.id}`))).body.dados.status).toBe('inativo');
    expect((await mudar('inativo')).status).toBe(200); // já estava: nada gravado
    expect((await mudar('ativo')).body.dados.status).toBe('ativo');
    expect((await auditoria()).map((l) => l.acao)).toEqual(['alterar_status', 'alterar_status']);
  });

  test('status inválido → 400; operador → 403', async () => {
    const maria = await criarBeneficiario();
    expect((await como('supervisor', request(app).patch(`/api/beneficiarios/${maria.id}/status`)).send({ status: 'excluido' })).status).toBe(400);
    expect((await como('operador', request(app).patch(`/api/beneficiarios/${maria.id}/status`)).send({ status: 'inativo' })).status).toBe(403);
  });
});

describe('vínculo com projeto (T13b)', () => {
  let maria;
  let projeto;
  beforeEach(async () => {
    maria = await criarBeneficiario({ nome: 'Maria' });
    projeto = await criarProjeto({ codigo: 'RE-01', nome: 'Reforço', status: 'em_andamento' });
  });
  const vincular = (corpo, perfil = 'supervisor', id = maria.id) =>
    como(perfil, request(app).post(`/api/beneficiarios/${id}/projetos`)).send(corpo);
  const encerrar = (corpo, perfil = 'supervisor', projetoId = projeto.id) =>
    como(perfil, request(app).patch(`/api/beneficiarios/${maria.id}/projetos/${projetoId}`)).send(corpo);

  test('vincula, aparece no detalhe e no filtro projeto_id da lista', async () => {
    const res = await vincular({ projeto_id: projeto.id, data_entrada: '2026-03-01' });
    expect(res.status).toBe(201);
    expect(res.body.dados).toMatchObject({ projeto_id: projeto.id, projeto_codigo: 'RE-01', data_entrada: '2026-03-01', data_saida: null });

    const detalhe = await como('operador', request(app).get(`/api/beneficiarios/${maria.id}`));
    expect(detalhe.body.dados.projetos).toEqual([expect.objectContaining({ projeto_nome: 'Reforço', data_saida: null })]);
    const lista = await como('operador', request(app).get(`/api/beneficiarios?projeto_id=${projeto.id}`));
    expect(lista.body.dados.map((b) => b.nome)).toEqual(['Maria']);
  });

  test('vínculo ativo repetido → 409', async () => {
    await vincular({ projeto_id: projeto.id, data_entrada: '2026-03-01' });
    expect((await vincular({ projeto_id: projeto.id, data_entrada: '2026-04-01' })).status).toBe(409);
  });

  test.each(['concluido', 'cancelado'])('projeto %s → 409', async (status) => {
    const fechado = await criarProjeto({ status });
    expect((await vincular({ projeto_id: fechado.id, data_entrada: '2026-03-01' })).status).toBe(409);
  });

  test('beneficiário inativo → 409; projeto inexistente → 400; beneficiário inexistente → 404', async () => {
    const inativo = await criarBeneficiario({ ativo: false });
    expect((await vincular({ projeto_id: projeto.id, data_entrada: '2026-03-01' }, 'supervisor', inativo.id)).status).toBe(409);
    expect((await vincular({ projeto_id: 99999, data_entrada: '2026-03-01' })).body.erro.campos).toEqual({ projeto_id: 'projeto não encontrado' });
    expect((await vincular({ projeto_id: projeto.id, data_entrada: '2026-03-01' }, 'supervisor', 99999)).status).toBe(404);
  });

  test('encerrar preenche data_saida, nunca apaga; sair e voltar guarda os dois períodos', async () => {
    await vincular({ projeto_id: projeto.id, data_entrada: '2026-01-01' });
    expect((await encerrar({ data_saida: '2026-02-28' })).body.dados.data_saida).toBe('2026-02-28');
    expect((await vincular({ projeto_id: projeto.id, data_entrada: '2026-04-01' })).status).toBe(201);

    const detalhe = await como('operador', request(app).get(`/api/beneficiarios/${maria.id}`));
    expect(detalhe.body.dados.projetos.map((p) => [p.data_entrada, p.data_saida])).toEqual([
      ['2026-04-01', null],
      ['2026-01-01', '2026-02-28'],
    ]);
    expect((await auditoria()).map((l) => `${l.acao}:${l.entidade}`)).toEqual([
      'criar:beneficiario_projeto', 'editar:beneficiario_projeto', 'criar:beneficiario_projeto',
    ]);
  });

  test('encerrar: saída antes da entrada → 400; sem vínculo ativo → 404', async () => {
    await vincular({ projeto_id: projeto.id, data_entrada: '2026-03-01' });
    expect((await encerrar({ data_saida: '2026-02-01' })).status).toBe(400);
    expect((await encerrar({ data_saida: '2026-04-01' }, 'supervisor', 99999)).status).toBe(404);
  });

  test('operador não vincula nem encerra', async () => {
    expect((await vincular({ projeto_id: projeto.id, data_entrada: '2026-03-01' }, 'operador')).status).toBe(403);
    expect((await encerrar({ data_saida: '2026-04-01' }, 'operador')).status).toBe(403);
  });

  test('estaVinculado (contrato com atendimentos e frequência) respeita o período', async () => {
    await vincular({ projeto_id: projeto.id, data_entrada: '2026-03-01' });
    await encerrar({ data_saida: '2026-06-30' });
    expect(await estaVinculado(pool, maria.id, projeto.id, '2026-02-28')).toBe(false);
    expect(await estaVinculado(pool, maria.id, projeto.id, '2026-03-01')).toBe(true);
    expect(await estaVinculado(pool, maria.id, projeto.id, '2026-06-30')).toBe(true);
    expect(await estaVinculado(pool, maria.id, projeto.id, '2026-07-01')).toBe(false);
  });
});

describe('varredura de CPF (SPEC.md §12)', () => {
  test('supervisor e operador nunca recebem CPF completo em nenhuma rota de leitura ou escrita', async () => {
    const maria = await criarBeneficiario({ nome: 'Maria', cpf: CPF_MARIA });
    for (const perfil of ['supervisor', 'operador']) {
      esperarSemCpfCompleto(await como(perfil, request(app).get('/api/beneficiarios')));
      esperarSemCpfCompleto(await como(perfil, request(app).get('/api/beneficiarios?status=inativo')));
      esperarSemCpfCompleto(await como(perfil, request(app).get(`/api/beneficiarios/${maria.id}`)));
    }
    esperarSemCpfCompleto(await como('supervisor', request(app).put(`/api/beneficiarios/${maria.id}`)).send({ nome: 'Maria S.' }));
    esperarSemCpfCompleto(await como('supervisor', request(app).patch(`/api/beneficiarios/${maria.id}/status`)).send({ status: 'inativo' }));
    esperarSemCpfCompleto(await criar({ nome: 'João', cpf: CPF_JOAO }));
  });
});
