// Monta a resposta padrão dos dashboards (SPEC.md §7.10). Modelo de uso em um service:
//
//   async function dashboard(query, usuario) {
//     const periodo = lerPeriodo(query, { padraoMesCorrente: true });
//     const totais = await repo.totaisDoPeriodo(periodo);          // COUNT/SUM/GROUP BY no banco
//     const porMes = await repo.porMes(periodo);
//     const ultimos = await repo.ultimos(periodo, 10);
//     return montarDashboard({
//       periodo,
//       perfil: usuario.perfil,
//       semDados: totais.registros === 0,
//       kpis: [
//         { chave: 'total_atendimentos', rotulo: 'Atendimentos realizados', valor: totais.total, unidade_medida: 'atendimentos' },
//         { chave: 'taxa', rotulo: 'Taxa de frequência', valor: calcularTaxa(totais.presentes, totais.registros), unidade_medida: '%' },
//       ],
//       graficos: [{ chave: 'por_mes', titulo: 'Atendimentos por mês', tipo: 'barra', series: porMes }],
//       tabela: { colunas: ['data', 'beneficiario', 'tipo'], linhas: ultimos },
//       colunasPessoais: ['beneficiario'],   // somem para o visualizador (§7.6, nota ¹)
//     });
//   }
//
// Erros de montagem (KPI sem rótulo, tipo de gráfico inválido...) são erros de programação e lançam Error comum.

const TIPOS_GRAFICO = Object.freeze(['barra', 'linha', 'pizza']);
const LIMITE_LINHAS_PADRAO = 10;

function exigir(condicao, mensagem) {
  if (!condicao) throw new Error(`Dashboard mal montado: ${mensagem}`);
}

function ehNumeroOuNulo(valor) {
  return valor === null || (typeof valor === 'number' && Number.isFinite(valor));
}

// O pg devolve COUNT/SUM/DECIMAL como texto; converte para número (null continua null).
function paraNumero(valor) {
  if (valor === null || valor === undefined) return null;
  const numero = Number(valor);
  return Number.isFinite(numero) ? numero : valor;
}

function normalizarKpi(kpi) {
  exigir(kpi && typeof kpi.chave === 'string', 'KPI sem chave');
  exigir(typeof kpi.rotulo === 'string' && kpi.rotulo !== '', `KPI "${kpi.chave}" sem rótulo (RNF14)`);
  exigir(typeof kpi.unidade_medida === 'string' && kpi.unidade_medida !== '', `KPI "${kpi.chave}" sem unidade_medida (RNF14)`);
  const normalizado = {
    chave: kpi.chave,
    rotulo: kpi.rotulo,
    valor: paraNumero(kpi.valor),
    unidade_medida: kpi.unidade_medida,
  };
  exigir(ehNumeroOuNulo(normalizado.valor), `KPI "${kpi.chave}" com valor que não é número`);
  // Campos opcionais, usados pelo dashboard-geral (RF16, RF17).
  if ('valor_anterior' in kpi) normalizado.valor_anterior = paraNumero(kpi.valor_anterior);
  if ('variacao_percentual' in kpi) normalizado.variacao_percentual = paraNumero(kpi.variacao_percentual);
  if ('detalhe' in kpi) normalizado.detalhe = kpi.detalhe;
  return normalizado;
}

function normalizarGrafico(grafico) {
  exigir(grafico && typeof grafico.chave === 'string', 'gráfico sem chave');
  exigir(typeof grafico.titulo === 'string' && grafico.titulo !== '', `gráfico "${grafico.chave}" sem título`);
  exigir(TIPOS_GRAFICO.includes(grafico.tipo), `gráfico "${grafico.chave}" com tipo inválido (use ${TIPOS_GRAFICO.join(', ')})`);
  exigir(Array.isArray(grafico.series), `gráfico "${grafico.chave}" sem series`);
  return {
    chave: grafico.chave,
    titulo: grafico.titulo,
    tipo: grafico.tipo,
    series: grafico.series.map((ponto) => ({ rotulo: String(ponto.rotulo), valor: paraNumero(ponto.valor) })),
  };
}

function normalizarTabela(tabela, { perfil, colunasPessoais, limiteLinhas }) {
  if (tabela === null || tabela === undefined) return null;
  exigir(Array.isArray(tabela.colunas) && Array.isArray(tabela.linhas), 'tabela precisa de colunas e linhas');

  const ocultas = perfil === 'visualizador' ? new Set(colunasPessoais) : new Set();
  const colunas = tabela.colunas.filter((coluna) => !ocultas.has(coluna));
  const linhasLimitadas = limiteLinhas === null ? tabela.linhas : tabela.linhas.slice(0, limiteLinhas);
  // Cada linha sai só com as colunas visíveis: um campo pessoal nunca escapa por estar a mais na linha.
  const linhas = linhasLimitadas.map((linha) => Object.fromEntries(colunas.map((coluna) => [coluna, linha[coluna] ?? null])));
  return { colunas, linhas };
}

/**
 * Monta { periodo, atualizado_em, sem_dados, kpis, graficos, tabela }.
 * - semDados: obrigatório e decidido pelo módulo (um KPI de "retrato atual" pode ter valor num período vazio).
 * - colunasPessoais: colunas da tabela que o visualizador não vê.
 * - limiteLinhas: 10 por padrão; null desliga o limite (ex.: tabela comparativa de unidades).
 */
function montarDashboard({
  periodo, semDados, kpis = [], graficos = [], tabela = null,
  perfil, colunasPessoais = [], limiteLinhas = LIMITE_LINHAS_PADRAO, agora = new Date(),
}) {
  exigir(periodo && 'data_inicio' in periodo && 'data_fim' in periodo, 'periodo deve vir de lerPeriodo()');
  exigir(typeof semDados === 'boolean', 'semDados precisa ser true ou false');
  exigir(typeof perfil === 'string', 'perfil do usuário é obrigatório (define as colunas visíveis)');

  return {
    periodo: { data_inicio: periodo.data_inicio, data_fim: periodo.data_fim, unidade_id: periodo.unidade_id ?? null },
    atualizado_em: agora.toISOString(),
    sem_dados: semDados,
    kpis: kpis.map(normalizarKpi),
    graficos: graficos.map(normalizarGrafico),
    tabela: normalizarTabela(tabela, { perfil, colunasPessoais, limiteLinhas }),
  };
}

/**
 * numerador / denominador com `casas` decimais (padrão 4, como a taxa de frequência).
 * Denominador 0 ou ausente → null, nunca 0 (RNF16).
 */
function calcularTaxa(numerador, denominador, casas = 4) {
  const n = Number(numerador);
  const d = Number(denominador);
  if (!Number.isFinite(n) || !Number.isFinite(d) || d === 0) return null;
  const fator = 10 ** casas;
  return Math.round((n / d) * fator) / fator;
}

module.exports = { montarDashboard, calcularTaxa, TIPOS_GRAFICO, LIMITE_LINHAS_PADRAO };
