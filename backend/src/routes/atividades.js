// Rotas de /api/atividades (exceção aprovada à regra /api/<module-id>, decisão PJ4).
// As rotas aninhadas /api/projetos/:id/atividades ficam em routes/projetos.js.
const router = require('express').Router();
const { autenticar, permitir } = require('../middlewares/autenticacao');
const controller = require('../controllers/atividades');

const TODOS = ['admin', 'supervisor', 'operador', 'visualizador'];
const EQUIPE = ['admin', 'supervisor', 'operador'];

router.use(autenticar);
router.get('/:id', permitir(...TODOS), controller.obter);
router.put('/:id', permitir(...EQUIPE), controller.editar);
router.patch('/:id/status', permitir(...EQUIPE), controller.alterarStatus);

module.exports = router;
