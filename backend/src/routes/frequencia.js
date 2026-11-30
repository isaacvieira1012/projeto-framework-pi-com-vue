// Rotas de /api/frequencia (SPEC-frequencia.md). Visualizador não acessa (dados pessoais, SPEC.md §7.6).
// Não há PATCH /status nem inativação: a marcação muda por correção (PUT), que deixa rastro.
const router = require('express').Router();
const { autenticar, permitir } = require('../middlewares/autenticacao');
const controller = require('../controllers/frequencia');

const EQUIPE = ['admin', 'supervisor', 'operador'];
const GESTAO = ['admin', 'supervisor'];

router.use(autenticar);
router.get('/', permitir(...EQUIPE), controller.listar);
router.get('/:id', permitir(...EQUIPE), controller.obter);
router.post('/', permitir(...EQUIPE), controller.registrarChamada);
router.put('/:id', permitir(...GESTAO), controller.corrigir);

module.exports = router;
