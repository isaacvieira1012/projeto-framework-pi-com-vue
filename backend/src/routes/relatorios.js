// Relatórios CSV (RF18, RF30, RF35–RF38, RF44). Todos os perfis usam; cada tipo exige o perfil que vê a lista do
// módulo (o service confere). Cada pessoa vê e baixa só os próprios relatórios; o admin vê todos.
//   GET  /api/relatorios/tipos        → o que o perfil pode exportar, com colunas e filtros
//   POST /api/relatorios              → gera e guarda um relatório
//   GET  /api/relatorios              → os relatórios gerados
//   GET  /api/relatorios/:id          → um relatório + as primeiras linhas do arquivo
//   GET  /api/relatorios/:id/arquivo  → baixa o CSV
const router = require('express').Router();
const { autenticar, permitir } = require('../middlewares/autenticacao');
const { limitarPorIp } = require('../utils/limitador');
const controller = require('../controllers/relatorios');

const limiteExportacaoIp = limitarPorIp({
  max: 30,
  janelaMs: 15 * 60 * 1000,
  mensagem: 'Muitos relatórios gerados em sequência deste endereço. Aguarde alguns minutos',
});

router.use(autenticar, permitir('admin', 'supervisor', 'operador', 'visualizador'));
router.get('/tipos', controller.tipos);
router.get('/', controller.listar);
router.post('/', limiteExportacaoIp, controller.gerar);
router.get('/:id', controller.obter);
router.get('/:id/arquivo', controller.arquivo);

module.exports = router;
