// Varredura de CPF (SPEC.md §12): nenhuma resposta para perfil ≠ admin pode conter um CPF completo,
// nem só com dígitos (11 seguidos) nem formatado (000.000.000-00). Reusado por todos os módulos com dados pessoais.

const SO_DIGITOS = /(?<!\d)\d{11}(?!\d)/;
const FORMATADO = /\d{3}\.\d{3}\.\d{3}-\d{2}/;

function encontrarCpfCompleto(corpo) {
  const texto = typeof corpo === 'string' ? corpo : JSON.stringify(corpo);
  const achado = texto.match(SO_DIGITOS) || texto.match(FORMATADO);
  return achado ? achado[0] : null;
}

/** Falha o teste se a resposta (objeto do Supertest ou corpo) tiver um CPF completo. */
function esperarSemCpfCompleto(respostaOuCorpo) {
  const corpo = respostaOuCorpo && respostaOuCorpo.body !== undefined ? respostaOuCorpo.body : respostaOuCorpo;
  const achado = encontrarCpfCompleto(corpo);
  if (achado) {
    throw new Error(`Resposta contém CPF completo: ${achado}`);
  }
}

module.exports = { encontrarCpfCompleto, esperarSemCpfCompleto };
