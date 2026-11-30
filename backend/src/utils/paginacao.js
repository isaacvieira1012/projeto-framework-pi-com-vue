// Paginação das listas (SPEC.md §7.2): ?pagina= (1–10000, padrão 1) e ?por_pagina= (1–100, padrão 20).
const { Validador } = require('./validacao');

const POR_PAGINA_PADRAO = 20;
const POR_PAGINA_MAXIMO = 100;
const PAGINA_MAXIMA = 10000;

/** Lê pagina/por_pagina da query. Valor fora da faixa → ErroValidacao (400). */
function lerPaginacao(query = {}) {
  const v = new Validador(query);
  const pagina = v.inteiro('pagina', { min: 1, max: PAGINA_MAXIMA }) ?? 1;
  const porPagina = v.inteiro('por_pagina', { min: 1, max: POR_PAGINA_MAXIMO }) ?? POR_PAGINA_PADRAO;
  v.verificar('Paginação inválida');
  return { pagina, porPagina, limit: porPagina, offset: (pagina - 1) * porPagina };
}

/** Monta o objeto `paginacao` da resposta de lista. */
function montarPaginacao({ pagina, porPagina }, total) {
  return { pagina, por_pagina: porPagina, total: Number(total) };
}

module.exports = { lerPaginacao, montarPaginacao, POR_PAGINA_PADRAO, POR_PAGINA_MAXIMO, PAGINA_MAXIMA };
