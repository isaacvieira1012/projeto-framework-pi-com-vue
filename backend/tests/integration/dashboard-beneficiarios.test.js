jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));

const request = require('supertest');
const app = require('../../src/app');
const { query, encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { comoPerfil } = require('../helpers/autenticacao');
const { esperarSemCpfCompleto } = require('../helpers/varreduraCpf');
const {
  criarUsuario, criarUnidade, criarProjeto, criarAtividade, criarBeneficiario, criarAtendimento, criarFrequencia,
} = require('../helpers/fabricas');
const { completarCpf } = require('../../src/utils/cpf');

const CPF_MARIA = completarCpf('123456789');
let centro;

// Período de teste: 2026-03-01 a 2026-04-30 (idade calculada em 2026-04-30)
//   Maria  nasc 2012-04-09 (14) ativa   cadastro 2026-03-02  atend. 03-05 Reforço/Centro, 04-10 avulso/Centro
//   João   nasc 1990-01-01 (36) ativo   cadastro 2025-12-01  atend. 03-20 avulso/Norte
//   Rita   sem nascimento       ativa   cadastro 2026-04-10  atend. 04-01 cancelado (não conta)
//   Ana    nasc 1950-05-05 (75) INATIVA cadastro 2025-01-01  atend. 03-15 avulso/Centro
//   Frequência 03-12 (Reforço): Maria presente, Rita falta
//   Vínculos: Maria→Reforço desde 2026-01-01; Rita→Reforço 02-01 a 02-20 (antes do período); João→Música desde 04-15
beforeEach(async () => {
  await limparBanco();
  const operador = await criarUsuario({ perfil: 'operador' });
  centro = await criarUnidade({ nome: 'Centro' });
  const norte = await criarUnidade({ nome: 'Norte' });
  const reforco = await criarProjeto({ nome: 'Reforço', unidade_id: centro.id });
  const musica = await criarProjeto({ nome: 'Música', unidade_id: norte.id });
  const maria = await criarBeneficiario({ nome: 'Maria', cpf: CPF_MARIA, data_nascimento: '2012-04-09' });
  const joao = await criarBeneficiario({ nome: 'João', data_nascimento: '1990-01-01' });
  const rita = await criarBeneficiario({ nome: 'Rita' });
  const ana = await criarBeneficiario({ nome: 'Ana', data_nascimento: '1950-05-05', ativo: false });
  for (const [b, data] of [[maria, '2026-03-02'], [joao, '2025-12-01'], [rita, '2026-04-10'], [ana, '2025-01-01']]) {
    await query('UPDATE beneficiario SET criado_em = $1 WHERE id = $2', [data, b.id]);
  }

  const atend = (b, extra) => criarAtendimento({ beneficiario_id: b.id, unidade_id: centro.id, responsavel_id: operador.id, situacao: 'concluido', ...extra });
  await atend(maria, { data: '2026-03-05', projeto_id: reforco.id });
  await atend(maria, { data: '2026-04-10', situacao: 'pendente' });
  await atend(joao, { data: '2026-03-20', unidade_id: norte.id });
  await atend(rita, { data: '2026-04-01', situacao: 'cancelado' });
  await atend(ana, { data: '2026-03-15' });

  const aula = await criarAtividade({ projeto_id: reforco.id, data: '2026-03-12' });
  await criarFrequencia({ atividade_id: aula.id, beneficiario_id: maria.id, registrado_por: operador.id, status: 'presente' });
  await criarFrequencia({ atividade_id: aula.id, beneficiario_id: rita.id, registrado_por: operador.id, status: 'falta' });

  const vinculo = (b, p, entrada, saida = null) => query(
    'INSERT INTO beneficiario_projeto (beneficiario_id, projeto_id, data_entrada, data_saida) VALUES ($1, $2, $3, $4)',
    [b.id, p.id, entrada, saida],
  );
  await vinculo(maria, reforco, '2026-01-01');
  await vinculo(rita, reforco, '2026-02-01', '2026-02-20');
  await vinculo(joao, musica, '2026-04-15');
});
afterAll(encerrar);

const pedir = (params, perfil = 'operador') => comoPerfil(request(app).get(`/api/dashboard/beneficiarios${params}`), perfil);
const kpis = (res) => Object.fromEntries(res.body.kpis.map((k) => [k.chave, k.valor]));
const grafico = (res, chave) => res.body.graficos.find((g) => g.chave === chave).series;
const PERIODO = '?data_inicio=2026-03-01&data_fim=2026-04-30';

test('KPIs exatos', async () => {
  const res = await pedir(PERIODO);
  expect(res.status).toBe(200);
  expect(kpis(res)).toEqual({ total_ativos: 3, atendidos_no_periodo: 3, com_frequencia_no_periodo: 2, novos_no_periodo: 2 });
  expect(res.body.sem_dados).toBe(false);
});

test('gráficos: faixa etária, atendidos por mês, vínculos por projeto', async () => {
  const res = await pedir(PERIODO);
  expect(grafico(res, 'por_faixa_etaria')).toEqual([{ rotulo: '12–17', valor: 1 }, { rotulo: '30–59', valor: 1 }, { rotulo: '60+', valor: 1 }]);
  expect(grafico(res, 'atendidos_por_mes')).toEqual([{ rotulo: '2026-03', valor: 3 }, { rotulo: '2026-04', valor: 1 }]);
  expect(grafico(res, 'por_projeto')).toEqual([{ rotulo: 'Música', valor: 1 }, { rotulo: 'Reforço', valor: 1 }]);
});

test('beneficiário sem data de nascimento entra em "sem data"', async () => {
  const res = await pedir('?data_inicio=2026-01-01&data_fim=2026-12-31');
  // Rita só teve atendimento cancelado; para entrar, damos a ela um atendimento válido.
  expect(grafico(res, 'por_faixa_etaria').map((s) => s.rotulo)).not.toContain('sem data');
  const rita = (await query("SELECT id FROM beneficiario WHERE nome = 'Rita'")).rows[0];
  const operador = (await query('SELECT id FROM usuario LIMIT 1')).rows[0];
  await criarAtendimento({ beneficiario_id: rita.id, unidade_id: centro.id, responsavel_id: operador.id, data: '2026-04-20' });
  const depois = await pedir('?data_inicio=2026-01-01&data_fim=2026-12-31');
  expect(grafico(depois, 'por_faixa_etaria')).toContainEqual({ rotulo: 'sem data', valor: 1 });
});

test('filtro de unidade vale para quem foi atendido nela', async () => {
  const res = await pedir(`${PERIODO}&unidade_id=${centro.id}`);
  expect(kpis(res)).toMatchObject({ atendidos_no_periodo: 2, total_ativos: 3 });
  expect(res.body.tabela.linhas.map((l) => l.nome)).toEqual(['Maria', 'Ana']);
});

test('tabela: últimos atendidos com a data do último atendimento; CPF conforme o perfil', async () => {
  const doOperador = await pedir(PERIODO);
  expect(doOperador.body.tabela.linhas).toEqual([
    { nome: 'Maria', cpf: '***.456.789-**', ultimo_atendimento: '2026-04-10', projeto: 'Serviço avulso' },
    { nome: 'João', cpf: null, ultimo_atendimento: '2026-03-20', projeto: 'Serviço avulso' },
    { nome: 'Ana', cpf: null, ultimo_atendimento: '2026-03-15', projeto: 'Serviço avulso' },
  ]);
  esperarSemCpfCompleto(doOperador);
  expect((await pedir(PERIODO, 'admin')).body.tabela.linhas[0].cpf).toBe(CPF_MARIA);

  const doVisualizador = await pedir(PERIODO, 'visualizador');
  expect(doVisualizador.body.tabela.colunas).toEqual(['ultimo_atendimento', 'projeto']);
  expect(JSON.stringify(doVisualizador.body)).not.toMatch(/Maria|João|Ana|456/);
});

test('período vazio: só o retrato atual preenchido, sem_dados true', async () => {
  const res = await pedir('?data_inicio=2025-06-01&data_fim=2025-06-30');
  expect(res.body.sem_dados).toBe(true);
  expect(kpis(res)).toEqual({ total_ativos: 3, atendidos_no_periodo: 0, com_frequencia_no_periodo: 0, novos_no_periodo: 0 });
  expect(grafico(res, 'por_faixa_etaria')).toEqual([]);
  expect(res.body.tabela.linhas).toEqual([]);
});
