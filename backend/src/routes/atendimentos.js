// Rotas de /api/atendimentos (SPEC-atendimentos.md). Visualizador não acessa (dados pessoais, SPEC.md §7.6).
const router = require('express').Router();
const { autenticar, permitir } = require('../middlewares/autenticacao');
const controller = require('../controllers/atendimentos');

const EQUIPE = ['admin', 'supervisor', 'operador'];
const GESTAO = ['admin', 'supervisor'];

router.use(autenticar);
router.get('/', permitir(...EQUIPE), controller.listar);
router.get('/:id', permitir(...EQUIPE), controller.obter);
router.post('/', permitir(...EQUIPE), controller.criar);
router.put('/:id', permitir(...GESTAO), controller.corrigir);
router.patch('/:id/status', permitir(...GESTAO), controller.alterarSituacao);

module.exports = router;
