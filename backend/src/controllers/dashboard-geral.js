// Recebe a requisição, chama o service e devolve a resposta. Sem regra de negócio.
const { responder } = require('./responder');
const service = require('../services/dashboard-geral');

module.exports = {
  inicio: responder((req) => service.inicio(req.query, req.usuario)),
  institucional: responder((req) => service.institucional(req.query, req.usuario)),
};
