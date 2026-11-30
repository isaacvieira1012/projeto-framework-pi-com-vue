// Login, logout e sessão atual. Trata o objeto de sessão do express-session (por isso não usa o responder()).
const service = require('../services/auth');
const { NOME_COOKIE, OPCOES_COOKIE } = require('../config/sessao');

// Versões em Promise dos métodos de callback da sessão.
const regenerar = (req) => new Promise((resolve, reject) => req.session.regenerate((e) => (e ? reject(e) : resolve())));
const salvar = (req) => new Promise((resolve, reject) => req.session.save((e) => (e ? reject(e) : resolve())));
const destruir = (req) => new Promise((resolve, reject) => req.session.destroy((e) => (e ? reject(e) : resolve())));

function ehRequisicaoIndevidaParaLogoutGet(req) {
  const secFetchSite = (req.get('sec-fetch-site') || '').trim().toLowerCase();
  if (secFetchSite === 'cross-site') return true;
  const proposito = `${req.get('purpose') || ''} ${req.get('sec-purpose') || ''}`.toLowerCase();
  if (proposito.includes('prefetch') || proposito.includes('preview')) return true;
  return false;
}

async function entrar(req, res, next) {
  try {
    const usuario = await service.autenticarCredenciais(req.body);
    // Nova sessão a cada login: um id de sessão anterior ao login nunca vira sessão autenticada (fixação).
    await regenerar(req);
    req.session.usuarioId = usuario.id;
    await salvar(req);
    res.json({ dados: usuario });
  } catch (erro) {
    next(erro);
  }
}

async function sair(req, res, next) {
  try {
    await service.registrarSaida(req.usuario);
    await destruir(req);
    res.clearCookie(NOME_COOKIE, OPCOES_COOKIE);
    res.status(204).end();
  } catch (erro) {
    next(erro);
  }
}

function sessaoAtual(req, res) {
  res.json({ dados: req.usuario });
}

/**
 * GET /sair.html — compatibilidade para acesso direto na mesma origem.
 * Ignora prefetch/preview do navegador e requisições cross-site (anti-CSRF de logout).
 */
function sairPorLink(req, res, next) {
  if (ehRequisicaoIndevidaParaLogoutGet(req)) {
    return res.redirect('/');
  }
  const { autenticar } = require('../middlewares/autenticacao');
  return autenticar(req, res, async (erroAutenticacao) => {
    try {
      if (!erroAutenticacao && req.usuario) {
        await service.registrarSaida(req.usuario);
        await destruir(req);
      }
      res.clearCookie(NOME_COOKIE, OPCOES_COOKIE);
      res.redirect('/');
    } catch (erro) {
      next(erro);
    }
  });
}

module.exports = { entrar, sair, sessaoAtual, sairPorLink };
