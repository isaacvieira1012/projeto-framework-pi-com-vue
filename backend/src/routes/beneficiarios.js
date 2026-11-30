// Rotas de /api/beneficiarios (SPEC-beneficiarios.md). O visualizador não acessa dados pessoais (SPEC.md §7.6).
const router = require('express').Router();
const { autenticar, permitir } = require('../middlewares/autenticacao');
const controller = require('../controllers/beneficiarios');

const EQUIPE = ['admin', 'supervisor', 'operador'];
const GESTAO = ['admin', 'supervisor'];

router.use(autenticar);
router.get('/', permitir(...EQUIPE), controller.listar);
// Resumo no formato da tela estática (precisa vir antes de /:id).
router.get('/dashboard', permitir(...EQUIPE), controller.resumoTela);
router.get('/:id', permitir(...EQUIPE), controller.obter);
router.get('/:id/historico', permitir(...EQUIPE), controller.historico);
router.post('/', permitir(...EQUIPE), controller.criar);
router.put('/:id', permitir(...GESTAO), controller.editar);
router.patch('/:id/status', permitir(...GESTAO), controller.alterarStatus);
router.post('/:id/projetos', permitir(...GESTAO), controller.vincular);
router.patch('/:id/projetos/:projetoId', permitir(...GESTAO), controller.encerrarVinculo);

module.exports = router;
