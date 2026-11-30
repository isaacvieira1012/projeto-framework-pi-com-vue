// Recebe a requisição, chama o service e devolve a resposta. Sem regra de negócio.
const { responder } = require('./responder');
const service = require('../services/beneficiarios');

module.exports = {
  listar: responder((req) => service.listar(req.query, req.usuario)),
  obter: responder(async (req) => ({ dados: await service.obter(req.params.id, req.usuario) })),
  historico: responder((req) => service.historico(req.params.id, req.query)),
  dashboard: responder((req) => service.dashboard(req.query, req.usuario)),
  resumoTela: responder(async (req) => ({ dados: await service.resumoTela(req.query, req.usuario) })),
  criar: responder(async (req) => ({ dados: await service.criar(req.body, req.usuario) }), 201),
  editar: responder(async (req) => ({ dados: await service.editar(req.params.id, req.body, req.usuario) })),
  alterarStatus: responder(async (req) => ({ dados: await service.alterarStatus(req.params.id, req.body, req.usuario) })),
  vincular: responder(async (req) => ({ dados: await service.vincular(req.params.id, req.body, req.usuario) }), 201),
  encerrarVinculo: responder(async (req) => ({
    dados: await service.encerrarVinculo(req.params.id, req.params.projetoId, req.body, req.usuario),
  })),
};
