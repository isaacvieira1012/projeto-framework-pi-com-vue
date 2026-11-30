// Testes de regressão da auditoria técnica (Fases 1 e 2):
// cabeçalhos HTTP, anti-CSRF, logout seguro, rate limiter com teto de memória, trilha de auditoria completa,
// coerência entre unidades, proteção LGPD pós-rebaixamento, datas parciais nos dashboards e anti-CSV injection.
const express = require('express');
const request = require('supertest');
const app = require('../../src/app');
const { query, encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const {
  criarUsuario, criarUnidade, criarProjeto, criarAtividade, criarBeneficiario, criarEspaco, criarBem,
} = require('../helpers/fabricas');
const { gerarHash } = require('../../src/utils/senha');
const { completarCpf } = require('../../src/utils/cpf');
const { celula } = require('../../src/utils/csv');
const { LimitadorJanela, limitarPorIp } = require('../../src/utils/limitador');
const { LimitadorDeLogin, limitador } = require('../../src/services/auth');
const { tratarErros } = require('../../src/middlewares/erros');

const SENHA = 'Segredo123';
let hash;
let admin;
let supervisor;
let operador;
let visualizador;

beforeAll(async () => {
  hash = await gerarHash(SENHA);
});

beforeEach(async () => {
  await limparBanco();
  limitador.limpar();
  admin = await criarUsuario({ perfil: 'admin', nome: 'Admin', email: 'admin@teste.local', senha_hash: hash });
  supervisor = await criarUsuario({ perfil: 'supervisor', nome: 'Supervisor', email: 'sup@teste.local', senha_hash: hash });
  operador = await criarUsuario({ perfil: 'operador', nome: 'Operador', email: 'op@teste.local', senha_hash: hash });
  visualizador = await criarUsuario({ perfil: 'visualizador', nome: 'Visualizador', email: 'vis@teste.local', senha_hash: hash });
});

afterAll(encerrar);

async function autenticarAgente(email) {
  const agente = request.agent(app);
  const res = await agente.post('/api/auth/login').send({ email, senha: SENHA });
  expect(res.status).toBe(200);
  return agente;
}

describe('Cabeçalhos HTTP de segurança, anti-CSRF e logout seguro', () => {
  test('respostas trazem cabeçalhos de proteção, CSP e não expõem X-Powered-By', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
  });

  test('verificarOrigem bloqueia mutações cross-site e Origin divergente (403), aceitando mesma origem', async () => {
    const agente = await autenticarAgente('admin@teste.local');

    const crossSite = await agente
      .post('/api/categorias')
      .set('Sec-Fetch-Site', 'cross-site')
      .send({ nome: 'Bloqueada' });
    expect(crossSite.status).toBe(403);

    const outraOrigem = await agente
      .post('/api/categorias')
      .set('Host', 'localhost:3000')
      .set('Origin', 'https://atacante.exemplo')
      .send({ nome: 'Bloqueada' });
    expect(outraOrigem.status).toBe(403);

    const mesmaOrigem = await agente
      .post('/api/categorias')
      .set('Host', 'localhost:3000')
      .set('Origin', 'http://localhost:3000')
      .send({ nome: 'Permitida' });
    expect(mesmaOrigem.status).toBe(201);
  });

  test('GET /sair.html ignora prefetch e requisição cross-site, preservando a sessão', async () => {
    const agente = await autenticarAgente('sup@teste.local');

    await agente.get('/sair.html').set('Purpose', 'prefetch');
    expect((await agente.get('/api/auth/sessao')).status).toBe(200);

    await agente.get('/sair.html').set('Sec-Fetch-Site', 'cross-site');
    expect((await agente.get('/api/auth/sessao')).status).toBe(200);

    await agente.get('/sair.html');
    expect((await agente.get('/api/auth/sessao')).status).toBe(401);
  });

  test('senha excessivamente longa (> 200 caracteres) é recusada com 400 antes do scrypt', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@teste.local', senha: 'a'.repeat(201) });
    expect(res.status).toBe(400);
    expect(res.body.erro.campos).toHaveProperty('senha');
  });
});

describe('Limitadores de taxa com teto de memória (anti-OOM)', () => {
  test('LimitadorJanela e LimitadorDeLogin respeitam maxChaves e expurgam expirados', () => {
    let relogio = 1000;
    const janela = new LimitadorJanela({ maxTentativas: 2, janelaMs: 5000, maxChaves: 3, agora: () => relogio });
    expect(janela.consumir('a')).toBe(true);
    expect(janela.consumir('b')).toBe(true);
    expect(janela.consumir('c')).toBe(true);
    expect(janela.consumir('d')).toBe(true);
    expect(janela.registros.size).toBeLessThanOrEqual(3);

    const loginLim = new LimitadorDeLogin({ maxFalhas: 2, janelaMs: 5000, maxChaves: 3, agora: () => relogio });
    loginLim.registrarFalha('u1@x');
    loginLim.registrarFalha('u2@x');
    loginLim.registrarFalha('u3@x');
    loginLim.registrarFalha('u4@x');
    expect(loginLim.registros.size).toBeLessThanOrEqual(3);

    relogio += 10000;
    expect(loginLim.bloqueado('u4@x')).toBe(false);
  });

  test('limitarPorIp responde 429 quando excede o limite na janela', async () => {
    const appTeste = express();
    appTeste.post('/acao', limitarPorIp({ max: 2, janelaMs: 60000, ativoEmTeste: true }), (req, res) => res.json({ ok: true }));
    appTeste.use(tratarErros);

    expect((await request(appTeste).post('/acao')).status).toBe(200);
    expect((await request(appTeste).post('/acao')).status).toBe(200);
    const bloqueado = await request(appTeste).post('/acao');
    expect(bloqueado.status).toBe(429);
    expect(bloqueado.body.erro.codigo).toBe('MUITAS_TENTATIVAS');
  });
});

describe('Trilha de auditoria completa, bloqueio em projeto encerrado e coerência entre unidades', () => {
  test('grava auditoria em categoria, projeto, atividade, chamada de frequência e movimentação de patrimônio', async () => {
    const agAdmin = await autenticarAgente('admin@teste.local');
    const unidade = await criarUnidade({ nome: 'Centro' });
    const espaco1 = await criarEspaco({ unidade_id: unidade.id, nome: 'Sala 1' });
    const espaco2 = await criarEspaco({ unidade_id: unidade.id, nome: 'Sala 2' });

    const cat = await agAdmin.post('/api/categorias').send({ nome: 'Música' });
    expect(cat.status).toBe(201);

    const prj = await agAdmin.post('/api/projetos').send({
      codigo: 'PRJ-AUD',
      nome: 'Oficina Musical',
      unidade_id: unidade.id,
      responsavel_id: supervisor.id,
      data_inicio: '2026-01-01',
      data_fim: '2026-12-31',
      status: 'em_andamento',
      categoria_ids: [cat.body.dados.id],
    });
    expect(prj.status).toBe(201);

    const atv = await agAdmin.post(`/api/projetos/${prj.body.dados.id}/atividades`).send({
      nome: 'Ensaio 1',
      data: '2026-03-10',
      turno: 'tarde',
    });
    expect(atv.status).toBe(201);

    const ben = await criarBeneficiario({ nome: 'Lucas' });
    await query(
      'INSERT INTO beneficiario_projeto (beneficiario_id, projeto_id, data_entrada) VALUES ($1, $2, $3)',
      [ben.id, prj.body.dados.id, '2026-01-01'],
    );
    const freq = await agAdmin.post('/api/frequencia').send({
      atividade_id: atv.body.dados.id,
      registros: [{ beneficiario_id: ben.id, status: 'presente' }],
    });
    expect(freq.status).toBe(201);

    const bem = await criarBem({ unidade_id: unidade.id, espaco_id: espaco1.id, data_aquisicao: '2026-01-05' });
    const mov = await agAdmin.post(`/api/patrimonio/${bem.id}/movimentacoes`).send({
      tipo: 'transferencia',
      data: '2026-03-10',
      espaco_destino_id: espaco2.id,
    });
    expect(mov.status).toBe(201);

    const { rows } = await query(
      "SELECT entidade, acao FROM log_auditoria WHERE entidade IN ('categoria', 'projeto', 'atividade', 'frequencia', 'patrimonio') ORDER BY id",
    );
    expect(rows).toEqual([
      { entidade: 'categoria', acao: 'criar' },
      { entidade: 'projeto', acao: 'criar' },
      { entidade: 'atividade', acao: 'criar' },
      { entidade: 'frequencia', acao: 'criar' },
      { entidade: 'patrimonio', acao: 'movimentar' },
    ]);
  });

  test('projeto concluído ou cancelado bloqueia edição e troca de status de suas atividades (409)', async () => {
    const agOperador = await autenticarAgente('op@teste.local');
    const prj = await criarProjeto({ status: 'em_andamento', data_inicio: '2026-01-01', data_fim: '2026-12-31' });
    const atv = await criarAtividade({ projeto_id: prj.id, data: '2026-03-10' });
    await query("UPDATE projeto SET status = 'concluido' WHERE id = $1", [prj.id]);

    expect((await agOperador.put(`/api/atividades/${atv.id}`).send({ nome: 'Outro', data: '2026-03-10' })).status).toBe(409);
    expect((await agOperador.patch(`/api/atividades/${atv.id}/status`).send({ concluida: true })).status).toBe(409);
  });

  test('impede vincular projeto de uma unidade em atendimento ou utilização de espaço de outra unidade (400)', async () => {
    const agOperador = await autenticarAgente('op@teste.local');
    const centro = await criarUnidade({ nome: 'Unidade A' });
    const norte = await criarUnidade({ nome: 'Unidade B' });
    const projetoCentro = await criarProjeto({ unidade_id: centro.id, status: 'em_andamento' });
    const ben = await criarBeneficiario({ nome: 'Marina' });
    await query(
      'INSERT INTO beneficiario_projeto (beneficiario_id, projeto_id, data_entrada) VALUES ($1, $2, $3)',
      [ben.id, projetoCentro.id, '2026-01-01'],
    );

    const atend = await agOperador.post('/api/atendimentos').send({
      beneficiario_id: ben.id,
      projeto_id: projetoCentro.id,
      unidade_id: norte.id,
      data: '2026-03-10',
      tipo: 'social',
      situacao: 'concluido',
    });
    expect(atend.status).toBe(400);
    expect(atend.body.erro.campos.projeto_id).toMatch(/outra unidade/);

    const salaNorte = await criarEspaco({ unidade_id: norte.id, nome: 'Sala B' });
    const reserva = await agOperador.post(`/api/espacos/${salaNorte.id}/utilizacoes`).send({
      data: '2026-03-10',
      hora_inicio: '09:00',
      hora_fim: '10:00',
      projeto_id: projetoCentro.id,
    });
    expect(reserva.status).toBe(400);
    expect(reserva.body.erro.campos.projeto_id).toMatch(/outra unidade/);
  });
});

describe('Proteção LGPD pós-rebaixamento, datas parciais nos dashboards e anti-CSV injection', () => {
  test('ex-admin rebaixado não baixa mais CPFs completos em relatórios antigos; rebaixado a visualizador recebe 404', async () => {
    const cpfReal = completarCpf('987654321');
    await criarBeneficiario({ nome: 'Clara', cpf: cpfReal });

    // Segundo admin que será rebaixado após gerar relatório com CPF aberto.
    const exAdmin = await criarUsuario({ perfil: 'admin', nome: 'Ex Admin', email: 'ex@teste.local', senha_hash: hash });
    const agEx = await autenticarAgente('ex@teste.local');
    const gerado = await agEx.post('/api/relatorios').send({ tipo: 'beneficiario' });
    expect(gerado.status).toBe(201);
    const relatorioId = gerado.body.dados.id;

    // Rebaixado para supervisor: ainda vê o relatório, mas o CPF sai mascarado no detalhe e no download!
    await query("UPDATE usuario SET perfil_id = (SELECT id FROM perfil WHERE nome = 'supervisor') WHERE id = $1", [exAdmin.id]);
    const detalheSup = await agEx.get(`/api/relatorios/${relatorioId}`);
    expect(detalheSup.status).toBe(200);
    expect(JSON.stringify(detalheSup.body)).not.toContain(cpfReal);
    expect(detalheSup.body.dados.previa.linhas[0].cpf).toMatch(/^\*\*\*\./);

    const arquivoSup = await agEx.get(`/api/relatorios/${relatorioId}/arquivo`);
    expect(arquivoSup.status).toBe(200);
    expect(arquivoSup.text).not.toContain(cpfReal);
    expect(arquivoSup.text).toContain('***.');

    // Rebaixado para visualizador: não pode acessar relatório de dados pessoais (404 e oculto na listagem).
    await query("UPDATE usuario SET perfil_id = (SELECT id FROM perfil WHERE nome = 'visualizador') WHERE id = $1", [exAdmin.id]);
    expect((await agEx.get(`/api/relatorios/${relatorioId}`)).status).toBe(404);
    expect((await agEx.get(`/api/relatorios/${relatorioId}/arquivo`)).status).toBe(404);
    expect((await agEx.get('/api/relatorios')).body.dados).toEqual([]);
  });

  test('dashboards aceitam data parcial sem erro 500, bloqueiam janela > 5 anos em espaços e toleram texto livre em log_auditoria', async () => {
    const agVis = await autenticarAgente('vis@teste.local');

    // Antes quebrava com RangeError: Invalid time value (HTTP 500).
    const inicioParcial = await agVis.get('/api/dashboard/inicio?data_inicio=2026-01-01');
    expect(inicioParcial.status).toBe(200);
    expect(inicioParcial.body.periodo).toEqual({ data_inicio: '2026-01-01', data_fim: null, unidade_id: null });

    // Janela abusiva em generate_series de espaços → 400.
    const espacosLongo = await agVis.get('/api/dashboard/espacos?data_inicio=2000-01-01&data_fim=2026-12-31');
    expect(espacosLongo.status).toBe(400);
    expect(espacosLongo.body.erro.campos).toHaveProperty('data_fim');

    // Linha legada não-JSON em log_auditoria de voluntário não derruba o dashboard.
    const volRes = await query("INSERT INTO voluntario (nome, situacao, data_cadastro) VALUES ('Voluntária', 'ativo', '2026-01-10') RETURNING id");
    await query(
      "INSERT INTO log_auditoria (usuario_id, acao, entidade, entidade_id, detalhes) VALUES ($1, 'alterar_status', 'voluntario', $2, 'status trocado manualmente')",
      [admin.id, volRes.rows[0].id],
    );
    const painelVol = await agVis.get('/api/dashboard/voluntarios?data_inicio=2026-03-01&data_fim=2026-03-31');
    expect(painelVol.status).toBe(200);
  });

  test('celula neutraliza vetores adicionais de CSV formula injection (multilinha, pipe e aritmética)', () => {
    expect(celula('linha normal\n=CMD()')).toBe(`"'linha normal\n=CMD()"`);
    expect(celula('|calc.exe')).toBe("'|calc.exe");
    expect(celula('+10-5')).toBe("'+10-5");
    expect(celula('+55 (88) 99999-0000')).toBe('+55 (88) 99999-0000');
    expect(celula('-3,5')).toBe('-3,5');
  });
});
