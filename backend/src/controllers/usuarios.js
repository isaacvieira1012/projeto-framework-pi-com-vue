// Recebe a requisição, chama o service e devolve a resposta. Sem regra de negócio.
const { responder } = require('./responder');
const service = require('../services/usuarios');

const semCorpo = (acao, status) => async (req, res, next) => {
  try {
    await acao(req);
    res.status(status).end();
  } catch (erro) {
    next(erro);
  }
};

const regenerarSessao = (req) => new Promise((resolve, reject) => req.session.regenerate((e) => (e ? reject(e) : resolve())));
const salvarSessao = (req) => new Promise((resolve, reject) => req.session.save((e) => (e ? reject(e) : resolve())));

async function trocarMinhaSenha(req, res, next) {
  try {
    await service.trocarMinhaSenha(req.body, req.usuario, req.sessionID);
    // Rotaciona o identificador da sessão atual após trocar a senha (anti-fixação pós-credencial).
    if (req.session && typeof req.session.regenerate === 'function') {
      await regenerarSessao(req);
      req.session.usuarioId = req.usuario.id;
      await salvarSessao(req);
    }
    res.status(204).end();
  } catch (erro) {
    next(erro);
  }
}

module.exports = {
  // Públicas
  cadastroPublico: responder(async (req) => ({ dados: await service.cadastroPublico(req.body) }), 201),
  pedirRecuperacao: semCorpo((req) => service.pedirRecuperacao(req.body), 202),
  redefinirSenha: semCorpo((req) => service.redefinirSenha(req.body), 204),
  // Própria conta
  editarMinhaConta: responder(async (req) => ({ dados: await service.editarMinhaConta(req.body, req.usuario) })),
  trocarMinhaSenha,
  // Administração
  listar: responder((req) => service.listar(req.query)),
  obter: responder(async (req) => ({ dados: await service.obter(req.params.id) })),
  criar: responder(async (req) => ({ dados: await service.criar(req.body, req.usuario) }), 201),
  editar: responder(async (req) => ({ dados: await service.editar(req.params.id, req.body, req.usuario) })),
  alterarStatus: responder(async (req) => ({ dados: await service.alterarStatus(req.params.id, req.body, req.usuario) })),
  aprovar: responder(async (req) => ({ dados: await service.aprovar(req.params.id, req.body, req.usuario) })),
  listarPerfis: responder(async () => ({ dados: await service.listarPerfis() })),
};
