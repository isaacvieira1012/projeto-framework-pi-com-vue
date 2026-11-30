// Recebe a requisição, chama o service e devolve a resposta. Sem regra de negócio.
const { responder } = require('./responder');
const service = require('../services/projetos');

module.exports = {
  listar: responder((req) => service.listar(req.query)),
  obter: responder(async (req) => ({ dados: await service.obter(req.params.id) })),
  historico: responder((req) => service.historico(req.params.id, req.query)),
  criar: responder(async (req) => ({ dados: await service.criar(req.body, req.usuario) }), 201),
  editar: responder(async (req) => ({ dados: await service.editar(req.params.id, req.body, req.usuario) })),
  alterarStatus: responder(async (req) => ({ dados: await service.alterarStatus(req.params.id, req.body, req.usuario) })),
};
