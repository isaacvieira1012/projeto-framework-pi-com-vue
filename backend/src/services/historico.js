// Tela Histórico (protótipo "Consulte os dados mês a mês e compare períodos diferentes").
// Não confundir com /api/auditoria (quem fez o quê): aqui são os indicadores consolidados por mês.
const { pool } = require('../config/database');
const { Validador, dataDeHoje } = require('../utils/validacao');
const { limitesDoMes } = require('../utils/periodo');
const repo = require('../repositories/historico');

const REGEX_MES = /^\d{4}-(0[1-9]|1[0-2])$/;

// Um mês está "enviado" quando tem pelo menos um registro em algum destes módulos; senão, "pendente".
// Meses depois do mês atual são "futuro". A regra fica aqui para o grupo ajustar num lugar só.
const MODULOS_DO_MES = Object.freeze(['atendimentos', 'frequencias', 'refeicoes', 'visitas']);

const INDICADORES = Object.freeze([
  { chave: 'atendimentos', rotulo: 'Total de atendimentos', unidade_medida: 'atendimentos', variacao: 'percentual' },
  { chave: 'beneficiarios_atendidos', rotulo: 'Beneficiários atendidos', unidade_medida: 'pessoas', variacao: 'percentual' },
  // Decisão do grupo: o banco não registra duração de atendimento. Fica null nos dois meses (RNF16), nunca 0.
  { chave: 'horas_atendimento', rotulo: 'Horas de atendimento (sem dado no banco)', unidade_medida: 'horas', variacao: 'percentual' },
  { chave: 'projetos_ativos', rotulo: 'Projetos ativos no mês', unidade_medida: 'projetos', variacao: 'percentual' },
  { chave: 'frequencia_media', rotulo: 'Frequência média', unidade_medida: '%', variacao: 'pontos' },
]);

/** Variação de A para B: em % (1 casa) para contagens; em pontos percentuais para taxas. Sem base → null. */
function variacao(tipo, a, b) {
  if (a === null || a === undefined || b === null || b === undefined) return null;
  if (tipo === 'pontos') return Math.round((Number(b) - Number(a)) * 10) / 10;
  if (Number(a) === 0) return null;
  return Math.round(((Number(b) - Number(a)) / Number(a)) * 1000) / 10;
}

function lerMes(v, campo) {
  const valor = v.bruto(campo);
  if (v.semValor(campo, valor, true)) return null;
  if (typeof valor !== 'string' || !REGEX_MES.test(valor.trim())) return v.erro(campo, 'use o formato AAAA-MM');
  return valor.trim();
}

/** GET /api/historico/meses?ano=&unidade_id= — situação de cada mês do ano (Enviado / Pendente / futuro). */
async function meses(query = {}, { hoje = dataDeHoje() } = {}) {
  const v = new Validador(query);
  const ano = v.inteiro('ano', { min: 2000, max: 2100 }) ?? Number(hoje.slice(0, 4));
  const unidadeId = v.id('unidade_id') ?? null;
  v.verificar('Filtro inválido');

  const mesAtual = hoje.slice(0, 7);
  const linhas = await repo.registrosPorMes(pool, ano, unidadeId);
  return {
    ano,
    unidade_id: unidadeId,
    meses: linhas.map(({ mes, ...registros }) => {
      const total = MODULOS_DO_MES.reduce((soma, modulo) => soma + registros[modulo], 0);
      let situacao = total > 0 ? 'enviado' : 'pendente';
      if (mes > mesAtual) situacao = 'futuro';
      return { mes, situacao, registros };
    }),
  };
}

/** GET /api/historico/comparativo?mes_a=AAAA-MM&mes_b=AAAA-MM&unidade_id= */
async function comparativo(query = {}) {
  const v = new Validador(query);
  const mesA = lerMes(v, 'mes_a');
  const mesB = lerMes(v, 'mes_b');
  const unidadeId = v.id('unidade_id') ?? null;
  v.verificar('Filtro inválido');

  const limitesA = limitesDoMes(`${mesA}-01`);
  const limitesB = limitesDoMes(`${mesB}-01`);
  const [valoresA, valoresB, porCategoria] = await Promise.all([
    repo.indicadoresDoMes(pool, limitesA, unidadeId),
    repo.indicadoresDoMes(pool, limitesB, unidadeId),
    repo.atendimentosPorCategoria(pool, limitesA, limitesB, unidadeId),
  ]);
  const valor = (linha, chave) => (linha[chave] === undefined ? null : linha[chave]);

  return {
    mes_a: mesA,
    mes_b: mesB,
    unidade_id: unidadeId,
    indicadores: INDICADORES.map((ind) => {
      const a = valor(valoresA, ind.chave);
      const b = valor(valoresB, ind.chave);
      return {
        chave: ind.chave,
        rotulo: ind.rotulo,
        unidade_medida: ind.unidade_medida,
        valor_a: a,
        valor_b: b,
        variacao: variacao(ind.variacao, a, b),
        tipo_variacao: ind.variacao,
      };
    }),
    por_categoria: porCategoria,
  };
}

module.exports = { meses, comparativo, variacao, MODULOS_DO_MES };
