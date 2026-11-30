// Senhas (RNF11, SPEC-auth regra 1): hash scrypt com sal, sem dependência externa.
// Formato guardado: scrypt$<N>$<r>$<p>$<sal base64>$<hash base64>. Os parâmetros ficam no próprio hash,
// então podem subir no futuro sem invalidar as senhas antigas.
const crypto = require('crypto');

const PARAMETROS = Object.freeze({ N: 16384, r: 8, p: 1 });
const TAMANHO_SAL = 16;
const TAMANHO_CHAVE = 64;

function derivar(senha, sal, { N, r, p }) {
  return new Promise((resolve, reject) => {
    // maxmem acima de 128 * N * r para não estourar o limite padrão do Node.
    crypto.scrypt(senha, sal, TAMANHO_CHAVE, { N, r, p, maxmem: 256 * N * r }, (erro, chave) => {
      if (erro) reject(erro);
      else resolve(chave);
    });
  });
}

async function gerarHash(senha) {
  const sal = crypto.randomBytes(TAMANHO_SAL);
  const chave = await derivar(senha, sal, PARAMETROS);
  const { N, r, p } = PARAMETROS;
  return `scrypt$${N}$${r}$${p}$${sal.toString('base64')}$${chave.toString('base64')}`;
}

/** true se a senha confere com o hash. Hash em formato desconhecido → false (nunca lança). */
async function conferirSenha(senha, hash) {
  const partes = typeof hash === 'string' ? hash.split('$') : [];
  if (partes.length !== 6 || partes[0] !== 'scrypt') return false;
  const [, N, r, p, salBase64, chaveBase64] = partes;
  const esperada = Buffer.from(chaveBase64, 'base64');
  try {
    const obtida = await derivar(String(senha), Buffer.from(salBase64, 'base64'), { N: Number(N), r: Number(r), p: Number(p) });
    return esperada.length === obtida.length && crypto.timingSafeEqual(esperada, obtida);
  } catch {
    return false;
  }
}

/** Regra de senha (SPEC-usuarios regra 2): mínimo de 8 caracteres, com letra e número. Devolve a mensagem ou null. */
function problemaNaSenha(senha) {
  if (typeof senha !== 'string' || senha.length < 8) return 'mínimo de 8 caracteres';
  if (senha.length > 200) return 'máximo de 200 caracteres';
  if (!/[A-Za-zÀ-ÿ]/.test(senha) || !/\d/.test(senha)) return 'precisa ter letras e números';
  return null;
}

module.exports = { gerarHash, conferirSenha, problemaNaSenha };
