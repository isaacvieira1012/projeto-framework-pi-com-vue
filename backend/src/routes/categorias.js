// Rotas de /api/categorias (exceção aprovada à regra /api/<module-id>, decisão PJ4).
const router = require('express').Router();
const { autenticar, permitir } = require('../middlewares/autenticacao');
const controller = require('../controllers/categorias');

router.use(autenticar);
router.get('/', permitir('admin', 'supervisor', 'operador', 'visualizador'), controller.listar);
router.post('/', permitir('admin'), controller.criar);

module.exports = router;
