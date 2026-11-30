// Autenticação e permissão (SPEC.md §7.6, SPEC-auth.md). Contrato usado por todos os módulos:
//   autenticar           → req.usuario = { id, nome, email, perfil } ou 401
//   permitir(...perfis)  → 403 se req.usuario.perfil não estiver na lista
// O usuário é relido do banco a cada requisição: inativado ou com perfil trocado, perde o acesso na hora.
const { ErroNaoAutenticado, ErroSemPermissao } = require('../utils/erros');
const authService = require('../services/auth');

const PERFIS = Object.freeze(['admin', 'supervisor', 'operador', 'visualizador']);

function destruirSessao(req) {
  return new Promise((resolve) => {
    if (!req.session) return resolve();
    return req.session.destroy(() => resolve());
  });
}

async function autenticar(req, res, next) {
  try {
    const usuarioId = req.session && req.session.usuarioId;
    if (!usuarioId) {
      return next(new ErroNaoAutenticado());
    }
    const usuario = await authService.usuarioDaSessao(usuarioId);
    if (!usuario) {
      await destruirSessao(req);
      return next(new ErroNaoAutenticado('Sessão encerrada. Entre novamente'));
    }
    req.usuario = usuario;
    return next();
  } catch (erro) {
    return next(erro);
  }
}

function permitir(...perfis) {
  const desconhecidos = perfis.filter((perfil) => !PERFIS.includes(perfil));
  if (perfis.length === 0 || desconhecidos.length > 0) {
    // Erro de programação: falha ao montar a rota, e não na requisição.
    throw new Error(`permitir() recebeu perfis inválidos: ${desconhecidos.join(', ') || '(nenhum)'}`);
  }

  return function verificarPerfil(req, res, next) {
    if (!req.usuario) {
      return next(new ErroNaoAutenticado());
    }
    if (!perfis.includes(req.usuario.perfil)) {
      return next(new ErroSemPermissao());
    }
    return next();
  };
}

module.exports = { autenticar, permitir, PERFIS };
