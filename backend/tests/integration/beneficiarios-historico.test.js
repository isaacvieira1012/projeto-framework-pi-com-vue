jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));

const request = require('supertest');
const app = require('../../src/app');
const { encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { comoPerfil } = require('../helpers/autenticacao');
const { esperarSemCpfCompleto } = require('../helpers/varreduraCpf');
const {
  criarUsuario, criarUnidade, criarProjeto, criarAtividade, criarBeneficiario, criarAtendimento, criarFrequencia,
} = require('../helpers/fabricas');
const { completarCpf } = require('../../src/utils/cpf');

let maria;
let reforco;
let musica;

// Linha do tempo da Maria (data: o que aconteceu):
//   2026-05-02  frequência  "Ensaio"   (Música)   presente
//   2026-05-02  atendimento psicologico (Reforço) concluido
//   2026-04-10  frequência  "Aula 2"   (Reforço)  falta_justificada
//   2026-03-15  atendimento social     (sem projeto) pendente
//   2026-03-10  frequência  "Aula 1"   (Reforço)  presente
// + registros de outro beneficiário, que não podem aparecer.
beforeEach(async () => {
  await limparBanco();
  const operador = await criarUsuario({ perfil: 'operador' });
  const unidade = await criarUnidade();
  reforco = await criarProjeto({ nome: 'Reforço', unidade_id: unidade.id });
  musica = await criarProjeto({ nome: 'Música', unidade_id: unidade.id });
  maria = await criarBeneficiario({ nome: 'Maria', cpf: completarCpf('123456789') });
  const joao = await criarBeneficiario({ nome: 'João' });

  const aula1 = await criarAtividade({ projeto_id: reforco.id, nome: 'Aula 1', data: '2026-03-10' });
  const aula2 = await criarAtividade({ projeto_id: reforco.id, nome: 'Aula 2', data: '2026-04-10' });
  const ensaio = await criarAtividade({ projeto_id: musica.id, nome: 'Ensaio', data: '2026-05-02' });
  const freq = (atividade, beneficiario, status) => criarFrequencia({
    atividade_id: atividade.id, beneficiario_id: beneficiario.id, registrado_por: operador.id, status,
    justificativa: status === 'falta_justificada' ? 'Atestado' : null,
  });
  await freq(aula1, maria, 'presente');
  await freq(aula2, maria, 'falta_justificada');
  await freq(ensaio, maria, 'presente');
  await freq(aula1, joao, 'falta');

  const atend = (beneficiario, extra) => criarAtendimento({ beneficiario_id: beneficiario.id, unidade_id: unidade.id, responsavel_id: operador.id, ...extra });
  await atend(maria, { projeto_id: null, data: '2026-03-15', tipo: 'social', situacao: 'pendente' });
  await atend(maria, { projeto_id: reforco.id, data: '2026-05-02', tipo: 'psicologico', situacao: 'concluido' });
  await atend(joao, { data: '2026-03-20', tipo: 'saude' });
});
afterAll(encerrar);

const historico = (params = '', perfil = 'operador', id = maria.id) =>
  comoPerfil(request(app).get(`/api/beneficiarios/${id}/historico${params}`), perfil);
const linhas = (res) => res.body.dados.map((h) => `${h.data} ${h.tipo} ${h.descricao}`);

test('mistura atendimentos e frequências, mais recentes primeiro, só do beneficiário pedido', async () => {
  const res = await historico();
  expect(res.status).toBe(200);
  expect(linhas(res)).toEqual([
    '2026-05-02 atendimento Psicológico',
    '2026-05-02 frequencia Ensaio',
    '2026-04-10 frequencia Aula 2',
    '2026-03-15 atendimento Social',
    '2026-03-10 frequencia Aula 1',
  ]);
  expect(res.body.paginacao).toEqual({ pagina: 1, por_pagina: 20, total: 5 });
});

test('formato de cada item, como na spec', async () => {
  const res = await historico();
  expect(res.body.dados[0]).toEqual({
    tipo: 'atendimento', data: '2026-05-02', id: expect.any(Number), projeto_id: reforco.id, projeto: 'Reforço',
    descricao: 'Psicológico', situacao: 'concluido',
  });
  expect(res.body.dados[2]).toEqual({
    tipo: 'frequencia', data: '2026-04-10', id: expect.any(Number), projeto_id: reforco.id, projeto: 'Reforço',
    descricao: 'Aula 2', status: 'falta_justificada',
  });
  expect(res.body.dados[3]).toMatchObject({ projeto_id: null, projeto: null });
  esperarSemCpfCompleto(res);
});

test('paginação no banco: a página 2 continua a ordem', async () => {
  const res = await historico('?por_pagina=2&pagina=2');
  expect(linhas(res)).toEqual(['2026-04-10 frequencia Aula 2', '2026-03-15 atendimento Social']);
  expect(res.body.paginacao.total).toBe(5);
});

test.each([
  [() => `?projeto_id=${reforco.id}`, ['2026-05-02 atendimento Psicológico', '2026-04-10 frequencia Aula 2', '2026-03-10 frequencia Aula 1']],
  [() => '?data_inicio=2026-04-01&data_fim=2026-04-30', ['2026-04-10 frequencia Aula 2']],
  [() => `?projeto_id=${musica.id}&data_inicio=2026-05-01`, ['2026-05-02 frequencia Ensaio']],
])('filtro %#', async (params, esperado) => {
  expect(linhas(await historico(params()))).toEqual(esperado);
});

test('beneficiário sem registros → lista vazia', async () => {
  const novo = await criarBeneficiario({ nome: 'Novo' });
  expect((await historico('', 'operador', novo.id)).body).toEqual({ dados: [], paginacao: { pagina: 1, por_pagina: 20, total: 0 } });
});

test('inexistente → 404; filtros inválidos → 400; visualizador → 403', async () => {
  expect((await historico('', 'operador', 99999)).status).toBe(404);
  expect(Object.keys((await historico('?projeto_id=x&data_inicio=2026-13-01')).body.erro.campos).sort()).toEqual(['data_inicio', 'projeto_id']);
  expect((await historico('', 'visualizador')).status).toBe(403);
});
