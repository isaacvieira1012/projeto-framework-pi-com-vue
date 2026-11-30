// Rotas de /api/unidades (SPEC-unidades.md): todos leem, só o admin escreve (SPEC.md §7.6).
const router = require('express').Router();
const { autenticar, permitir } = require('../middlewares/autenticacao');
const controller = require('../controllers/unidades');

router.use(autenticar);
router.get('/', permitir('admin', 'supervisor', 'operador', 'visualizador'), controller.listar);
router.get('/:id', permitir('admin', 'supervisor', 'operador', 'visualizador'), controller.obter);
router.post('/', permitir('admin'), controller.criar);
router.put('/:id', permitir('admin'), controller.editar);
router.patch('/:id/status', permitir('admin'), controller.alterarStatus);

module.exports = router;
