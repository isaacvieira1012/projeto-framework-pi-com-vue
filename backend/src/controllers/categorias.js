// Recebe a requisição, chama o service e devolve a resposta. Sem regra de negócio.
const { responder } = require('./responder');
const service = require('../services/categorias');

module.exports = {
  listar: responder((req) => service.listar(req.query)),
  criar: responder(async (req) => ({ dados: await service.criar(req.body, req.usuario) }), 201),
};
