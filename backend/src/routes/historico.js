// Tela Histórico: comparativo mês a mês (GET /api/historico/...). Todos os perfis leem, como os dashboards;
// as respostas só têm números agregados, sem dado pessoal.
const router = require('express').Router();
const { autenticar, permitir } = require('../middlewares/autenticacao');
const controller = require('../controllers/historico');

router.use(autenticar, permitir('admin', 'supervisor', 'operador', 'visualizador'));
router.get('/meses', controller.meses);
router.get('/comparativo', controller.comparativo);

module.exports = router;
