// Filtro de período e unidade (SPEC.md §7.5): ?data_inicio=&data_fim=&unidade_id=
// Limites inclusivos; cada um é opcional; data_fim < data_inicio → 400.
const { Validador, dataDeHoje } = require('./validacao');

/** Primeiro e último dia do mês de uma data 'YYYY-MM-DD'. */
function limitesDoMes(data) {
  const [ano, mes] = data.split('-').map(Number);
  const ultimoDia = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  const mm = String(mes).padStart(2, '0');
  return { inicio: `${ano}-${mm}-01`, fim: `${ano}-${mm}-${String(ultimoDia).padStart(2, '0')}` };
}

/**
 * Lê o período da query.
 * Com `padraoMesCorrente` (dashboards), sem nenhuma das datas, o período vira o mês corrente.
 * Devolve sempre os três campos, com null quando não informados (a resposta ecoa o período usado).
 */
function lerPeriodo(query = {}, { padraoMesCorrente = false, hoje = dataDeHoje() } = {}) {
  const v = new Validador(query, { hoje });
  let dataInicio = v.data('data_inicio') ?? null;
  let dataFim = v.data('data_fim') ?? null;
  const unidadeId = v.id('unidade_id') ?? null;
  v.intervalo('data_inicio', dataInicio, 'data_fim', dataFim);
  v.verificar('Filtro de período inválido');

  if (padraoMesCorrente && dataInicio === null && dataFim === null) {
    const mes = limitesDoMes(hoje);
    dataInicio = mes.inicio;
    dataFim = mes.fim;
  }

  return { data_inicio: dataInicio, data_fim: dataFim, unidade_id: unidadeId };
}

module.exports = { lerPeriodo, limitesDoMes };
