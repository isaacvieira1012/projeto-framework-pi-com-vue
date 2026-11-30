// Recebe a requisição, chama o service e devolve a resposta. Sem regra de negócio.
const { responder } = require('./responder');
const service = require('../services/relatorios');

/** Envia um CSV para baixar. `filename*` leva o nome em UTF-8; `filename` é a versão sem acento. */
function enviarCsv(res, nome, conteudo) {
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="${nome}"; filename*=UTF-8''${encodeURIComponent(nome)}`);
  res.send(conteudo);
}

module.exports = {
  tipos: responder(async (req) => ({ dados: service.listarTipos(req.usuario) })),
  gerar: responder(async (req) => ({ dados: await service.gerar(req.body, req.usuario) }), 201),
  listar: responder((req) => service.listar(req.query, req.usuario)),
  obter: responder(async (req) => ({ dados: await service.obter(req.params.id, req.usuario) })),
  arquivo: async (req, res, next) => {
    try {
      const { nome, conteudo } = await service.arquivo(req.params.id, req.usuario);
      enviarCsv(res, nome, conteudo);
    } catch (erro) {
      next(erro);
    }
  },
  enviarCsv,
};
