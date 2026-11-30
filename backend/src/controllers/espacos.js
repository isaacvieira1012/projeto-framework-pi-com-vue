// Recebe a requisição, chama o service e devolve a resposta. Sem regra de negócio.
const { responder } = require('./responder');
const service = require('../services/espacos');

module.exports = {
  listar: responder((req) => service.listar(req.query)),
  obter: responder(async (req) => ({ dados: await service.obter(req.params.id) })),
  criar: responder(async (req) => ({ dados: await service.criar(req.body, req.usuario) }), 201),
  editar: responder(async (req) => ({ dados: await service.editar(req.params.id, req.body, req.usuario) })),
  alterarSituacao: responder(async (req) => ({ dados: await service.alterarSituacao(req.params.id, req.body, req.usuario) })),
  listarReservas: responder((req) => service.listarReservas(req.query)),
  criarUtilizacao: responder(async (req) => ({ dados: await service.criarUtilizacao(req.params.id, req.body, req.usuario) }), 201),
  corrigirUtilizacao: responder(async (req) => ({ dados: await service.corrigirUtilizacao(req.params.utilizacaoId, req.body, req.usuario) })),
  alterarStatusUtilizacao: responder(async (req) => ({
    dados: await service.alterarStatusUtilizacao(req.params.utilizacaoId, req.body, req.usuario),
  })),
  dashboard: responder((req) => service.dashboard(req.query, req.usuario)),
};
