// Rotas de /api/refeicoes (SPEC-refeicoes.md). Todos leem (não há dado pessoal); a correção é de supervisor e admin.
// Não há PATCH /status: refeição não tem status.
const router = require('express').Router();
const { autenticar, permitir } = require('../middlewares/autenticacao');
const controller = require('../controllers/refeicoes');

router.use(autenticar);
router.get('/', permitir('admin', 'supervisor', 'operador', 'visualizador'), controller.listar);
router.get('/:id', permitir('admin', 'supervisor', 'operador', 'visualizador'), controller.obter);
router.post('/', permitir('admin', 'supervisor', 'operador'), controller.criar);
router.put('/:id', permitir('admin', 'supervisor'), controller.corrigir);

module.exports = router;
