jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));

const request = require('supertest');
const app = require('../../src/app');
const { query, encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { comoPerfil } = require('../helpers/autenticacao');
const { criarUsuario, criarUnidade, criarProjeto, criarAtividade } = require('../helpers/fabricas');
const { esperarSemCpfCompleto } = require('../helpers/varreduraCpf');
const { completarCpf } = require('../../src/utils/cpf');
const { validarParticipacao } = require('../../src/services/voluntarios');

const CPF = completarCpf('123456789');
const OUTRO_CPF = completarCpf('987654321');
const u = {};
let reforco;
let aula;

beforeEach(async () => {
  await limparBanco();
  for (const perfil of ['admin', 'supervisor', 'operador', 'visualizador']) {
    u[perfil] = await criarUsuario({ perfil, nome: `Pessoa ${perfil}` });
  }
  const centro = await criarUnidade({ nome: 'Centro' });
  reforco = await criarProjeto({ nome: 'Reforço', unidade_id: centro.id, status: 'em_andamento' });
  aula = await criarAtividade({ projeto_id: reforco.id, nome: 'Aula 1', data: '2026-03-10' });
});
afterAll(encerrar);

const como = (perfil, req) => comoPerfil(req, perfil, u[perfil].id);
const cadastrar = (dados = {}, perfil = 'operador') => como(perfil, request(app).post('/api/voluntarios'))
  .send({ nome: 'Ana Voluntária', area_atuacao: 'Educação', telefone: '(88) 99999-0000', ...dados });
async function voluntarioAtivo(dados) {
  const { body } = await cadastrar(dados);
  await como('supervisor', request(app).patch(`/api/voluntarios/${body.dados.id}/status`)).send({ situacao: 'ativo' });
  return body.dados;
}
const participar = (id, dados = {}, perfil = 'operador') => como(perfil, request(app).post(`/api/voluntarios/${id}/participacoes`))
  .send({ atividade_id: aula.id, horas: 2.5, ...dados });

test('participação: horas entre 0 e 24 com até 2 casas', () => {
  expect(() => validarParticipacao({ atividade_id: 1, horas: 0 })).toThrow();
  expect(() => validarParticipacao({ atividade_id: 1, horas: 25 })).toThrow();
  expect(() => validarParticipacao({ atividade_id: 1, horas: 1.234 })).toThrow();
  expect(validarParticipacao({ atividade_id: 1, horas: '1.5' }).horas).toBe(1.5);
});

describe('cadastro (RF39, RF41)', () => {
  test('começa em validação com data de hoje; CPF mascarado para não-admin e completo para o admin', async () => {
    const res = await cadastrar({ cpf: CPF });
    expect(res.status).toBe(201);
    expect(res.body.dados).toMatchObject({ situacao: 'em_validacao', nome: 'Ana Voluntária' });
    esperarSemCpfCompleto(res);
    const admin = await como('admin', request(app).get(`/api/voluntarios/${res.body.dados.id}`));
    expect(admin.body.dados.cpf).toBe(CPF);
    const supervisor = await como('supervisor', request(app).get('/api/voluntarios'));
    esperarSemCpfCompleto(supervisor);
    const { rows } = await query("SELECT detalhes::text FROM log_auditoria WHERE entidade = 'voluntario'");
    expect(rows[0].detalhes).not.toContain(CPF);
  });

  test('CPF repetido → 409 sem dizer de quem; inválido → 400; só o admin busca e altera CPF', async () => {
    const { body } = await cadastrar({ cpf: CPF });
    const repetido = await cadastrar({ nome: 'Outra', cpf: CPF });
    expect(repetido.status).toBe(409);
    expect(JSON.stringify(repetido.body)).not.toContain('Ana');
    expect((await cadastrar({ cpf: '111.111.111-11' })).status).toBe(400);
    expect((await como('supervisor', request(app).get(`/api/voluntarios?cpf=${CPF}`))).status).toBe(403);
    expect((await como('admin', request(app).get(`/api/voluntarios?cpf=${CPF}`))).body.dados).toHaveLength(1);
    expect((await como('supervisor', request(app).put(`/api/voluntarios/${body.dados.id}`)).send({ nome: 'Ana', cpf: OUTRO_CPF })).status).toBe(403);
    const admin = await como('admin', request(app).put(`/api/voluntarios/${body.dados.id}`)).send({ nome: 'Ana', cpf: OUTRO_CPF });
    expect(admin.body.dados).toMatchObject({ nome: 'Ana', cpf: OUTRO_CPF, area_atuacao: 'Educação' });
  });

  test('o visualizador não acessa dados pessoais; sem login → 401', async () => {
    expect((await como('visualizador', request(app).get('/api/voluntarios'))).status).toBe(403);
    expect((await request(app).get('/api/voluntarios')).status).toBe(401);
    expect((await cadastrar({}, 'visualizador')).status).toBe(403);
  });
});

describe('participações (RF40, RF42, RF43)', () => {
  test('registra com a data da atividade; repetida → 409; data diferente → 400; inativo → 409', async () => {
    const ana = await voluntarioAtivo();
    const res = await participar(ana.id);
    expect(res.status).toBe(201);
    expect(res.body.dados).toMatchObject({ data: '2026-03-10', horas: 2.5, projeto_nome: 'Reforço', atividade_nome: 'Aula 1' });
    expect((await participar(ana.id)).status).toBe(409);
    const outra = await criarAtividade({ projeto_id: reforco.id, data: '2026-03-12' });
    const dataErrada = await participar(ana.id, { atividade_id: outra.id, data: '2026-03-11' });
    expect(dataErrada.status).toBe(400);
    expect(dataErrada.body.erro.campos).toHaveProperty('data');
    const { body } = await cadastrar({ nome: 'Bruno' }); // em validação
    expect((await participar(body.dados.id)).status).toBe(409);
  });

  test('detalhe com total de horas e projetos; histórico mais recente primeiro; correção auditada', async () => {
    const ana = await voluntarioAtivo();
    const primeira = (await participar(ana.id)).body.dados;
    const outra = await criarAtividade({ projeto_id: reforco.id, nome: 'Aula 2', data: '2026-03-17' });
    await participar(ana.id, { atividade_id: outra.id, horas: 1 });
    const detalhe = await como('operador', request(app).get(`/api/voluntarios/${ana.id}`));
    expect(detalhe.body.dados).toMatchObject({ total_horas: 3.5, projetos: [{ id: reforco.id, nome: 'Reforço' }] });
    const historico = await como('operador', request(app).get(`/api/voluntarios/${ana.id}/participacoes`));
    expect(historico.body.dados.map((p) => p.atividade_nome)).toEqual(['Aula 2', 'Aula 1']);
    expect((await como('operador', request(app).put(`/api/voluntarios/${ana.id}/participacoes/${primeira.id}`)).send({ atividade_id: aula.id, horas: 3 })).status).toBe(403);
    const corrigida = await como('supervisor', request(app).put(`/api/voluntarios/${ana.id}/participacoes/${primeira.id}`)).send({ atividade_id: aula.id, horas: 3 });
    expect(corrigida.body.dados.horas).toBe(3);
    const { rows } = await query("SELECT acao FROM log_auditoria WHERE entidade = 'participacao_voluntario' AND acao = 'corrigir'");
    expect(rows).toHaveLength(1);
  });

  test('filtros combinados: projeto, período e situação', async () => {
    const ana = await voluntarioAtivo();
    await voluntarioAtivo({ nome: 'Bruno' });
    await participar(ana.id);
    const filtro = (q) => como('supervisor', request(app).get(`/api/voluntarios?${q}`)).then((r) => r.body.dados.map((v) => v.nome));
    expect(await filtro(`projeto_id=${reforco.id}&data_inicio=2026-03-01&data_fim=2026-03-31&situacao=ativo`)).toEqual(['Ana Voluntária']);
    expect(await filtro(`projeto_id=${reforco.id}&data_inicio=2026-04-01&data_fim=2026-04-30`)).toEqual([]);
    expect(await filtro('situacao=ativo')).toEqual(['Ana Voluntária', 'Bruno']);
  });
});

describe('GET /api/dashboard/voluntarios', () => {
  test('KPIs, gráficos e ranking; o nome some para o visualizador; período vazio → sem_dados', async () => {
    const ana = await voluntarioAtivo();
    await cadastrar({ nome: 'Carla', area_atuacao: null });
    await participar(ana.id);
    const res = await como('visualizador', request(app).get('/api/dashboard/voluntarios?data_inicio=2026-03-01&data_fim=2026-03-31'));
    expect(res.status).toBe(200);
    const k = Object.fromEntries(res.body.kpis.map((x) => [x.chave, x.valor]));
    expect(k).toEqual({ voluntarios_ativos: 1, em_validacao: 1, participantes_no_periodo: 1, horas_no_periodo: 2.5, total_voluntarios: 2, inativos: 0 });
    expect(res.body.graficos.find((g) => g.chave === 'horas_por_projeto').series).toEqual([{ rotulo: 'Reforço', valor: 2.5 }]);
    expect(res.body.tabela.linhas[0]).not.toHaveProperty('nome');
    const admin = await como('admin', request(app).get('/api/dashboard/voluntarios?data_inicio=2026-03-01&data_fim=2026-03-31'));
    expect(admin.body.tabela.linhas[0]).toMatchObject({ nome: 'Ana Voluntária', horas: 2.5, participacoes: 1 });
    const vazio = await como('admin', request(app).get('/api/dashboard/voluntarios?data_inicio=2025-01-01&data_fim=2025-01-31'));
    expect(vazio.body.sem_dados).toBe(true);
  });
});
