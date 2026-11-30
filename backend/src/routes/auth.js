// Rotas de /api/auth (SPEC-auth.md, SPEC-usuarios.md). Login, cadastro e recuperação são públicos; o resto exige sessão.
const router = require('express').Router();
const { autenticar } = require('../middlewares/autenticacao');
const { limitarPorIp } = require('../utils/limitador');
const controller = require('../controllers/auth');
const usuarios = require('../controllers/usuarios');

const JANELA_15_MIN = 15 * 60 * 1000;
const limiteLoginIp = limitarPorIp({ max: 20, janelaMs: JANELA_15_MIN, mensagem: 'Muitas tentativas de login deste endereço. Aguarde alguns minutos' });
const limiteCadastroIp = limitarPorIp({ max: 10, janelaMs: JANELA_15_MIN, mensagem: 'Muitas solicitações de cadastro deste endereço. Aguarde alguns minutos' });
const limiteRecuperacaoIp = limitarPorIp({ max: 10, janelaMs: JANELA_15_MIN, mensagem: 'Muitas solicitações de recuperação deste endereço. Aguarde alguns minutos' });
const limiteRedefinicaoIp = limitarPorIp({ max: 15, janelaMs: JANELA_15_MIN, mensagem: 'Muitas tentativas de redefinição deste endereço. Aguarde alguns minutos' });

router.post('/login', limiteLoginIp, controller.entrar);
router.post('/cadastro', limiteCadastroIp, usuarios.cadastroPublico);
router.post('/recuperar-senha', limiteRecuperacaoIp, usuarios.pedirRecuperacao);
router.post('/redefinir-senha', limiteRedefinicaoIp, usuarios.redefinirSenha);

router.post('/logout', autenticar, controller.sair);
router.get('/sessao', autenticar, controller.sessaoAtual);
router.put('/sessao/usuario', autenticar, usuarios.editarMinhaConta);
router.put('/sessao/senha', autenticar, usuarios.trocarMinhaSenha);

module.exports = router;
