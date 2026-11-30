// Recebe a requisição, chama o service e devolve a resposta. Sem regra de negócio.
const { responder } = require('./responder');
const service = require('../services/historico');

module.exports = {
  meses: responder(async (req) => ({ dados: await service.meses(req.query) })),
  comparativo: responder(async (req) => ({ dados: await service.comparativo(req.query) })),
};
