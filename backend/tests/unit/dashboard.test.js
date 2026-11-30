const { montarDashboard, calcularTaxa } = require('../../src/utils/dashboard');

const PERIODO = { data_inicio: '2026-11-01', data_fim: '2026-11-30', unidade_id: null };
const AGORA = new Date('2026-11-10T13:00:00Z');

function base(extra = {}) {
  return { periodo: PERIODO, semDados: false, perfil: 'admin', agora: AGORA, ...extra };
}

describe('montarDashboard', () => {
  test('monta o formato da SPEC.md §7.10', () => {
    const resposta = montarDashboard(base({
      kpis: [{ chave: 'total', rotulo: 'Total de atendimentos', valor: '128', unidade_medida: 'atendimentos' }],
      graficos: [{ chave: 'por_mes', titulo: 'Por mês', tipo: 'barra', series: [{ rotulo: '2026-11', valor: '31' }] }],
      tabela: { colunas: ['data', 'tipo'], linhas: [{ data: '2026-11-03', tipo: 'social' }] },
    }));

    expect(resposta).toEqual({
      periodo: PERIODO,
      atualizado_em: '2026-11-10T13:00:00.000Z',
      sem_dados: false,
      kpis: [{ chave: 'total', rotulo: 'Total de atendimentos', valor: 128, unidade_medida: 'atendimentos' }],
      graficos: [{ chave: 'por_mes', titulo: 'Por mês', tipo: 'barra', series: [{ rotulo: '2026-11', valor: 31 }] }],
      tabela: { colunas: ['data', 'tipo'], linhas: [{ data: '2026-11-03', tipo: 'social' }] },
    });
  });

  test('converte números que o pg devolve como texto, e mantém null', () => {
    const { kpis } = montarDashboard(base({
      kpis: [
        { chave: 'soma', rotulo: 'Soma', valor: '12.50', unidade_medida: 'kg' },
        { chave: 'taxa', rotulo: 'Taxa', valor: null, unidade_medida: '%' },
      ],
    }));
    expect(kpis.map((k) => k.valor)).toEqual([12.5, null]);
  });

  test('período vazio: sem_dados vem do módulo e KPI de retrato atual pode ter valor', () => {
    const resposta = montarDashboard(base({
      semDados: true,
      kpis: [{ chave: 'total_ativos', rotulo: 'Beneficiários ativos (hoje)', valor: 40, unidade_medida: 'pessoas' }],
      graficos: [{ chave: 'por_mes', titulo: 'Por mês', tipo: 'linha', series: [] }],
      tabela: { colunas: ['data'], linhas: [] },
    }));
    expect(resposta.sem_dados).toBe(true);
    expect(resposta.kpis[0].valor).toBe(40);
    expect(resposta.graficos[0].series).toEqual([]);
    expect(resposta.tabela.linhas).toEqual([]);
  });

  test('visualizador não recebe as colunas pessoais, nem nas linhas', () => {
    const tabela = {
      colunas: ['data', 'beneficiario', 'cpf', 'tipo'],
      linhas: [{ data: '2026-11-03', beneficiario: 'Maria', cpf: '***.456.789-**', tipo: 'social' }],
    };
    const paraVisualizador = montarDashboard(base({ perfil: 'visualizador', tabela, colunasPessoais: ['beneficiario', 'cpf'] }));
    expect(paraVisualizador.tabela).toEqual({ colunas: ['data', 'tipo'], linhas: [{ data: '2026-11-03', tipo: 'social' }] });
    expect(JSON.stringify(paraVisualizador)).not.toMatch(/Maria|456/);

    const paraOperador = montarDashboard(base({ perfil: 'operador', tabela, colunasPessoais: ['beneficiario', 'cpf'] }));
    expect(paraOperador.tabela.colunas).toEqual(['data', 'beneficiario', 'cpf', 'tipo']);
  });

  test('campos a mais nas linhas, fora de `colunas`, não escapam', () => {
    const { tabela } = montarDashboard(base({
      tabela: { colunas: ['data'], linhas: [{ data: '2026-11-03', cpf: '12345678901' }] },
    }));
    expect(tabela.linhas).toEqual([{ data: '2026-11-03' }]);
  });

  test('limita a 10 linhas por padrão; limiteLinhas: null desliga', () => {
    const linhas = Array.from({ length: 15 }, (_, i) => ({ n: i }));
    expect(montarDashboard(base({ tabela: { colunas: ['n'], linhas } })).tabela.linhas).toHaveLength(10);
    expect(montarDashboard(base({ tabela: { colunas: ['n'], linhas }, limiteLinhas: null })).tabela.linhas).toHaveLength(15);
  });

  test('campos opcionais de KPI do dashboard-geral passam adiante', () => {
    const { kpis } = montarDashboard(base({
      kpis: [{
        chave: 'atendimentos', rotulo: 'Atendimentos', valor: 120, unidade_medida: 'atendimentos',
        valor_anterior: '100', variacao_percentual: 20, detalhe: '/api/dashboard/atendimentos',
      }],
    }));
    expect(kpis[0]).toMatchObject({ valor_anterior: 100, variacao_percentual: 20, detalhe: '/api/dashboard/atendimentos' });
  });

  test('sem tabela → null', () => {
    expect(montarDashboard(base()).tabela).toBeNull();
  });

  test.each([
    [{ kpis: [{ chave: 'x', valor: 1, unidade_medida: 'u' }] }, /sem rótulo/],
    [{ kpis: [{ chave: 'x', rotulo: 'X', valor: 1 }] }, /sem unidade_medida/],
    [{ kpis: [{ chave: 'x', rotulo: 'X', valor: 'muitos', unidade_medida: 'u' }] }, /não é número/],
    [{ graficos: [{ chave: 'g', titulo: 'G', tipo: 'radar', series: [] }] }, /tipo inválido/],
    [{ semDados: undefined }, /semDados/],
    [{ perfil: undefined }, /perfil/],
    [{ periodo: {} }, /lerPeriodo/],
  ])('erro de montagem %#', (extra, mensagem) => {
    expect(() => montarDashboard(base(extra))).toThrow(mensagem);
  });
});

describe('calcularTaxa', () => {
  test.each([
    [3, 4, 0.75],
    [2, 3, 0.6667],
    [0, 5, 0],
    ['18', '24', 0.75],
  ])('%p / %p = %p', (n, d, esperado) => {
    expect(calcularTaxa(n, d)).toBe(esperado);
  });

  test('denominador 0 ou ausente → null, nunca 0 (RNF16)', () => {
    expect(calcularTaxa(0, 0)).toBeNull();
    expect(calcularTaxa(5, null)).toBeNull();
    expect(calcularTaxa(undefined, 3)).toBeNull();
  });

  test('aceita outro número de casas', () => {
    expect(calcularTaxa(1, 3, 2)).toBe(0.33);
  });
});
