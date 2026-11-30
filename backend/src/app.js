const path = require('path');
const fs = require('fs');
const express = require('express');
const swaggerUi = require('swagger-ui-express');
const YAML = require('yaml');
const { frontendDir, nodeEnv } = require('./config/env');
const { sessao } = require('./config/sessao');
const { cabecalhosSeguranca, verificarOrigem } = require('./middlewares/seguranca');
const { autenticar, permitir } = require('./middlewares/autenticacao');
const { tratarErros, rotaNaoEncontrada } = require('./middlewares/erros');

// Monta o app sem chamar listen(), para os testes (Supertest) usarem direto.
// As rotas de cada módulo são registradas aqui como /api/<modulo>, antes do 404 e do tratador de erros.
const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(cabecalhosSeguranca);

// O front em Vue (frontend/, compilado com "npm run build" para frontend/dist) é servido pela própria API:
// mesma origem, sem CORS, e o cookie de sessão funciona com sameSite=lax (SPEC-auth regra 11, Q9).
// Fica antes da sessão para arquivos estáticos não consultarem o banco.
//
// Link "Sair" (href="/sair.html"): encerra a sessão, se houver (exceto prefetch/cross-site), e volta para "/".
app.get(['/sair.html', '/pages/sair.html'], sessao, require('./controllers/auth').sairPorLink);
app.use(express.static(frontendDir, { index: false }));

// Fallback do Vue Router (history mode): /inicio, /login, /beneficiarios e os endereços antigos
// (/login.html, /pages/login.html) devolvem o index.html, e o router desenha a tela certa.
// Só para GET de páginas: /api e arquivos que não existem (ex.: /assets/x.js) continuam 404.
const indexHtml = path.join(frontendDir, 'index.html');
app.get(/^\/(?!api(?:\/|$))(?:[^.]*|[^?]*\.html)$/, (req, res, next) => {
  if (!fs.existsSync(indexHtml)) {
    return res.status(503).type('text').send(
      'Gestão e Indicadores: o front-end ainda não foi compilado. Rode "npm run build:front" na pasta backend '
      + '(ou "npm install && npm run build" na pasta frontend).',
    );
  }
  res.setHeader('Cache-Control', 'no-cache');
  return res.sendFile(indexHtml, (erro) => erro && next(erro));
});

// Documentação da API (OpenAPI 3 / Swagger). Em produção, exige sessão autenticada.
const openapi = YAML.parse(fs.readFileSync(path.join(__dirname, '..', 'docs', 'openapi.yaml'), 'utf8'));
const guardaDocs = nodeEnv === 'production' ? [sessao, autenticar] : [];
app.get('/api/docs/openapi.json', ...guardaDocs, (req, res) => res.json(openapi));
app.use('/api/docs', ...guardaDocs, swaggerUi.serve, swaggerUi.setup(openapi, {
  customSiteTitle: 'Gestão e Indicadores — API',
  swaggerOptions: { withCredentials: true, persistAuthorization: true },
}));

app.use(express.json({ limit: '256kb' }));
app.use(verificarOrigem);
app.use(sessao);

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

// Rotas dos módulos.
app.use('/api/auth', require('./routes/auth'));
app.use('/api/usuarios', require('./routes/usuarios'));
app.get(
  '/api/perfis',
  autenticar,
  permitir('admin', 'supervisor', 'operador', 'visualizador'),
  require('./controllers/usuarios').listarPerfis,
);
app.use('/api/projetos', require('./routes/projetos'));
app.use('/api/atividades', require('./routes/atividades'));
app.use('/api/categorias', require('./routes/categorias'));
app.use('/api/unidades', require('./routes/unidades'));
app.use('/api/beneficiarios', require('./routes/beneficiarios'));
app.use('/api/atendimentos', require('./routes/atendimentos'));
app.use('/api/frequencia', require('./routes/frequencia'));
app.use('/api/patrimonio', require('./routes/patrimonio'));
app.use('/api/visitas', require('./routes/visitas'));
app.use('/api/refeicoes', require('./routes/refeicoes'));
app.use('/api/espacos', require('./routes/espacos'));
app.use('/api/voluntarios', require('./routes/voluntarios'));
app.use('/api/dashboard', require('./routes/dashboard'));
app.use('/api/historico', require('./routes/historico'));
app.use('/api/relatorios', require('./routes/relatorios'));
app.use('/api/auditoria', require('./routes/auditoria'));
app.use('/api/importacao', require('./routes/importacao').importacao);
app.use('/api/importar-csv', require('./routes/importacao').formulario);

app.use('/api', rotaNaoEncontrada);
app.use(tratarErros);

module.exports = app;
