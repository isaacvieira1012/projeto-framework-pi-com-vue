jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));

const request = require('supertest');
const app = require('../../src/app');
const { query, encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { comoPerfil } = require('../helpers/autenticacao');
const { criarUsuario, criarUnidade, criarCategoria, criarProjeto } = require('../helpers/fabricas');

let gestor;
let unidade;

beforeEach(async () => {
  await limparBanco();
  gestor = await criarUsuario({ perfil: 'supervisor', nome: 'Ana Gestora' });
  unidade = await criarUnidade({ nome: 'Unidade Centro' });
});
afterAll(encerrar);

function corpoValido(extra = {}) {
  return {
    codigo: 'prj-2026-01',
    nome: 'Reforço escolar',
    descricao: 'Aulas de reforço',
    objetivos: 'Melhorar o desempenho',
    unidade_id: unidade.id,
    responsavel_id: gestor.id,
    data_inicio: '2026-03-01',
    data_fim: '2026-12-15',
    ...extra,
  };
}

function criar(corpo, perfil = 'supervisor', usuarioId = gestor.id) {
  return comoPerfil(request(app).post('/api/projetos'), perfil, usuarioId).send(corpo);
}

async function contar(tabela) {
  const { rows } = await query(`SELECT count(*)::int AS total FROM ${tabela}`);
  return rows[0].total;
}

describe('POST /api/projetos', () => {
  test('cria o projeto com categorias e a primeira linha do histórico', async () => {
    const educacao = await criarCategoria('Educação');
    const cultura = await criarCategoria('Cultura');

    const res = await criar(corpoValido({ categoria_ids: [cultura.id, educacao.id] }));

    expect(res.status).toBe(201);
    expect(res.body.dados).toMatchObject({
      codigo: 'PRJ-2026-01',
      nome: 'Reforço escolar',
      unidade_id: unidade.id,
      unidade_nome: 'Unidade Centro',
      responsavel_id: gestor.id,
      responsavel_nome: 'Ana Gestora',
      data_inicio: '2026-03-01',
      data_fim: '2026-12-15',
      status: 'pendente',
      categorias: [{ id: cultura.id, nome: 'Cultura' }, { id: educacao.id, nome: 'Educação' }],
    });

    const { rows: historico } = await query('SELECT projeto_id, usuario_id, descricao FROM historico_projeto');
    expect(historico).toEqual([{ projeto_id: res.body.dados.id, usuario_id: gestor.id, descricao: 'Projeto criado (status: pendente)' }]);
  });

  test('admin também cria', async () => {
    const admin = await criarUsuario({ perfil: 'admin' });
    const res = await criar(corpoValido(), 'admin', admin.id);
    expect(res.status).toBe(201);
  });

  test('sem sessão → 401', async () => {
    const res = await request(app).post('/api/projetos').send(corpoValido());
    expect(res.status).toBe(401);
  });

  test.each(['operador', 'visualizador'])('%s → 403 e nada gravado', async (perfil) => {
    const res = await criar(corpoValido(), perfil);
    expect(res.status).toBe(403);
    expect(await contar('projeto')).toBe(0);
  });

  test('campos inválidos → 400 com todos os erros juntos', async () => {
    const res = await criar({ codigo: '', data_inicio: '2026-02-30' });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.erro.campos).sort())
      .toEqual(['codigo', 'data_inicio', 'nome', 'responsavel_id', 'unidade_id']);
  });

  test('data_fim antes de data_inicio → 400', async () => {
    const res = await criar(corpoValido({ data_fim: '2026-01-01' }));
    expect(res.status).toBe(400);
    expect(res.body.erro.campos).toEqual({ data_fim: 'não pode ser antes de data_inicio' });
  });

  test('código repetido (sem diferenciar maiúsculas) → 409', async () => {
    await criarProjeto({ codigo: 'PRJ-2026-01', unidade_id: unidade.id, responsavel_id: gestor.id });
    const res = await criar(corpoValido({ codigo: ' Prj-2026-01 ' }));
    expect(res.status).toBe(409);
    expect(res.body.erro.campos).toEqual({ codigo: 'já cadastrado' });
  });

  test('unidade, responsável e categoria inexistentes → 400 com os três campos', async () => {
    const res = await criar(corpoValido({ unidade_id: 9999, responsavel_id: 9999, categoria_ids: [9998, 9999] }));
    expect(res.status).toBe(400);
    expect(res.body.erro.campos).toEqual({
      unidade_id: 'unidade não encontrada',
      responsavel_id: 'usuário não encontrado',
      categoria_ids: 'categoria não encontrada: 9998, 9999',
    });
    expect(await contar('projeto')).toBe(0);
  });

  test('unidade inativa e responsável inativo → 400', async () => {
    const fechada = await criarUnidade({ status: 'inativa' });
    const inativo = await criarUsuario();
    await query("UPDATE usuario SET status = 'inativo' WHERE id = $1", [inativo.id]);

    const res = await criar(corpoValido({ unidade_id: fechada.id, responsavel_id: inativo.id }));
    expect(res.status).toBe(400);
    expect(res.body.erro.campos).toEqual({ unidade_id: 'unidade inativa', responsavel_id: 'usuário inativo' });
  });

  test('responsável com cadastro pendente → 400 com mensagem própria', async () => {
    const pendente = await criarUsuario({ status: 'pendente' });
    const res = await criar(corpoValido({ responsavel_id: pendente.id }));
    expect(res.status).toBe(400);
    expect(res.body.erro.campos).toEqual({ responsavel_id: 'usuário pendente de aprovação' });
  });

  test('status informado é respeitado', async () => {
    const res = await criar(corpoValido({ status: 'em_andamento' }));
    expect(res.status).toBe(201);
    expect(res.body.dados.status).toBe('em_andamento');
  });

  test('falha ao gravar o histórico desfaz o projeto e as categorias (transação)', async () => {
    const categoria = await criarCategoria('Saúde');
    // Usuário da sessão que não existe no banco: o INSERT do histórico viola a FK depois do projeto e das categorias.
    const res = await criar(corpoValido({ categoria_ids: [categoria.id] }), 'supervisor', 999999);

    expect(res.status).toBe(409);
    expect(await contar('projeto')).toBe(0);
    expect(await contar('projeto_categoria')).toBe(0);
    expect(await contar('historico_projeto')).toBe(0);
  });

  test('campos que o servidor não aceita do corpo são ignorados', async () => {
    const res = await criar(corpoValido({ id: 777 }));
    expect(res.status).toBe(201);
    expect(res.body.dados.id).not.toBe(777);
  });
});

describe('GET /api/projetos/:id', () => {
  test.each(['admin', 'supervisor', 'operador', 'visualizador'])('%s lê o detalhe', async (perfil) => {
    const projeto = await criarProjeto({ unidade_id: unidade.id, responsavel_id: gestor.id, data_fim: null });
    const res = await comoPerfil(request(app).get(`/api/projetos/${projeto.id}`), perfil);
    expect(res.status).toBe(200);
    expect(res.body.dados).toMatchObject({ id: projeto.id, data_fim: null, categorias: [] });
  });

  test('sem sessão → 401', async () => {
    const res = await request(app).get('/api/projetos/1');
    expect(res.status).toBe(401);
  });

  test('id inexistente → 404', async () => {
    const res = await comoPerfil(request(app).get('/api/projetos/12345'), 'operador');
    expect(res.status).toBe(404);
    expect(res.body.erro.codigo).toBe('NAO_ENCONTRADO');
  });

  test.each(['abc', '0', '2147483648'])('id inválido %s → 400', async (id) => {
    const res = await comoPerfil(request(app).get(`/api/projetos/${id}`), 'operador');
    expect(res.status).toBe(400);
  });
});

describe('GET /api/projetos (lista e filtros do RF23)', () => {
  let outroGestor;
  let outraUnidade;
  let educacao;
  let p;

  // Cenário fixo:
  //   A  Reforço escolar     RE-01  gestor       Centro  em_andamento  2026-01-01 → 2026-06-30  [Educação]
  //   B  Oficina de música   OM-01  gestor       Norte   pendente      2026-05-01 → (sem fim)
  //   C  Reforço de leitura  RL-01  outroGestor  Centro  concluido     2025-03-01 → 2025-12-31  [Educação]
  //   D  Horta 100%_natural  HN-01  outroGestor  Norte   cancelado     2026-09-01 → 2026-10-31
  beforeEach(async () => {
    outroGestor = await criarUsuario({ perfil: 'supervisor', nome: 'Bruno' });
    outraUnidade = await criarUnidade({ nome: 'Unidade Norte' });
    educacao = await criarCategoria('Educação');
    const base = { responsavel_id: gestor.id, unidade_id: unidade.id };
    p = {
      A: await criarProjeto({ ...base, codigo: 'RE-01', nome: 'Reforço escolar', status: 'em_andamento', data_inicio: '2026-01-01', data_fim: '2026-06-30' }),
      B: await criarProjeto({ ...base, unidade_id: outraUnidade.id, codigo: 'OM-01', nome: 'Oficina de música', status: 'pendente', data_inicio: '2026-05-01', data_fim: null }),
      C: await criarProjeto({ responsavel_id: outroGestor.id, unidade_id: unidade.id, codigo: 'RL-01', nome: 'Reforço de leitura', status: 'concluido', data_inicio: '2025-03-01', data_fim: '2025-12-31' }),
      D: await criarProjeto({ responsavel_id: outroGestor.id, unidade_id: outraUnidade.id, codigo: 'HN-01', nome: 'Horta 100%_natural', status: 'cancelado', data_inicio: '2026-09-01', data_fim: '2026-10-31' }),
    };
    await query('INSERT INTO projeto_categoria (projeto_id, categoria_id) VALUES ($1, $3), ($2, $3)', [p.A.id, p.C.id, educacao.id]);
  });

  async function listar(params = '', perfil = 'visualizador') {
    const res = await comoPerfil(request(app).get(`/api/projetos${params}`), perfil);
    return res;
  }
  const codigos = (res) => res.body.dados.map((projeto) => projeto.codigo);

  test('sem filtros: todos, do início mais recente para o mais antigo, com paginação', async () => {
    const res = await listar();
    expect(res.status).toBe(200);
    expect(codigos(res)).toEqual(['HN-01', 'OM-01', 'RE-01', 'RL-01']);
    expect(res.body.paginacao).toEqual({ pagina: 1, por_pagina: 20, total: 4 });
    expect(res.body.dados[0]).toMatchObject({ unidade_nome: 'Unidade Norte', responsavel_nome: 'Bruno', categorias: [] });
  });

  test.each(['admin', 'supervisor', 'operador', 'visualizador'])('%s pode listar', async (perfil) => {
    expect((await listar('', perfil)).status).toBe(200);
  });

  test('sem sessão → 401', async () => {
    expect((await request(app).get('/api/projetos')).status).toBe(401);
  });

  test.each([
    ['?nome=reforço', ['RE-01', 'RL-01']],
    ['?nome=REFORÇO%20ESC', ['RE-01']],
    ['?codigo=om-01', ['OM-01']],
    [() => `?responsavel_id=${outroGestor.id}`, ['HN-01', 'RL-01']],
    [() => `?unidade_id=${outraUnidade.id}`, ['HN-01', 'OM-01']],
    ['?status=pendente', ['OM-01']],
    [() => `?categoria_id=${educacao.id}`, ['RE-01', 'RL-01']],
  ])('filtro %p', async (params, esperado) => {
    const res = await listar(typeof params === 'function' ? params() : params);
    expect(res.status).toBe(200);
    expect(codigos(res)).toEqual(esperado);
  });

  test('% e _ no nome são buscados como texto, não como curinga', async () => {
    expect(codigos(await listar('?nome=100%25_'))).toEqual(['HN-01']);
    expect(codigos(await listar('?nome=%25'))).toEqual(['HN-01']);
    expect(codigos(await listar('?nome=_'))).toEqual(['HN-01']);
  });

  test('período: projetos cujo intervalo se sobrepõe, inclusive os sem data de fim', async () => {
    // 2026-06-01 → 2026-08-31: A termina dentro (30/06), B começou antes e não tem fim; C e D ficam fora.
    expect(codigos(await listar('?data_inicio=2026-06-01&data_fim=2026-08-31'))).toEqual(['OM-01', 'RE-01']);
    // Só data_inicio: tudo que não terminou antes de 2026-07-01.
    expect(codigos(await listar('?data_inicio=2026-07-01'))).toEqual(['HN-01', 'OM-01']);
    // Só data_fim: tudo que começou até 2025-12-31.
    expect(codigos(await listar('?data_fim=2025-12-31'))).toEqual(['RL-01']);
    // Limites inclusivos: período que só encosta no último dia de A.
    expect(codigos(await listar('?data_inicio=2026-06-30&data_fim=2026-06-30'))).toEqual(['OM-01', 'RE-01']);
  });

  test('os cinco filtros do RF23 combinados', async () => {
    const res = await listar(`?nome=reforço&codigo=RE-01&responsavel_id=${gestor.id}&status=em_andamento&data_inicio=2026-03-01&data_fim=2026-03-31`);
    expect(codigos(res)).toEqual(['RE-01']);
    expect(res.body.paginacao.total).toBe(1);
  });

  test.each([
    // "Reforço de leitura" vem antes de "Reforço escolar" ("d" < "e").
    ['nome', ['HN-01', 'OM-01', 'RL-01', 'RE-01']],
    ['codigo', ['HN-01', 'OM-01', 'RE-01', 'RL-01']],
    ['data_inicio', ['HN-01', 'OM-01', 'RE-01', 'RL-01']],
  ])('ordenar=%s', async (ordenar, esperado) => {
    const res = await listar(`?ordenar=${ordenar}`);
    expect(res.status).toBe(200);
    expect(codigos(res)).toEqual(esperado);
  });

  test('paginação: página 2 com 3 por página', async () => {
    const res = await listar('?por_pagina=3&pagina=2');
    expect(codigos(res)).toEqual(['RL-01']);
    expect(res.body.paginacao).toEqual({ pagina: 2, por_pagina: 3, total: 4 });
  });

  test('nada encontrado → lista vazia com total 0', async () => {
    const res = await listar('?nome=inexistente');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ dados: [], paginacao: { pagina: 1, por_pagina: 20, total: 0 } });
  });

  test('parâmetros inválidos de filtro, período e paginação voltam juntos em um 400', async () => {
    const res = await listar('?ordenar=id;DROP&status=ativo&data_inicio=2026-05-10&data_fim=2026-05-01&por_pagina=500&responsavel_id=x');
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.erro.campos).sort())
      .toEqual(['data_fim', 'ordenar', 'por_pagina', 'responsavel_id', 'status']);
  });
});

describe('PUT /api/projetos/:id', () => {
  let projeto;
  let educacao;
  let cultura;

  beforeEach(async () => {
    educacao = await criarCategoria('Educação');
    cultura = await criarCategoria('Cultura');
    const res = await criar(corpoValido({ descricao: 'Texto original', categoria_ids: [educacao.id] }));
    projeto = res.body.dados;
  });

  function editar(corpo, perfil = 'supervisor', usuarioId = gestor.id) {
    return comoPerfil(request(app).put(`/api/projetos/${projeto.id}`), perfil, usuarioId).send(corpo);
  }
  async function historico() {
    const { rows } = await query('SELECT descricao FROM historico_projeto WHERE projeto_id = $1 ORDER BY id', [projeto.id]);
    return rows.map((linha) => linha.descricao);
  }

  test('edita, grava uma linha legível de histórico e devolve o projeto atualizado', async () => {
    const outraUnidade = await criarUnidade({ nome: 'Unidade Norte' });
    const res = await editar(corpoValido({
      nome: 'Reforço escolar 2026', descricao: 'Texto original', unidade_id: outraUnidade.id, categoria_ids: [cultura.id],
    }));

    expect(res.status).toBe(200);
    expect(res.body.dados).toMatchObject({ nome: 'Reforço escolar 2026', unidade_nome: 'Unidade Norte', categorias: [{ id: cultura.id, nome: 'Cultura' }] });
    expect(await historico()).toEqual([
      'Projeto criado (status: pendente)',
      'nome: Reforço escolar → Reforço escolar 2026; unidade: Unidade Centro → Unidade Norte; categorias: Educação → Cultura',
    ]);
  });

  test('sem mudanças → 200 e nenhuma linha nova de histórico', async () => {
    const res = await editar(corpoValido({ descricao: 'Texto original', categoria_ids: [educacao.id] }));
    expect(res.status).toBe(200);
    expect(await historico()).toHaveLength(1);
  });

  test('opcionais ausentes são mantidos (descrição, data_fim, categorias)', async () => {
    const corpo = corpoValido({ nome: 'Novo nome' });
    delete corpo.descricao;
    delete corpo.data_fim;
    const res = await editar(corpo);
    expect(res.status).toBe(200);
    expect(res.body.dados).toMatchObject({ descricao: 'Texto original', data_fim: '2026-12-15', categorias: [{ id: educacao.id, nome: 'Educação' }] });
  });

  test('null explícito apaga o opcional; [] remove as categorias', async () => {
    const res = await editar(corpoValido({ descricao: null, data_fim: null, categoria_ids: [] }));
    expect(res.status).toBe(200);
    expect(res.body.dados).toMatchObject({ descricao: null, data_fim: null, categorias: [] });
  });

  test('status no corpo do PUT é ignorado (só muda pelo PATCH /status)', async () => {
    const res = await editar(corpoValido({ status: 'concluido' }));
    expect(res.status).toBe(200);
    expect(res.body.dados.status).toBe('pendente');
  });

  test('data_fim mantida do banco também é checada contra a nova data_inicio', async () => {
    const corpo = corpoValido({ data_inicio: '2027-01-01' });
    delete corpo.data_fim; // a data_fim atual (2026-12-15) é mantida
    const res = await editar(corpo);
    expect(res.status).toBe(400);
    expect(res.body.erro.campos).toEqual({ data_fim: 'não pode ser antes de data_inicio' });
  });

  test('código de outro projeto → 409; manter o próprio código passa', async () => {
    await criarProjeto({ codigo: 'OUTRO-01', unidade_id: unidade.id, responsavel_id: gestor.id });
    expect((await editar(corpoValido({ codigo: 'outro-01' }))).status).toBe(409);
    expect((await editar(corpoValido({ codigo: 'PRJ-2026-01', nome: 'Mesmo código' }))).status).toBe(200);
  });

  test('unidade inativada depois não impede editar outros campos; trocar para unidade inativa → 400', async () => {
    await query("UPDATE unidade SET status = 'inativa' WHERE id = $1", [unidade.id]);
    expect((await editar(corpoValido({ nome: 'Só o nome' }))).status).toBe(200);

    const fechada = await criarUnidade({ status: 'inativa' });
    const res = await editar(corpoValido({ unidade_id: fechada.id }));
    expect(res.status).toBe(400);
    expect(res.body.erro.campos).toEqual({ unidade_id: 'unidade inativa' });
  });

  test.each(['operador', 'visualizador'])('%s → 403', async (perfil) => {
    expect((await editar(corpoValido({ nome: 'x' }), perfil)).status).toBe(403);
  });

  test('id inexistente → 404', async () => {
    const res = await comoPerfil(request(app).put('/api/projetos/99999'), 'supervisor', gestor.id).send(corpoValido());
    expect(res.status).toBe(404);
  });

  test('falha ao gravar o histórico desfaz a edição', async () => {
    const res = await editar(corpoValido({ nome: 'Não deve ficar' }), 'supervisor', 999999);
    expect(res.status).toBe(409);
    const { rows } = await query('SELECT nome FROM projeto WHERE id = $1', [projeto.id]);
    expect(rows[0].nome).toBe('Reforço escolar');
  });
});

describe('PATCH /api/projetos/:id/status', () => {
  let admin;

  beforeEach(async () => {
    admin = await criarUsuario({ perfil: 'admin', nome: 'Admin' });
  });

  function projetoCom(status, extra = {}) {
    return criarProjeto({ unidade_id: unidade.id, responsavel_id: gestor.id, status, ...extra });
  }
  function mudar(id, corpo, perfil = 'supervisor', usuarioId = gestor.id) {
    return comoPerfil(request(app).patch(`/api/projetos/${id}/status`), perfil, usuarioId).send(corpo);
  }
  async function ultimaLinha(id) {
    const { rows } = await query(
      'SELECT descricao, usuario_id FROM historico_projeto WHERE projeto_id = $1 ORDER BY id DESC LIMIT 1',
      [id],
    );
    return rows[0];
  }

  test.each([
    ['pendente', 'em_andamento'],
    ['pendente', 'cancelado'],
    ['em_andamento', 'concluido'],
    ['em_andamento', 'cancelado'],
  ])('%s → %s é permitida e grava o histórico', async (de, para) => {
    const projeto = await projetoCom(de);
    const res = await mudar(projeto.id, { status: para });
    expect(res.status).toBe(200);
    expect(res.body.dados.status).toBe(para);
    expect((await ultimaLinha(projeto.id)).descricao).toContain(`status: ${de} → ${para}`);
  });

  test.each([
    ['pendente', 'concluido'],
    ['pendente', 'pendente'],
    ['em_andamento', 'pendente'],
    ['concluido', 'cancelado'],
    ['cancelado', 'concluido'],
  ])('%s → %s → 400 e nada muda', async (de, para) => {
    const projeto = await projetoCom(de);
    const res = await mudar(projeto.id, { status: para });
    expect(res.status).toBe(400);
    expect(res.body.erro.campos.status).toBe(`transição não permitida: ${de} → ${para}`);
    const { rows } = await query('SELECT status FROM projeto WHERE id = $1', [projeto.id]);
    expect(rows[0].status).toBe(de);
  });

  test('concluir sem data_fim preenche com a data de hoje (regra 8)', async () => {
    const { dataDeHoje } = require('../../src/utils/validacao');
    const projeto = await projetoCom('em_andamento', { data_fim: null });
    const res = await mudar(projeto.id, { status: 'concluido' });
    expect(res.body.dados.data_fim).toBe(dataDeHoje());
    expect((await ultimaLinha(projeto.id)).descricao)
      .toBe(`data_fim: — → ${dataDeHoje()}; status: em_andamento → concluido`);
  });

  test('concluir mantém a data_fim que já existia', async () => {
    const projeto = await projetoCom('em_andamento', { data_fim: '2026-06-30' });
    const res = await mudar(projeto.id, { status: 'concluido' });
    expect(res.body.dados.data_fim).toBe('2026-06-30');
  });

  test.each(['concluido', 'cancelado'])('admin reabre %s com motivo; o motivo vai para o histórico', async (de) => {
    const projeto = await projetoCom(de);
    const res = await mudar(projeto.id, { status: 'em_andamento', motivo: 'Nova turma aprovada' }, 'admin', admin.id);
    expect(res.status).toBe(200);
    expect(await ultimaLinha(projeto.id)).toEqual({
      descricao: `status: ${de} → em_andamento; motivo: Nova turma aprovada`,
      usuario_id: admin.id,
    });
  });

  test('admin sem motivo → 400', async () => {
    const projeto = await projetoCom('concluido');
    const res = await mudar(projeto.id, { status: 'em_andamento' }, 'admin', admin.id);
    expect(res.status).toBe(400);
    expect(res.body.erro.campos).toEqual({ motivo: 'obrigatório para reabrir o projeto' });
  });

  test('supervisor tentando reabrir → 403', async () => {
    const projeto = await projetoCom('cancelado');
    const res = await mudar(projeto.id, { status: 'em_andamento', motivo: 'quero reabrir' });
    expect(res.status).toBe(403);
  });

  test.each(['operador', 'visualizador'])('%s → 403', async (perfil) => {
    const projeto = await projetoCom('pendente');
    expect((await mudar(projeto.id, { status: 'em_andamento' }, perfil)).status).toBe(403);
  });

  test('status ausente ou fora da lista → 400', async () => {
    const projeto = await projetoCom('pendente');
    expect((await mudar(projeto.id, {})).body.erro.campos).toEqual({ status: 'obrigatório' });
    expect((await mudar(projeto.id, { status: 'ativo' })).status).toBe(400);
  });

  test('id inexistente → 404', async () => {
    expect((await mudar(99999, { status: 'cancelado' })).status).toBe(404);
  });
});

describe('GET /api/projetos/:id/historico', () => {
  test('mais recente primeiro, com o nome de quem alterou, paginado', async () => {
    const criado = (await criar(corpoValido())).body.dados;
    const patch = (corpo) => comoPerfil(request(app).patch(`/api/projetos/${criado.id}/status`), 'supervisor', gestor.id).send(corpo);
    await patch({ status: 'em_andamento' });
    await patch({ status: 'concluido' });

    const res = await comoPerfil(request(app).get(`/api/projetos/${criado.id}/historico?por_pagina=2`), 'visualizador');
    expect(res.status).toBe(200);
    expect(res.body.paginacao).toEqual({ pagina: 1, por_pagina: 2, total: 3 });
    expect(res.body.dados.map((linha) => linha.descricao)).toEqual([
      'status: em_andamento → concluido',
      'status: pendente → em_andamento',
    ]);
    expect(res.body.dados[0]).toMatchObject({ usuario_id: gestor.id, usuario_nome: 'Ana Gestora', data_hora: expect.any(String) });
  });

  test('projeto inexistente → 404; id inválido → 400', async () => {
    expect((await comoPerfil(request(app).get('/api/projetos/99999/historico'), 'operador')).status).toBe(404);
    expect((await comoPerfil(request(app).get('/api/projetos/abc/historico'), 'operador')).status).toBe(400);
  });
});

describe('GET /api/projetos/:id — resumo (RF20/RF21)', () => {
  const { criarAtividade, criarBeneficiario, criarAtendimento, criarFrequencia } = require('../helpers/fabricas');

  async function resumoDe(id) {
    const res = await comoPerfil(request(app).get(`/api/projetos/${id}`), 'visualizador');
    expect(res.status).toBe(200);
    return res.body.dados.resumo;
  }

  test('sem atividades nem registros: contagens 0 e taxas null (RNF16)', async () => {
    const projeto = await criarProjeto({ unidade_id: unidade.id, responsavel_id: gestor.id });
    expect(await resumoDe(projeto.id)).toEqual({
      total_atividades: 0,
      atividades_concluidas: 0,
      percentual_concluido: null,
      total_atendimentos: 0,
      beneficiarios_atendidos: 0,
      taxa_frequencia: null,
    });
  });

  test('valores conhecidos: só deste projeto, cancelados fora, taxa pela FR1', async () => {
    const projeto = await criarProjeto({ unidade_id: unidade.id, responsavel_id: gestor.id });
    const outro = await criarProjeto({ unidade_id: unidade.id, responsavel_id: gestor.id });

    // 4 atividades, 3 concluídas → 75%
    const atividades = [];
    for (const concluida of [true, true, true, false]) {
      atividades.push(await criarAtividade({ projeto_id: projeto.id, concluida }));
    }
    const atividadeDeOutro = await criarAtividade({ projeto_id: outro.id, concluida: true });

    const [maria, joao, rita] = [await criarBeneficiario(), await criarBeneficiario(), await criarBeneficiario()];
    const atendimento = (beneficiario, situacao, projetoId = projeto.id) => criarAtendimento({
      beneficiario_id: beneficiario.id, projeto_id: projetoId, unidade_id: unidade.id, responsavel_id: gestor.id, situacao,
    });
    // 3 atendimentos válidos de 2 pessoas; o cancelado e o de outro projeto não contam
    await atendimento(maria, 'concluido');
    await atendimento(maria, 'em_andamento');
    await atendimento(joao, 'pendente');
    await atendimento(rita, 'cancelado');
    await atendimento(rita, 'concluido', outro.id);

    // Frequência: 2 presentes, 1 falta, 1 falta justificada → 2/4 = 0.5 (a justificada conta no denominador)
    const freq = (atividade, beneficiario, status) => criarFrequencia({
      atividade_id: atividade.id, beneficiario_id: beneficiario.id, registrado_por: gestor.id, status,
      justificativa: status === 'falta_justificada' ? 'Atestado' : null,
    });
    await freq(atividades[0], maria, 'presente');
    await freq(atividades[0], joao, 'falta');
    await freq(atividades[1], maria, 'presente');
    await freq(atividades[1], joao, 'falta_justificada');
    await freq(atividadeDeOutro, rita, 'falta'); // outro projeto: não conta

    expect(await resumoDe(projeto.id)).toEqual({
      total_atividades: 4,
      atividades_concluidas: 3,
      percentual_concluido: 75,
      total_atendimentos: 3,
      beneficiarios_atendidos: 2,
      taxa_frequencia: 0.5,
    });
  });

  test('arredondamentos: 1 de 3 atividades → 33.3%; 2 de 3 presenças → 0.6667', async () => {
    const projeto = await criarProjeto({ unidade_id: unidade.id, responsavel_id: gestor.id });
    const atividade = await criarAtividade({ projeto_id: projeto.id, concluida: true });
    await criarAtividade({ projeto_id: projeto.id });
    await criarAtividade({ projeto_id: projeto.id });
    for (const status of ['presente', 'presente', 'falta']) {
      const beneficiario = await criarBeneficiario();
      await criarFrequencia({ atividade_id: atividade.id, beneficiario_id: beneficiario.id, registrado_por: gestor.id, status });
    }

    const resumo = await resumoDe(projeto.id);
    expect(resumo.percentual_concluido).toBe(33.3);
    expect(resumo.taxa_frequencia).toBe(0.6667);
  });

  test('só faltas → taxa 0 (há registros, então não é null)', async () => {
    const projeto = await criarProjeto({ unidade_id: unidade.id, responsavel_id: gestor.id });
    const atividade = await criarAtividade({ projeto_id: projeto.id });
    const beneficiario = await criarBeneficiario();
    await criarFrequencia({ atividade_id: atividade.id, beneficiario_id: beneficiario.id, registrado_por: gestor.id, status: 'falta' });
    expect((await resumoDe(projeto.id)).taxa_frequencia).toBe(0);
  });
});
