jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));

const request = require('supertest');
const app = require('../../src/app');
const { encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { comoPerfil } = require('../helpers/autenticacao');
const { criarUsuario, criarUnidade, criarProjeto, criarAtividade, criarBeneficiario, criarFrequencia } = require('../helpers/fabricas');

let norte;
let reforco;

// Reforço (Centro): Aula 1 03-10 manhã | Aula 2 04-15 tarde | Aula 3 04-20 sem turno
// Música  (Norte):  Ensaio 04-05 noite
//   Aula 1: Maria presente, João falta                         → 1/2
//   Aula 2: Maria presente, João justificada, Rita presente    → 2/3
//   Aula 3: Maria presente                                     → 1/1
//   Ensaio: Rita falta                                         → 0/1
// Total: 7 registros, 4 presenças, 2 faltas, 1 justificada → taxa 4/7 = 0.5714
beforeEach(async () => {
  await limparBanco();
  const operador = await criarUsuario({ perfil: 'operador' });
  const centro = await criarUnidade({ nome: 'Centro' });
  norte = await criarUnidade({ nome: 'Norte' });
  reforco = await criarProjeto({ nome: 'Reforço', unidade_id: centro.id });
  const musica = await criarProjeto({ nome: 'Música', unidade_id: norte.id });
  const aula1 = await criarAtividade({ projeto_id: reforco.id, nome: 'Aula 1', data: '2026-03-10', turno: 'manha' });
  const aula2 = await criarAtividade({ projeto_id: reforco.id, nome: 'Aula 2', data: '2026-04-15', turno: 'tarde' });
  const aula3 = await criarAtividade({ projeto_id: reforco.id, nome: 'Aula 3', data: '2026-04-20' });
  const ensaio = await criarAtividade({ projeto_id: musica.id, nome: 'Ensaio', data: '2026-04-05', turno: 'noite' });
  const [maria, joao, rita] = [await criarBeneficiario({ nome: 'Maria' }), await criarBeneficiario({ nome: 'João' }), await criarBeneficiario({ nome: 'Rita' })];
  const f = (atividade, beneficiario, status) => criarFrequencia({
    atividade_id: atividade.id, beneficiario_id: beneficiario.id, registrado_por: operador.id, status,
    justificativa: status === 'falta_justificada' ? 'Atestado' : null,
  });
  await f(aula1, maria, 'presente');
  await f(aula1, joao, 'falta');
  await f(aula2, maria, 'presente');
  await f(aula2, joao, 'falta_justificada');
  await f(aula2, rita, 'presente');
  await f(aula3, maria, 'presente');
  await f(ensaio, rita, 'falta');
});
afterAll(encerrar);

const pedir = (params, perfil = 'visualizador') => comoPerfil(request(app).get(`/api/dashboard/frequencia${params}`), perfil);
const kpis = (res) => Object.fromEntries(res.body.kpis.map((k) => [k.chave, k.valor]));
const grafico = (res, chave) => res.body.graficos.find((g) => g.chave === chave).series;
const PERIODO = '?data_inicio=2026-03-01&data_fim=2026-04-30';

test('KPIs exatos (falta justificada no denominador)', async () => {
  const res = await pedir(PERIODO);
  expect(res.status).toBe(200);
  expect(kpis(res)).toEqual({ presencas: 4, faltas: 2, faltas_justificadas: 1, taxa_frequencia: 0.5714, atividades_com_chamada: 4 });
  expect(res.body.kpis.find((k) => k.chave === 'taxa_frequencia').unidade_medida).toBe('%');
});

test('evolução por mês e frequência por projeto', async () => {
  const res = await pedir(PERIODO);
  expect(grafico(res, 'taxa_por_mes')).toEqual([{ rotulo: '2026-03', valor: 0.5 }, { rotulo: '2026-04', valor: 0.6 }]);
  expect(grafico(res, 'taxa_por_projeto')).toEqual([{ rotulo: 'Música', valor: 0 }, { rotulo: 'Reforço', valor: 0.6667 }]);
});

test('distribuição das presenças por turno: sem turno vira nao_informado; turno sem presença não aparece', async () => {
  const res = await pedir(PERIODO);
  expect(grafico(res, 'por_turno')).toEqual([
    { rotulo: 'manha', valor: 0.25 },
    { rotulo: 'tarde', valor: 0.5 },
    { rotulo: 'nao_informado', valor: 0.25 },
  ]);
});

test('tabela: uma linha por atividade, mais recente primeiro, igual para todos os perfis', async () => {
  const esperado = [
    { data: '2026-04-20', projeto: 'Reforço', atividade: 'Aula 3', percentual_presenca: 1, percentual_falta: 0 },
    { data: '2026-04-15', projeto: 'Reforço', atividade: 'Aula 2', percentual_presenca: 0.6667, percentual_falta: 0.3333 },
    { data: '2026-04-05', projeto: 'Música', atividade: 'Ensaio', percentual_presenca: 0, percentual_falta: 1 },
    { data: '2026-03-10', projeto: 'Reforço', atividade: 'Aula 1', percentual_presenca: 0.5, percentual_falta: 0.5 },
  ];
  for (const perfil of ['visualizador', 'admin']) {
    expect((await pedir(PERIODO, perfil)).body.tabela.linhas).toEqual(esperado);
  }
});

test('filtros de unidade e projeto', async () => {
  expect(kpis(await pedir(`${PERIODO}&unidade_id=${norte.id}`))).toMatchObject({ presencas: 0, faltas: 1, taxa_frequencia: 0 });
  expect(kpis(await pedir(`${PERIODO}&projeto_id=${reforco.id}`))).toMatchObject({ presencas: 4, taxa_frequencia: 0.6667 });
});

test('período vazio: taxa null (não 0), sem_dados e séries vazias', async () => {
  const res = await pedir('?data_inicio=2025-01-01&data_fim=2025-01-31');
  expect(res.body.sem_dados).toBe(true);
  expect(kpis(res)).toEqual({ presencas: 0, faltas: 0, faltas_justificadas: 0, taxa_frequencia: null, atividades_com_chamada: 0 });
  expect(res.body.graficos.every((g) => g.series.length === 0)).toBe(true);
  expect(res.body.tabela.linhas).toEqual([]);
});
