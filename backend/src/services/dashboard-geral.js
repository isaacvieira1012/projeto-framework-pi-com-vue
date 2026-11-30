// Painéis Início e Institucional (SPEC-dashboard-geral.md, RF12–RF17).
const { pool } = require('../config/database');
const { lerPeriodo } = require('../utils/periodo');
const { montarDashboard } = require('../utils/dashboard');
const repo = require('../repositories/dashboard-geral');

const DIA_MS = 24 * 60 * 60 * 1000;
const paraData = (texto) => new Date(`${texto}T00:00:00Z`);
const paraTexto = (data) => data.toISOString().slice(0, 10);

/** Período imediatamente anterior e de mesmo tamanho (RF17). Se o período for aberto (data parcial), devolve null. */
function periodoAnterior({ data_inicio: inicio, data_fim: fim }) {
  if (!inicio || !fim) return null;
  const dias = Math.round((paraData(fim) - paraData(inicio)) / DIA_MS) + 1;
  const fimAnterior = new Date(paraData(inicio).getTime() - DIA_MS);
  const inicioAnterior = new Date(fimAnterior.getTime() - (dias - 1) * DIA_MS);
  return { data_inicio: paraTexto(inicioAnterior), data_fim: paraTexto(fimAnterior) };
}

/** Variação em % com 1 casa; sem base de comparação (anterior 0 ou null) → null. */
function variacao(atual, anterior) {
  if (atual === null || anterior === null || anterior === undefined || Number(anterior) === 0) return null;
  return Math.round(((Number(atual) - Number(anterior)) / Number(anterior)) * 1000) / 10;
}

const KPIS_INICIO = [
  { chave: 'atendimentos', rotulo: 'Atendimentos', unidade_medida: 'atendimentos', detalhe: '/api/dashboard/atendimentos' },
  { chave: 'beneficiarios_atendidos', rotulo: 'Beneficiários atendidos', unidade_medida: 'pessoas', detalhe: '/api/dashboard/beneficiarios' },
  { chave: 'taxa_frequencia', rotulo: 'Taxa de frequência', unidade_medida: '%', detalhe: '/api/dashboard/frequencia' },
  { chave: 'refeicoes_servidas', rotulo: 'Refeições servidas', unidade_medida: 'refeições', detalhe: '/api/dashboard/refeicoes' },
  { chave: 'visitas_realizadas', rotulo: 'Visitas realizadas', unidade_medida: 'visitas', detalhe: '/api/dashboard/visitas' },
  { chave: 'horas_voluntariado', rotulo: 'Horas de voluntariado', unidade_medida: 'horas', detalhe: '/api/dashboard/voluntarios' },
  { chave: 'utilizacoes_espacos', rotulo: 'Uso dos espaços', unidade_medida: 'utilizações', detalhe: '/api/dashboard/espacos' },
];

async function inicio(query = {}, usuario) {
  const periodo = lerPeriodo(query, { padraoMesCorrente: true });
  const baseAnterior = periodoAnterior(periodo);
  const anterior = baseAnterior ? { ...baseAnterior, unidade_id: periodo.unidade_id } : null;
  const [atual, antes, bens, painel] = await Promise.all([
    repo.indicadoresDoPeriodo(pool, periodo),
    anterior ? repo.indicadoresDoPeriodo(pool, anterior) : Promise.resolve({}),
    repo.bensAtivos(pool, periodo.unidade_id),
    // Gráficos e tabela da tela Início = os mesmos do Institucional (uma consulta, números iguais nas duas telas).
    repo.institucional(pool, periodo),
  ]);
  const kpis = KPIS_INICIO.map((k) => ({
    ...k,
    valor: atual[k.chave],
    valor_anterior: antes[k.chave] ?? null,
    variacao_percentual: variacao(atual[k.chave], antes[k.chave]),
  }));
  kpis.push({ chave: 'bens_ativos', rotulo: 'Bens ativos hoje', unidade_medida: 'bens', valor: bens, detalhe: '/api/dashboard/patrimonio' });
  kpis.push({
    chave: 'projetos_ativos', rotulo: 'Projetos em andamento', unidade_medida: 'projetos',
    valor: painel.totais.projetos_em_andamento, detalhe: '/api/dashboard/institucional',
  });

  const semDados = KPIS_INICIO.every((k) => atual[k.chave] === null || Number(atual[k.chave]) === 0);
  return montarDashboard({
    periodo,
    perfil: usuario.perfil,
    semDados,
    kpis,
    graficos: [
      { chave: 'atendimentos_por_mes', titulo: 'Atendimentos por mês', tipo: 'barra', series: painel.porMes },
      { chave: 'projetos_por_categoria', titulo: 'Distribuição por categoria', tipo: 'pizza', series: painel.porCategoria },
    ],
    tabela: { colunas: ['nome', 'responsavel', 'data_inicio', 'data_fim', 'status'], linhas: painel.projetos },
  });
}

async function institucional(query = {}, usuario) {
  const periodo = lerPeriodo(query, { padraoMesCorrente: true });
  const { totais, porMes, porCategoria, projetos } = await repo.institucional(pool, periodo);
  return montarDashboard({
    periodo,
    perfil: usuario.perfil,
    semDados: totais.atendimentos === 0 && porMes.length === 0,
    kpis: [
      { chave: 'total_atendimentos', rotulo: 'Total de atendimentos', valor: totais.atendimentos, unidade_medida: 'atendimentos' },
      {
        chave: 'beneficiarios_ativos',
        rotulo: periodo.unidade_id ? 'Beneficiários ativos atendidos na unidade' : 'Beneficiários ativos',
        valor: totais.beneficiarios_ativos,
        unidade_medida: 'pessoas',
      },
      { chave: 'projetos_em_andamento', rotulo: 'Projetos em andamento', valor: totais.projetos_em_andamento, unidade_medida: 'projetos' },
    ],
    graficos: [
      { chave: 'atendimentos_por_mes', titulo: 'Atendimentos recentes', tipo: 'linha', series: porMes },
      { chave: 'projetos_por_categoria', titulo: 'Distribuição por categoria', tipo: 'pizza', series: porCategoria },
    ],
    tabela: { colunas: ['nome', 'responsavel', 'data_inicio', 'data_fim', 'status'], linhas: projetos },
  });
}

module.exports = { inicio, institucional, periodoAnterior, variacao };
