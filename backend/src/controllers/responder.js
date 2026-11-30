// Monta o handler do Express a partir de uma função que devolve o corpo da resposta.
// Qualquer erro (inclusive de função async) segue para o middleware de erros.
//
//   module.exports = {
//     obter: responder(async (req) => ({ dados: await service.obter(req.params.id) })),
//     criar: responder(async (req) => ({ dados: await service.criar(req.body, req.usuario) }), 201),
//   };
function responder(acao, status = 200) {
  return async function handler(req, res, next) {
    try {
      const corpo = await acao(req);
      res.status(status).json(corpo);
    } catch (erro) {
      next(erro);
    }
  };
}

module.exports = { responder };
