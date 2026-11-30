jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));

const request = require('supertest');
const app = require('../../src/app');
const { query, encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { comoPerfil } = require('../helpers/autenticacao');
const { criarUsuario, criarUnidade, criarEspaco, criarBem } = require('../helpers/fabricas');
const { dataDeHoje } = require('../../src/utils/validacao');
const { SITUACAO_EXIGIDA } = require('../../src/services/patrimonio');

const u = {};
let centro;
let norte;
let sala1;
let sala2;
let salaNorte;

beforeEach(async () => {
  await limparBanco();
  for (const perfil of ['admin', 'supervisor', 'operador', 'visualizador']) {
    u[perfil] = await criarUsuario({ perfil, nome: `Pessoa ${perfil}` });
  }
  centro = await criarUnidade({ nome: 'Unidade Centro' });
  norte = await criarUnidade({ nome: 'Unidade Norte' });
  sala1 = await criarEspaco({ unidade_id: centro.id, nome: 'Sala 1' });
  sala2 = await criarEspaco({ unidade_id: centro.id, nome: 'Sala 2' });
  salaNorte = await criarEspaco({ unidade_id: norte.id, nome: 'Sala Norte' });
});
afterAll(encerrar);

const como = (perfil, req) => comoPerfil(req, perfil, u[perfil].id);
const cadastrar = (dados, perfil = 'supervisor') => como(perfil, request(app).post('/api/patrimonio')).send(dados);
const movimentar = (id, dados, perfil = 'supervisor') => como(perfil, request(app).post(`/api/patrimonio/${id}/movimentacoes`)).send(dados);
const bemValido = (extra = {}) => ({
  codigo: 'pat-000123', nome: 'Notebook', categoria: 'informatica', estado_conservacao: 'bom',
  unidade_id: centro.id, espaco_id: sala1.id, data_aquisicao: '2025-06-10', ...extra,
});

describe('POST /api/patrimonio', () => {
  test('cadastra em uso, com código em maiúsculas e auditoria', async () => {
    const res = await cadastrar(bemValido());
    expect(res.status).toBe(201);
    expect(res.body.dados).toMatchObject({
      codigo: 'PAT-000123', nome: 'Notebook', situacao: 'em_uso', unidade_nome: 'Unidade Centro', espaco_nome: 'Sala 1',
    });
    const { rows } = await query("SELECT acao FROM log_auditoria WHERE entidade = 'patrimonio'");
    expect(rows.map((r) => r.acao)).toEqual(['criar']);
  });

  test('código repetido → 409', async () => {
    await criarBem({ codigo: 'PAT-000123', unidade_id: centro.id });
    expect((await cadastrar(bemValido())).status).toBe(409);
  });

  test('regra 3: espaço de outra unidade → 400; unidade inativa → 400', async () => {
    expect((await cadastrar(bemValido({ espaco_id: salaNorte.id }))).body.erro.campos)
      .toEqual({ espaco_id: 'o espaço não pertence a esta unidade' });
    await query("UPDATE unidade SET status = 'inativa' WHERE id = $1", [norte.id]);
    expect((await cadastrar(bemValido({ unidade_id: norte.id, espaco_id: null }))).body.erro.campos)
      .toEqual({ unidade_id: 'unidade inativa' });
  });

  test('regras 1 e 2: obrigatórios, estado da lista, aquisição não futura', async () => {
    const res = await cadastrar({ estado_conservacao: 'excelente', data_aquisicao: '2999-01-01' });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.erro.campos).sort()).toEqual(['codigo', 'data_aquisicao', 'estado_conservacao', 'nome', 'unidade_id']);
  });

  test('operador e visualizador → 403', async () => {
    expect((await cadastrar(bemValido(), 'operador')).status).toBe(403);
    expect((await cadastrar(bemValido(), 'visualizador')).status).toBe(403);
  });
});

describe('GET /api/patrimonio (RF45, RF47)', () => {
  beforeEach(async () => {
    await criarBem({ codigo: 'A-1', nome: 'Notebook Dell', categoria: 'Informatica', estado_conservacao: 'bom', unidade_id: centro.id, espaco_id: sala1.id });
    await criarBem({ codigo: 'A-2', nome: 'Cadeira', categoria: 'Mobiliario', estado_conservacao: 'ruim', unidade_id: centro.id, espaco_id: sala2.id, situacao: 'em_manutencao' });
    await criarBem({ codigo: 'A-3', nome: 'Notebook HP', categoria: 'informatica', estado_conservacao: 'regular', unidade_id: norte.id, espaco_id: salaNorte.id });
    await criarBem({ codigo: 'A-4', nome: 'Projetor', unidade_id: centro.id, situacao: 'inativo' });
  });

  const listar = (params = '', perfil = 'visualizador') => como(perfil, request(app).get(`/api/patrimonio${params}`));
  const codigos = (res) => res.body.dados.map((b) => b.codigo);

  test('todos leem; padrão esconde os baixados', async () => {
    for (const perfil of ['admin', 'supervisor', 'operador', 'visualizador']) {
      expect(codigos(await listar('', perfil))).toEqual(['A-1', 'A-2', 'A-3']);
    }
  });

  test.each([
    ['?codigo=a-2', ['A-2']],
    ['?nome=notebook', ['A-1', 'A-3']],
    ['?categoria=INFORMATICA', ['A-1', 'A-3']],
    ['?estado_conservacao=ruim', ['A-2']],
    [() => `?unidade_id=${norte.id}`, ['A-3']],
    [() => `?espaco_id=${sala2.id}`, ['A-2']],
    ['?situacao=inativo', ['A-4']],
    [() => `?nome=notebook&unidade_id=${centro.id}&estado_conservacao=bom`, ['A-1']],
  ])('filtro %p', async (params, esperado) => {
    expect(codigos(await listar(typeof params === 'function' ? params() : params))).toEqual(esperado);
  });

  test('detalhe com as últimas movimentações; inexistente → 404', async () => {
    const bem = await criarBem({ unidade_id: centro.id, espaco_id: sala1.id });
    await movimentar(bem.id, { tipo: 'manutencao', data: '2026-03-01', motivo: 'Tela quebrada' });
    const res = await como('operador', request(app).get(`/api/patrimonio/${bem.id}`));
    expect(res.body.dados).toMatchObject({ situacao: 'em_manutencao', movimentacoes: [expect.objectContaining({ tipo: 'manutencao', usuario_nome: 'Pessoa supervisor' })] });
    expect((await como('operador', request(app).get('/api/patrimonio/99999'))).status).toBe(404);
  });
});

describe('PUT /api/patrimonio/:id (RF46)', () => {
  let bem;
  beforeEach(async () => {
    bem = await criarBem({ codigo: 'PAT-1', nome: 'Notebook', categoria: 'informatica', estado_conservacao: 'bom', unidade_id: centro.id, espaco_id: sala1.id, data_aquisicao: '2025-01-10' });
  });
  const editar = (dados, perfil = 'supervisor') => como(perfil, request(app).put(`/api/patrimonio/${bem.id}`)).send(dados);

  test('edita os campos editáveis e grava auditoria só com o que mudou', async () => {
    const res = await editar({ nome: 'Notebook Dell', estado_conservacao: 'regular' });
    expect(res.status).toBe(200);
    expect(res.body.dados).toMatchObject({ nome: 'Notebook Dell', estado_conservacao: 'regular', categoria: 'informatica', data_aquisicao: '2025-01-10' });
    const { rows } = await query("SELECT detalhes FROM log_auditoria WHERE acao = 'editar'");
    expect(JSON.parse(rows[0].detalhes)).toEqual({
      antes: { nome: 'Notebook', estado_conservacao: 'bom' }, depois: { nome: 'Notebook Dell', estado_conservacao: 'regular' },
    });
  });

  test('situação, unidade, espaço e código no corpo são ignorados', async () => {
    const res = await editar({ nome: 'Notebook', estado_conservacao: 'bom', situacao: 'inativo', unidade_id: norte.id, espaco_id: salaNorte.id, codigo: 'OUTRO' });
    expect(res.status).toBe(200);
    expect(res.body.dados).toMatchObject({ situacao: 'em_uso', unidade_id: centro.id, espaco_id: sala1.id, codigo: 'PAT-1' });
  });

  test('aquisição não pode ir para depois da primeira movimentação', async () => {
    await movimentar(bem.id, { tipo: 'manutencao', data: '2026-02-01', motivo: 'Revisão' });
    const res = await editar({ nome: 'Notebook', estado_conservacao: 'bom', data_aquisicao: '2026-03-01' });
    expect(res.status).toBe(400);
    expect(res.body.erro.campos.data_aquisicao).toMatch(/primeira movimentação/);
  });

  test('operador → 403', async () => {
    expect((await editar({ nome: 'X', estado_conservacao: 'bom' }, 'operador')).status).toBe(403);
  });
});

describe('POST /api/patrimonio/:id/movimentacoes (RF48)', () => {
  let bem;
  beforeEach(async () => {
    bem = await criarBem({ codigo: 'PAT-1', unidade_id: centro.id, espaco_id: sala1.id, data_aquisicao: '2025-01-10', estado_conservacao: 'regular' });
  });
  const situacaoDoBem = async () => (await query('SELECT situacao, unidade_id, espaco_id, estado_conservacao FROM patrimonio WHERE id = $1', [bem.id])).rows[0];

  test('transferência muda o espaço; responsável = usuário da sessão', async () => {
    const res = await movimentar(bem.id, { tipo: 'transferencia', data: '2026-03-01', espaco_destino_id: sala2.id, motivo: 'Mudança de sala' });
    expect(res.status).toBe(201);
    expect(res.body.dados.movimentacao).toMatchObject({ tipo: 'transferencia', espaco_destino_nome: 'Sala 2', usuario_id: u.supervisor.id });
    expect(await situacaoDoBem()).toMatchObject({ situacao: 'em_uso', espaco_id: sala2.id, unidade_id: centro.id });
  });

  test('transferência para espaço de outra unidade muda também a unidade do bem (PA3)', async () => {
    await movimentar(bem.id, { tipo: 'transferencia', data: '2026-03-01', espaco_destino_id: salaNorte.id });
    expect(await situacaoDoBem()).toMatchObject({ espaco_id: salaNorte.id, unidade_id: norte.id });
  });

  test('manutenção → retorno (com novo estado) → baixa', async () => {
    expect((await movimentar(bem.id, { tipo: 'manutencao', data: '2026-03-01', motivo: 'Defeito' })).status).toBe(201);
    expect((await situacaoDoBem()).situacao).toBe('em_manutencao');
    expect((await movimentar(bem.id, { tipo: 'retorno_manutencao', data: '2026-03-10', estado_conservacao: 'bom' })).status).toBe(201);
    expect(await situacaoDoBem()).toMatchObject({ situacao: 'em_uso', estado_conservacao: 'bom' });
    expect((await movimentar(bem.id, { tipo: 'baixa', data: '2026-04-01', motivo: 'Obsoleto' })).status).toBe(201);
    expect((await situacaoDoBem()).situacao).toBe('inativo');
  });

  test.each(Object.entries(SITUACAO_EXIGIDA))('%s só com o bem em %p; nas outras situações → 409', async (tipo, permitidas) => {
    const corpo = {
      tipo, data: '2026-03-01', motivo: 'motivo',
      ...(tipo === 'transferencia' ? { espaco_destino_id: sala2.id } : {}),
    };
    for (const situacao of ['em_uso', 'em_manutencao', 'inativo']) {
      await query('UPDATE patrimonio SET situacao = $1, espaco_id = $2 WHERE id = $3', [situacao, sala1.id, bem.id]);
      await query('DELETE FROM movimentacao_patrimonio');
      const res = await movimentar(bem.id, corpo);
      expect([situacao, res.status]).toEqual([situacao, permitidas.includes(situacao) ? 201 : 409]);
    }
  });

  test('bem baixado: nenhuma movimentação é aceita', async () => {
    await movimentar(bem.id, { tipo: 'baixa', data: '2026-03-01', motivo: 'Quebrado' });
    const res = await movimentar(bem.id, { tipo: 'transferencia', data: '2026-03-02', espaco_destino_id: sala2.id });
    expect(res.status).toBe(409);
    expect(res.body.erro.mensagem).toBe('Bem baixado não pode ser movimentado');
  });

  test('regra 5: datas — não futura, não antes da aquisição, não antes da última movimentação', async () => {
    const amanha = (() => { const d = new Date(); d.setDate(d.getDate() + 1); return dataDeHoje(d); })();
    expect((await movimentar(bem.id, { tipo: 'manutencao', data: amanha, motivo: 'x' })).body.erro.campos.data).toBe('não pode ser no futuro');
    expect((await movimentar(bem.id, { tipo: 'manutencao', data: '2025-01-09', motivo: 'x' })).body.erro.campos.data).toMatch(/aquisição/);
    await movimentar(bem.id, { tipo: 'manutencao', data: '2026-03-10', motivo: 'x' });
    expect((await movimentar(bem.id, { tipo: 'retorno_manutencao', data: '2026-03-09' })).body.erro.campos.data).toMatch(/última movimentação/);
  });

  test('campos exigidos e proibidos por tipo', async () => {
    const campos = async (corpo) => (await movimentar(bem.id, { data: '2026-03-01', ...corpo })).body.erro.campos;
    expect(await campos({ tipo: 'manutencao' })).toEqual({ motivo: 'obrigatório para manutencao' });
    expect(await campos({ tipo: 'baixa' })).toEqual({ motivo: 'obrigatório para baixa' });
    expect(await campos({ tipo: 'transferencia' })).toEqual({ espaco_destino_id: 'obrigatório para transferência' });
    expect(await campos({ tipo: 'manutencao', motivo: 'x', espaco_destino_id: sala2.id })).toEqual({ espaco_destino_id: 'só é aceito em transferência' });
    expect(await campos({ tipo: 'manutencao', motivo: 'x', estado_conservacao: 'bom' })).toEqual({ estado_conservacao: 'só é aceito no retorno de manutenção' });
  });

  test('transferência para o mesmo espaço → 400; para espaço inativo → 409', async () => {
    expect((await movimentar(bem.id, { tipo: 'transferencia', data: '2026-03-01', espaco_destino_id: sala1.id })).status).toBe(400);
    const fechado = await criarEspaco({ unidade_id: centro.id, situacao: 'inativo' });
    expect((await movimentar(bem.id, { tipo: 'transferencia', data: '2026-03-01', espaco_destino_id: fechado.id })).status).toBe(409);
  });

  test('rollback: falha ao atualizar o bem desfaz a movimentação', async () => {
    await query("ALTER TABLE patrimonio ADD CONSTRAINT teste_falha CHECK (situacao <> 'em_manutencao')");
    try {
      const res = await movimentar(bem.id, { tipo: 'manutencao', data: '2026-03-01', motivo: 'x' });
      expect(res.status).toBe(400);
      const { rows } = await query('SELECT count(*)::int AS total FROM movimentacao_patrimonio');
      expect(rows[0].total).toBe(0);
    } finally {
      await query('ALTER TABLE patrimonio DROP CONSTRAINT teste_falha');
    }
  });

  test('consistência: situação e local do bem batem com a última movimentação', async () => {
    const passos = [
      { tipo: 'transferencia', data: '2026-02-01', espaco_destino_id: salaNorte.id },
      { tipo: 'manutencao', data: '2026-02-10', motivo: 'Revisão' },
      { tipo: 'retorno_manutencao', data: '2026-02-20' },
      { tipo: 'transferencia', data: '2026-03-01', espaco_destino_id: sala2.id },
      { tipo: 'baixa', data: '2026-04-01', motivo: 'Fim da vida útil' },
    ];
    for (const passo of passos) expect((await movimentar(bem.id, passo)).status).toBe(201);

    const { rows: [ultimaTransferencia] } = await query(
      "SELECT espaco_destino_id FROM movimentacao_patrimonio WHERE patrimonio_id = $1 AND tipo = 'transferencia' ORDER BY data DESC, id DESC LIMIT 1",
      [bem.id],
    );
    expect(await situacaoDoBem()).toMatchObject({ situacao: 'inativo', espaco_id: ultimaTransferencia.espaco_destino_id, unidade_id: centro.id });

    const historico = await como('visualizador', request(app).get(`/api/patrimonio/${bem.id}/movimentacoes`));
    expect(historico.body.dados.map((m) => m.tipo)).toEqual(['baixa', 'transferencia', 'retorno_manutencao', 'manutencao', 'transferencia']);
    expect(historico.body.paginacao.total).toBe(5);
  });

  test('operador e visualizador não movimentam', async () => {
    expect((await movimentar(bem.id, { tipo: 'manutencao', data: '2026-03-01', motivo: 'x' }, 'operador')).status).toBe(403);
    expect((await movimentar(bem.id, { tipo: 'manutencao', data: '2026-03-01', motivo: 'x' }, 'visualizador')).status).toBe(403);
  });
});
