// Recebe a requisição, chama o service e devolve a resposta. Sem regra de negócio.
const { responder } = require('./responder');
const service = require('../services/atendimentos');

module.exports = {
  listar: responder((req) => service.listar(req.query, req.usuario)),
  obter: responder(async (req) => ({ dados: await service.obter(req.params.id, req.usuario) })),
  criar: responder(async (req) => ({ dados: await service.criar(req.body, req.usuario) }), 201),
  corrigir: responder(async (req) => ({ dados: await service.corrigir(req.params.id, req.body, req.usuario) })),
  alterarSituacao: responder(async (req) => ({ dados: await service.alterarSituacao(req.params.id, req.body, req.usuario) })),
  dashboard: responder((req) => service.dashboard(req.query, req.usuario)),
};
