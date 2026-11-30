// Rotas de /api/auditoria (SPEC-auditoria.md): só leitura, admin e supervisor. O log é imutável pela API.
const router = require('express').Router();
const { autenticar, permitir } = require('../middlewares/autenticacao');
const controller = require('../controllers/auditoria');

router.use(autenticar, permitir('admin', 'supervisor'));
router.get('/', controller.listar);
router.get('/:id', controller.obter);

module.exports = router;
