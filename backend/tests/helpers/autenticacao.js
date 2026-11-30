// Mock de autenticação para os testes de integração. Só existe em tests/, nunca em src/.
//
// Uso no arquivo de teste (o jest.mock precisa vir antes de importar o app):
//
//   jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));
//   const { comoPerfil } = require('../helpers/autenticacao');
//   const res = await comoPerfil(request(app).get('/api/projetos'), 'operador');
//
// Sem os headers de teste, a requisição responde 401, como faria sem sessão.
// O `permitir` é o de verdade, então os testes de 403 testam a regra real.
const real = jest.requireActual('../../src/middlewares/autenticacao');
const { ErroNaoAutenticado } = require('../../src/utils/erros');

const HEADER_PERFIL = 'x-teste-perfil';
const HEADER_USUARIO = 'x-teste-usuario-id';

function autenticar(req, res, next) {
  const perfil = req.get(HEADER_PERFIL);
  if (!perfil) {
    return next(new ErroNaoAutenticado());
  }
  if (!real.PERFIS.includes(perfil)) {
    return next(new Error(`Perfil de teste inválido: ${perfil}`));
  }
  const id = Number(req.get(HEADER_USUARIO) || 1);
  req.usuario = { id, nome: `Usuário de teste ${id}`, perfil };
  return next();
}

/** Marca uma requisição do Supertest como feita por um usuário com o perfil indicado. */
function comoPerfil(requisicao, perfil, usuarioId = 1) {
  return requisicao.set(HEADER_PERFIL, perfil).set(HEADER_USUARIO, String(usuarioId));
}

module.exports = { ...real, autenticar, comoPerfil };
