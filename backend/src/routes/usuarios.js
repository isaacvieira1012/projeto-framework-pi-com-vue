// Rotas de /api/usuarios (SPEC-usuarios.md): só o admin administra usuários (SPEC.md §7.6).
const router = require('express').Router();
const { autenticar, permitir } = require('../middlewares/autenticacao');
const controller = require('../controllers/usuarios');

router.use(autenticar, permitir('admin'));
router.get('/', controller.listar);
router.get('/:id', controller.obter);
router.post('/', controller.criar);
router.put('/:id', controller.editar);
router.patch('/:id/status', controller.alterarStatus);
router.post('/:id/aprovar', controller.aprovar);

module.exports = router;
