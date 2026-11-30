// Dashboards dos módulos: GET /api/dashboard/<module-id> (SPEC.md §7.10). Todos os perfis leem;
// para o visualizador, as colunas pessoais das tabelas somem (montarDashboard, §7.6 nota ¹).
const router = require('express').Router();
const { autenticar, permitir } = require('../middlewares/autenticacao');

const TODOS = ['admin', 'supervisor', 'operador', 'visualizador'];

router.use(autenticar, permitir(...TODOS));
router.get('/atendimentos', require('../controllers/atendimentos').dashboard);
router.get('/frequencia', require('../controllers/frequencia').dashboard);
router.get('/beneficiarios', require('../controllers/beneficiarios').dashboard);
router.get('/patrimonio', require('../controllers/patrimonio').dashboard);
router.get('/visitas', require('../controllers/visitas').dashboard);
router.get('/refeicoes', require('../controllers/refeicoes').dashboard);
router.get('/espacos', require('../controllers/espacos').dashboard);
router.get('/voluntarios', require('../controllers/voluntarios').dashboard);
router.get('/unidades', require('../controllers/unidades').dashboard);
router.get('/inicio', require('../controllers/dashboard-geral').inicio);
router.get('/institucional', require('../controllers/dashboard-geral').institucional);

module.exports = router;
