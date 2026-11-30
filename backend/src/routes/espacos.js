// Rotas de /api/espacos (SPEC-espacos.md). Todos os perfis consultam; a gestão cadastra espaços;
// a equipe reserva, e o operador só corrige ou cancela as próprias reservas (o service confere).
const router = require('express').Router();
const { autenticar, permitir } = require('../middlewares/autenticacao');
const controller = require('../controllers/espacos');

const TODOS = ['admin', 'supervisor', 'operador', 'visualizador'];
const EQUIPE = ['admin', 'supervisor', 'operador'];
const GESTAO = ['admin', 'supervisor'];

router.use(autenticar);
router.get('/utilizacoes', permitir(...TODOS), controller.listarReservas);
router.put('/utilizacoes/:utilizacaoId', permitir(...EQUIPE), controller.corrigirUtilizacao);
router.patch('/utilizacoes/:utilizacaoId/status', permitir(...EQUIPE), controller.alterarStatusUtilizacao);

router.get('/', permitir(...TODOS), controller.listar);
router.get('/:id', permitir(...TODOS), controller.obter);
router.post('/', permitir(...GESTAO), controller.criar);
router.put('/:id', permitir(...GESTAO), controller.editar);
router.patch('/:id/status', permitir(...GESTAO), controller.alterarSituacao);
router.post('/:id/utilizacoes', permitir(...EQUIPE), controller.criarUtilizacao);

module.exports = router;
