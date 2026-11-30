// Categorias de projeto: lista para todos, criação só pelo admin (SPEC.md §7.6).
const { pool, comTransacao } = require('../config/database');
const { Validador } = require('../utils/validacao');
const { lerPaginacao, montarPaginacao } = require('../utils/paginacao');
const { registrarAuditoria } = require('../utils/auditoria');
const { ErroConflito } = require('../utils/erros');
const repo = require('../repositories/categorias');

async function listar(query = {}) {
  const paginacao = lerPaginacao(query);
  const [dados, total] = await Promise.all([repo.listar(pool, paginacao), repo.contar(pool)]);
  return { dados, paginacao: montarPaginacao(paginacao, total) };
}

async function criar(entrada, usuario) {
  const v = new Validador(entrada);
  const nome = v.texto('nome', { obrigatorio: true, max: 60 });
  v.verificar();
  return comTransacao(async (client) => {
    if (await repo.existeNome(client, nome)) {
      throw new ErroConflito('Já existe uma categoria com este nome', { nome: 'já cadastrado' });
    }
    const criada = await repo.inserir(client, nome);
    await registrarAuditoria(client, {
      usuarioId: usuario ? usuario.id : null,
      acao: 'criar',
      entidade: 'categoria',
      entidadeId: criada.id,
      detalhes: { depois: criada },
    });
    return criada;
  });
}

module.exports = { listar, criar };
