jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));

const request = require('supertest');
const app = require('../../src/app');
const { query, encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { comoPerfil } = require('../helpers/autenticacao');
const service = require('../../src/services/historico');
const {
  criarUsuario, criarUnidade, criarCategoria, criarProjeto, criarAtividade, criarBeneficiario, criarAtendimento,
  criarFrequencia, criarVisita,
} = require('../helpers/fabricas');

let centro;
let norte;

// Janeiro e fevereiro de 2026:
//   Projeto Saúde (categoria Saúde, jan–dez) e Projeto Educação (Educação + Saúde, só a partir de fev).
//   Projeto pendente e projeto cancelado: nunca contam como ativos.
//   Jan: 2 atendimentos Saúde (Ana e Bia) + 1 cancelado (fora); frequência 1 presente de 2 (50%).
//   Fev: 1 Saúde (Ana) + 2 Educação (Ana e Caio, contam também em Saúde) + 1 sem projeto (Norte); frequência 3 de 4 (75%).
beforeEach(async () => {
  await limparBanco();
  const usuario = await criarUsuario();
  centro = await criarUnidade({ nome: 'Centro' });
  norte = await criarUnidade({ nome: 'Norte' });
  const saude = await criarCategoria('Saúde');
  const educacao = await criarCategoria('Educação');
  const base = { unidade_id: centro.id, responsavel_id: usuario.id };
  const pSaude = await criarProjeto({ ...base, nome: 'Saúde', data_inicio: '2026-01-01', data_fim: '2026-12-31' });
  const pEducacao = await criarProjeto({ ...base, nome: 'Educação', data_inicio: '2026-02-01', data_fim: null });
  await criarProjeto({ ...base, nome: 'Pendente', status: 'pendente', data_inicio: '2026-01-01' });
  await criarProjeto({ ...base, nome: 'Cancelado', status: 'cancelado', data_inicio: '2026-01-01' });
  await query('INSERT INTO projeto_categoria (projeto_id, categoria_id) VALUES ($1, $2), ($3, $4), ($3, $2)', [pSaude.id, saude.id, pEducacao.id, educacao.id]);

  const ana = await criarBeneficiario({ nome: 'Ana' });
  const bia = await criarBeneficiario({ nome: 'Bia' });
  const caio = await criarBeneficiario({ nome: 'Caio' });
  const atender = (beneficiario, projeto, data, extra = {}) => criarAtendimento({
    ...base, beneficiario_id: beneficiario.id, projeto_id: projeto ? projeto.id : null, data, ...extra,
  });
  await atender(ana, pSaude, '2026-01-10');
  await atender(bia, pSaude, '2026-01-20');
  await atender(caio, pSaude, '2026-01-21', { situacao: 'cancelado' });
  await atender(ana, pSaude, '2026-02-03');
  await atender(ana, pEducacao, '2026-02-04');
  await atender(caio, pEducacao, '2026-02-05');
  await atender(bia, null, '2026-02-06', { unidade_id: norte.id });

  const chamada = async (data, presencas) => {
    const atividade = await criarAtividade({ projeto_id: pSaude.id, data });
    const pessoas = [ana, bia, caio, await criarBeneficiario()];
    for (const [i, status] of presencas.entries()) {
      await criarFrequencia({ atividade_id: atividade.id, beneficiario_id: pessoas[i].id, registrado_por: usuario.id, status });
    }
  };
  await chamada('2026-01-15', ['presente', 'falta']);
  await chamada('2026-02-15', ['presente', 'presente', 'presente', 'falta']);
  await criarVisita({ unidade_id: norte.id, responsavel_id: usuario.id, data: '2026-03-05' });
});
afterAll(encerrar);

const pedir = (caminho, perfil = 'visualizador') => comoPerfil(request(app).get(`/api/historico${caminho}`), perfil);
const porChave = (res) => Object.fromEntries(res.body.dados.indicadores.map((i) => [i.chave, i]));

describe('GET /api/historico/comparativo', () => {
  test('indicadores dos dois meses, com variação em % (contagens) e em pontos (frequência)', async () => {
    const res = await pedir('/comparativo?mes_a=2026-01&mes_b=2026-02');
    expect(res.status).toBe(200);
    expect(res.body.dados).toMatchObject({ mes_a: '2026-01', mes_b: '2026-02', unidade_id: null });
    const ind = porChave(res);
    expect(ind.atendimentos).toMatchObject({ valor_a: 2, valor_b: 4, variacao: 100, tipo_variacao: 'percentual' });
    expect(ind.beneficiarios_atendidos).toMatchObject({ valor_a: 2, valor_b: 3, variacao: 50 });
    expect(ind.projetos_ativos).toMatchObject({ valor_a: 1, valor_b: 2, variacao: 100 });
    expect(ind.frequencia_media).toMatchObject({ valor_a: 50, valor_b: 75, variacao: 25, tipo_variacao: 'pontos', unidade_medida: '%' });
  });

  test('horas de atendimento: sem dado no banco → null nos dois meses, nunca 0 (RNF16)', async () => {
    const ind = porChave(await pedir('/comparativo?mes_a=2026-01&mes_b=2026-02'));
    expect(ind.horas_atendimento).toMatchObject({ valor_a: null, valor_b: null, variacao: null });
  });

  test('atendimentos por categoria do projeto (duas categorias contam nas duas; sem projeto à parte)', async () => {
    const res = await pedir('/comparativo?mes_a=2026-01&mes_b=2026-02');
    expect(res.body.dados.por_categoria).toEqual([
      { rotulo: 'Saúde', valor_a: 2, valor_b: 3 },
      { rotulo: 'Educação', valor_a: 0, valor_b: 2 },
      { rotulo: 'Sem projeto', valor_a: 0, valor_b: 1 },
    ]);
  });

  test('filtro de unidade', async () => {
    const res = await pedir(`/comparativo?mes_a=2026-01&mes_b=2026-02&unidade_id=${norte.id}`);
    const ind = porChave(res);
    expect(ind.atendimentos).toMatchObject({ valor_a: 0, valor_b: 1, variacao: null }); // sem base em janeiro
    expect(ind.frequencia_media).toMatchObject({ valor_a: null, valor_b: null, variacao: null });
    expect(res.body.dados.por_categoria).toEqual([{ rotulo: 'Sem projeto', valor_a: 0, valor_b: 1 }]);
  });

  test('meses obrigatórios no formato AAAA-MM → 400 com os campos', async () => {
    const res = await pedir('/comparativo?mes_a=2026-13&unidade_id=x');
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.erro.campos).sort()).toEqual(['mes_a', 'mes_b', 'unidade_id']);
  });
});

describe('GET /api/historico/meses', () => {
  test('12 meses: enviado (tem registro), pendente (sem registro) e futuro', async () => {
    const dados = await service.meses({ ano: '2026' }, { hoje: '2026-04-10' });
    expect(dados.meses).toHaveLength(12);
    const porMes = Object.fromEntries(dados.meses.map((m) => [m.mes, m]));
    expect(porMes['2026-01']).toEqual({ mes: '2026-01', situacao: 'enviado', registros: { atendimentos: 3, frequencias: 2, refeicoes: 0, visitas: 0 } });
    expect(porMes['2026-03'].situacao).toBe('enviado'); // só a visita já conta
    expect(porMes['2026-04'].situacao).toBe('pendente'); // mês atual sem registro
    expect(porMes['2026-05'].situacao).toBe('futuro');
  });

  test('pela rota: ano padrão = ano atual; filtro de unidade; ano inválido → 400', async () => {
    const atual = await pedir('/meses');
    expect(atual.status).toBe(200);
    expect(atual.body.dados.ano).toBe(new Date().getFullYear());
    const norteRes = await pedir(`/meses?ano=2026&unidade_id=${norte.id}`);
    const janeiro = norteRes.body.dados.meses.find((m) => m.mes === '2026-01');
    expect(janeiro.registros).toEqual({ atendimentos: 0, frequencias: 0, refeicoes: 0, visitas: 0 });
    expect((await pedir('/meses?ano=abc')).status).toBe(400);
  });

  test('todos os perfis leem; sem sessão → 401', async () => {
    for (const perfil of ['admin', 'supervisor', 'operador', 'visualizador']) {
      expect((await pedir('/meses?ano=2026', perfil)).status).toBe(200);
    }
    expect((await request(app).get('/api/historico/meses')).status).toBe(401);
  });
});

describe('variacao()', () => {
  test('percentual com 1 casa; pontos = diferença; sem base → null', () => {
    expect(service.variacao('percentual', 1120, 1248)).toBe(11.4);
    expect(service.variacao('percentual', 0, 5)).toBeNull();
    expect(service.variacao('pontos', 92, 94)).toBe(2);
    expect(service.variacao('pontos', null, 94)).toBeNull();
  });
});
