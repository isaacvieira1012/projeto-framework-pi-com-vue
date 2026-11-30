// Rotas de /api/visitas (SPEC-visitas.md). `visitado` é dado pessoal: o visualizador não acessa a lista nem o detalhe.
const router = require('express').Router();
const { autenticar, permitir } = require('../middlewares/autenticacao');
const controller = require('../controllers/visitas');

const EQUIPE = ['admin', 'supervisor', 'operador'];
const GESTAO = ['admin', 'supervisor'];

router.use(autenticar);
router.get('/', permitir(...EQUIPE), controller.listar);
router.get('/:id', permitir(...EQUIPE), controller.obter);
router.post('/', permitir(...EQUIPE), controller.criar);
router.put('/:id', permitir(...GESTAO), controller.corrigir);
// O operador também entra aqui, mas o service só deixa mexer nas visitas de que ele é responsável.
router.patch('/:id/status', permitir(...EQUIPE), controller.alterarStatus);

module.exports = router;
