// Auditoria (SPEC.md §7.8, RNF13, RF29). Grava em log_auditoria DENTRO da transação da alteração:
//
//   await comTransacao(async (client) => {
//     const antes = await repo.buscarPorIdParaAtualizar(client, id);
//     const depois = await repo.atualizar(client, id, dados);
//     const detalhes = calcularDiferencas(antes, depois);
//     if (detalhes) {
//       await registrarAuditoria(client, { usuarioId, acao: 'corrigir', entidade: 'atendimento', entidadeId: id, detalhes });
//     }
//   });
//
// Proteções automáticas em `detalhes`: CPF sai mascarado; senha, hash e token nunca são gravados.
const { mascararCpf } = require('./cpf');
const repositorio = require('../repositories/auditoria');

const ACOES = Object.freeze([
  'criar', 'editar', 'corrigir', 'alterar_status', 'movimentar', 'importar', 'aprovar',
  'login', 'login_falhou', 'logout', 'redefinir_senha', 'exportar',
]);

// Campos que nunca entram no log, em qualquer nível do objeto.
const CAMPOS_PROIBIDOS = new Set(['senha', 'nova_senha', 'senha_atual', 'senha_hash', 'token', 'token_hash']);
// Campos de CPF que entram mascarados.
const CAMPOS_CPF = new Set(['cpf', 'beneficiario_cpf']);

/** Cópia de `valor` sem campos proibidos e com CPFs mascarados. */
function protegerDetalhes(valor) {
  if (Array.isArray(valor)) return valor.map(protegerDetalhes);
  if (valor === null || typeof valor !== 'object') return valor;
  const protegido = {};
  for (const [campo, conteudo] of Object.entries(valor)) {
    if (CAMPOS_PROIBIDOS.has(campo)) continue;
    protegido[campo] = CAMPOS_CPF.has(campo) ? mascararCpf(conteudo) : protegerDetalhes(conteudo);
  }
  return protegido;
}

function mesmoValor(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/**
 * Compara dois registros e devolve { antes, depois } só com os campos que mudaram,
 * ou null se nada mudou (um PUT sem mudança não grava auditoria).
 * `campos` limita a comparação; sem ele, compara a união das chaves dos dois objetos.
 */
function calcularDiferencas(antes, depois, campos) {
  const chaves = campos || [...new Set([...Object.keys(antes || {}), ...Object.keys(depois || {})])];
  const diferencas = { antes: {}, depois: {} };
  for (const chave of chaves) {
    const valorAntes = antes ? antes[chave] : undefined;
    const valorDepois = depois ? depois[chave] : undefined;
    if (!mesmoValor(valorAntes, valorDepois)) {
      diferencas.antes[chave] = valorAntes ?? null;
      diferencas.depois[chave] = valorDepois ?? null;
    }
  }
  return Object.keys(diferencas.depois).length > 0 ? diferencas : null;
}

/**
 * Grava uma linha em log_auditoria usando `executor` (o client da transação; só `login_falhou`
 * usa o pool, fora de transação). Se falhar, o erro sobe e a transação inteira é desfeita.
 */
async function registrarAuditoria(executor, { usuarioId = null, acao, entidade = null, entidadeId = null, detalhes = null }) {
  if (!executor || typeof executor.query !== 'function') {
    throw new Error('registrarAuditoria precisa do client da transação');
  }
  if (!ACOES.includes(acao)) {
    throw new Error(`Ação de auditoria desconhecida: ${acao}`);
  }
  if (entidade !== null && (typeof entidade !== 'string' || entidade.length > 60)) {
    throw new Error('Entidade de auditoria inválida (texto de até 60 caracteres)');
  }

  const detalhesTexto = detalhes === null || detalhes === undefined
    ? null
    : JSON.stringify(protegerDetalhes(detalhes));

  return repositorio.inserir(executor, { usuarioId, acao, entidade, entidadeId, detalhes: detalhesTexto });
}

module.exports = { registrarAuditoria, calcularDiferencas, protegerDetalhes, ACOES };
