// Rotas de /api/projetos (SPEC-projetos.md). Permissões conforme a matriz da SPEC.md §7.6.
const router = require('express').Router();
const { autenticar, permitir } = require('../middlewares/autenticacao');
const controller = require('../controllers/projetos');
const atividades = require('../controllers/atividades');

const TODOS = ['admin', 'supervisor', 'operador', 'visualizador'];
const GESTAO = ['admin', 'supervisor'];
const EQUIPE = ['admin', 'supervisor', 'operador'];

router.use(autenticar);
router.get('/', permitir(...TODOS), controller.listar);
router.get('/:id', permitir(...TODOS), controller.obter);
router.get('/:id/historico', permitir(...TODOS), controller.historico);
router.post('/', permitir(...GESTAO), controller.criar);
router.put('/:id', permitir(...GESTAO), controller.editar);
router.patch('/:id/status', permitir(...GESTAO), controller.alterarStatus);
router.get('/:id/atividades', permitir(...TODOS), atividades.listarDoProjeto);
router.post('/:id/atividades', permitir(...EQUIPE), atividades.criar);

module.exports = router;
