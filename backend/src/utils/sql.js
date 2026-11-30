// Utilitários compartilhados de construção segura de parâmetros SQL.

/** Escapa curingas (%, _, \) para buscas literais em cláusulas ILIKE / LIKE. */
function escaparLike(texto) {
  return String(texto).replace(/[\\%_]/g, (c) => `\\${c}`);
}

module.exports = { escaparLike };
