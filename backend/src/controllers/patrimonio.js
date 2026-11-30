// Recebe a requisição, chama o service e devolve a resposta. Sem regra de negócio.
const { responder } = require('./responder');
const service = require('../services/patrimonio');

module.exports = {
  listar: responder((req) => service.listar(req.query)),
  obter: responder(async (req) => ({ dados: await service.obter(req.params.id) })),
  criar: responder(async (req) => ({ dados: await service.criar(req.body, req.usuario) }), 201),
  editar: responder(async (req) => ({ dados: await service.editar(req.params.id, req.body, req.usuario) })),
  listarMovimentacoes: responder((req) => service.listarMovimentacoes(req.params.id, req.query)),
  movimentar: responder(async (req) => ({ dados: await service.movimentar(req.params.id, req.body, req.usuario) }), 201),
  dashboard: responder((req) => service.dashboard(req.query, req.usuario)),
};
