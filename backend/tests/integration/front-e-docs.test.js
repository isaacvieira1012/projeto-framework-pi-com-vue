// Front em Vue (build em frontend/dist) servido pela API, link "Sair" e documentação Swagger
// (com conferência de cobertura das rotas).
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const app = require('../../src/app');
const { frontendDir } = require('../../src/config/env');
const { encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { criarUsuario } = require('../helpers/fabricas');
const { gerarHash } = require('../../src/utils/senha');
const { limitador } = require('../../src/services/auth');

afterAll(encerrar);

// Os testes do front precisam do build (cd backend && npm run build:front). Sem ele, a API avisa com 503.
const temBuild = fs.existsSync(path.join(frontendDir, 'index.html'));
const comBuild = temBuild ? describe : describe.skip;

comBuild('front em Vue servido pela API', () => {
  test('/ abre o index.html do Vue', async () => {
    const res = await request(app).get('/');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/html/);
    expect(res.text).toMatch(/Gestão e Indicadores/);
    expect(res.text).toMatch(/<div id="app">/);
  });

  test.each([
    '/login', '/inicio', '/beneficiarios', '/relatorios',
    // endereços antigos do front estático continuam abrindo (o Vue Router redireciona para a tela certa)
    '/login.html', '/pages/login.html', '/beneficiarios.html', '/pages/cadastro.html', '/recuperar-senha.html',
  ])('%s devolve o app (fallback do history mode)', async (caminho) => {
    const res = await request(app).get(caminho);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/html/);
    expect(res.text).toMatch(/<div id="app">/);
  });

  test('assets do build e imagens abrem; arquivo inexistente é 404 (não vira index.html)', async () => {
    const html = (await request(app).get('/')).text;
    const script = html.match(/src="(\/assets\/[^"]+\.js)"/)[1];
    expect((await request(app).get(script)).status).toBe(200);
    expect((await request(app).get('/images/icons/logo.png')).status).toBe(200);
    expect((await request(app).get('/assets/nao-existe.js')).status).toBe(404);
  });

  test('rotas /api desconhecidas continuam respondendo JSON 404', async () => {
    const res = await request(app).get('/api/nao-existe');
    expect(res.status).toBe(404);
    expect(res.body.erro.codigo).toBe('NAO_ENCONTRADO');
  });

  test('a CSP estrita continua valendo nas páginas do front', async () => {
    const res = await request(app).get('/inicio');
    expect(res.headers['content-security-policy']).toMatch(/script-src 'self'/);
  });
});

describe('GET /sair.html (link "Sair" do menu)', () => {
  beforeEach(async () => {
    await limparBanco();
    limitador.limpar();
  });

  test('sem sessão: só redireciona para a página inicial', async () => {
    const res = await request(app).get('/pages/sair.html');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/');
  });

  test('com sessão: encerra a sessão e redireciona', async () => {
    await criarUsuario({ perfil: 'operador', email: 'op@teste.local', senha_hash: await gerarHash('Segredo123') });
    const agente = request.agent(app);
    expect((await agente.post('/api/auth/login').send({ email: 'op@teste.local', senha: 'Segredo123' })).status).toBe(200);
    expect((await agente.get('/api/auth/sessao')).status).toBe(200);
    const res = await agente.get('/sair.html');
    expect(res.status).toBe(302);
    expect((await agente.get('/api/auth/sessao')).status).toBe(401);
  });
});

describe('Swagger', () => {
  test('a tela /api/docs/ e o JSON abrem sem login', async () => {
    const tela = await request(app).get('/api/docs/');
    expect(tela.status).toBe(200);
    expect(tela.text).toMatch(/swagger/i);
    const json = await request(app).get('/api/docs/openapi.json');
    expect(json.status).toBe(200);
    expect(json.body.openapi).toMatch(/^3\./);
  });

  /** Lista "MÉTODO /caminho" de todas as rotas registradas no Express, com {param} no lugar de :param. */
  function rotasDoExpress() {
    const rotas = new Set();
    const prefixoDe = (camada) => {
      const fonte = camada.regexp && camada.regexp.source;
      if (!fonte || camada.regexp.fast_slash) return '';
      return fonte.replace('^', '').replace(/\\\/\?\(\?=\\\/\|\$\)$/i, '').replace(/\\\//g, '/');
    };
    const visitar = (pilha, prefixo) => {
      for (const camada of pilha) {
        if (camada.route) {
          const caminhos = Array.isArray(camada.route.path) ? camada.route.path : [camada.route.path];
          for (const caminho of caminhos) {
            for (const metodo of Object.keys(camada.route.methods)) {
              const completo = `${prefixo}${caminho === '/' ? '' : caminho}` || '/';
              rotas.add(`${metodo.toUpperCase()} ${completo.replace(/:(\w+)/g, '{$1}')}`);
            }
          }
        } else if (camada.name === 'router' && camada.handle.stack) {
          visitar(camada.handle.stack, prefixo + prefixoDe(camada));
        }
      }
    };
    visitar(app._router.stack, '');
    return [...rotas].filter((r) => r.includes(' /api/') && !r.includes('/api/docs'));
  }

  test('toda rota /api do Express está documentada no openapi.yaml', async () => {
    const { body: spec } = await request(app).get('/api/docs/openapi.json');
    const documentadas = new Set();
    for (const [caminho, item] of Object.entries(spec.paths)) {
      for (const metodo of Object.keys(item)) {
        if (metodo !== 'parameters') documentadas.add(`${metodo.toUpperCase()} ${caminho}`);
      }
    }
    // /api/dashboard/{modulo} documenta as rotas fixas de cada dashboard.
    const faltando = rotasDoExpress()
      .filter((r) => !documentadas.has(r))
      .filter((r) => !/^GET \/api\/dashboard\/\w+$/.test(r));
    expect(faltando).toEqual([]);
    expect(rotasDoExpress().length).toBeGreaterThan(80);

    // E o contrário: nada documentado que não exista mais.
    const existentes = new Set(rotasDoExpress());
    const sobrando = [...documentadas]
      .filter((r) => r !== 'GET /api/dashboard/{modulo}' && !r.startsWith('GET /api/docs'))
      .filter((r) => !existentes.has(r));
    expect(sobrando).toEqual([]);
  });
});
