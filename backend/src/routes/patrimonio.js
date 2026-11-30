// Rotas de /api/patrimonio (SPEC-patrimonio.md). Todos leem; admin e supervisor cadastram, editam e movimentam.
// Não há PATCH /status: a situação só muda por movimentação ("inativar" = baixa).
const router = require('express').Router();
const { autenticar, permitir } = require('../middlewares/autenticacao');
const controller = require('../controllers/patrimonio');

const TODOS = ['admin', 'supervisor', 'operador', 'visualizador'];
const GESTAO = ['admin', 'supervisor'];

router.use(autenticar);
router.get('/', permitir(...TODOS), controller.listar);
router.get('/:id', permitir(...TODOS), controller.obter);
router.post('/', permitir(...GESTAO), controller.criar);
router.put('/:id', permitir(...GESTAO), controller.editar);
router.get('/:id/movimentacoes', permitir(...TODOS), controller.listarMovimentacoes);
router.post('/:id/movimentacoes', permitir(...GESTAO), controller.movimentar);

module.exports = router;
