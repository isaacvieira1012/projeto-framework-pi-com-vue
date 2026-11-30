// Recebe a requisição, chama o service e devolve a resposta. Sem regra de negócio.
const { responder } = require('./responder');
const service = require('../services/voluntarios');

module.exports = {
  listar: responder((req) => service.listar(req.query, req.usuario)),
  obter: responder(async (req) => ({ dados: await service.obter(req.params.id, req.usuario) })),
  criar: responder(async (req) => ({ dados: await service.criar(req.body, req.usuario) }), 201),
  editar: responder(async (req) => ({ dados: await service.editar(req.params.id, req.body, req.usuario) })),
  alterarSituacao: responder(async (req) => ({ dados: await service.alterarSituacao(req.params.id, req.body, req.usuario) })),
  listarParticipacoes: responder((req) => service.listarParticipacoes(req.params.id, req.query)),
  registrarParticipacao: responder(async (req) => ({ dados: await service.registrarParticipacao(req.params.id, req.body, req.usuario) }), 201),
  corrigirParticipacao: responder(async (req) => ({
    dados: await service.corrigirParticipacao(req.params.id, req.params.participacaoId, req.body, req.usuario),
  })),
  dashboard: responder((req) => service.dashboard(req.query, req.usuario)),
};
