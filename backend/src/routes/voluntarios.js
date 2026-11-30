// Rotas de /api/voluntarios (SPEC-voluntarios.md). Dados pessoais: o visualizador não acessa (regra 5).
const router = require('express').Router();
const { autenticar, permitir } = require('../middlewares/autenticacao');
const controller = require('../controllers/voluntarios');

const EQUIPE = ['admin', 'supervisor', 'operador'];
const GESTAO = ['admin', 'supervisor'];

router.use(autenticar);
router.get('/', permitir(...EQUIPE), controller.listar);
router.get('/:id', permitir(...EQUIPE), controller.obter);
router.post('/', permitir(...EQUIPE), controller.criar);
router.put('/:id', permitir(...GESTAO), controller.editar);
router.patch('/:id/status', permitir(...GESTAO), controller.alterarSituacao);
router.get('/:id/participacoes', permitir(...EQUIPE), controller.listarParticipacoes);
router.post('/:id/participacoes', permitir(...EQUIPE), controller.registrarParticipacao);
router.put('/:id/participacoes/:participacaoId', permitir(...GESTAO), controller.corrigirParticipacao);

module.exports = router;
