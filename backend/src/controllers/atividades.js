// Recebe a requisição, chama o service e devolve a resposta. Sem regra de negócio.
const { responder } = require('./responder');
const service = require('../services/atividades');

module.exports = {
  listarDoProjeto: responder((req) => service.listarDoProjeto(req.params.id, req.query)),
  criar: responder(async (req) => ({ dados: await service.criar(req.params.id, req.body, req.usuario) }), 201),
  obter: responder(async (req) => ({ dados: await service.obter(req.params.id) })),
  editar: responder(async (req) => ({ dados: await service.editar(req.params.id, req.body, req.usuario) })),
  alterarStatus: responder(async (req) => ({ dados: await service.alterarStatus(req.params.id, req.body, req.usuario) })),
};
