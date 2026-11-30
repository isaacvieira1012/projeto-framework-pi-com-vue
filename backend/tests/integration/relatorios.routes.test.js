jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));

const request = require('supertest');
const app = require('../../src/app');
const { query, encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { comoPerfil } = require('../helpers/autenticacao');
const { criarUsuario, criarUnidade, criarBeneficiario } = require('../helpers/fabricas');
const { completarCpf } = require('../../src/utils/cpf');
const { TIPOS_DADOS } = require('../../src/services/relatorios');
const { DESTINOS } = require('../../src/services/importacao');

const u = {};
let centro;
let norte;
const CPF = completarCpf('529982247');

beforeEach(async () => {
  await limparBanco();
  for (const perfil of ['admin', 'supervisor', 'operador', 'visualizador']) {
    u[perfil] = await criarUsuario({ perfil, nome: `Pessoa ${perfil}` });
  }
  centro = await criarUnidade({ nome: 'Centro' });
  norte = await criarUnidade({ nome: 'Norte' });
  const refeicao = (unidade, data, tipo, qtd, extra = [null, null]) => query(
    `INSERT INTO refeicao (unidade_id, responsavel_id, data, tipo_refeicao, quantidade_servida, desperdicio_kg, producao_kg)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [unidade.id, u.operador.id, data, tipo, qtd, ...extra],
  );
  await refeicao(centro, '2026-03-10', 'almoco', 120, [2.5, 50]);
  await refeicao(centro, '2026-03-11', 'lanche', 60);
  await refeicao(norte, '2026-03-10', 'almoco', 90);
  await refeicao(centro, '2026-04-02', 'almoco', 100);
  await criarBeneficiario({ nome: 'Ana Lima', cpf: CPF, data_nascimento: '2010-05-04' });
});
afterAll(encerrar);

const como = (perfil, req) => comoPerfil(req, perfil, u[perfil].id);
const gerar = (corpo, perfil = 'operador') => como(perfil, request(app).post('/api/relatorios')).send(corpo);
const baixar = (id, perfil = 'operador') => como(perfil, request(app).get(`/api/relatorios/${id}/arquivo`)).buffer(true)
  .parse((res, fim) => { let t = ''; res.setEncoding('utf8'); res.on('data', (c) => { t += c; }); res.on('end', () => fim(null, t)); });

describe('tipos (RF38)', () => {
  test('as colunas padrão de cada tipo de dado são colunas da importação (o arquivo volta pela importação)', () => {
    for (const [tipo, def] of Object.entries(TIPOS_DADOS)) {
      for (const coluna of def.colunas) expect([tipo, DESTINOS[tipo].colunas.includes(coluna)]).toEqual([tipo, true]);
    }
  });

  test('cada perfil vê só o que pode exportar', async () => {
    const tipos = async (perfil) => (await como(perfil, request(app).get('/api/relatorios/tipos'))).body.dados.map((t) => t.tipo);
    const visualizador = await tipos('visualizador');
    expect(visualizador).toEqual(expect.arrayContaining(['refeicao', 'projeto', 'patrimonio', 'unidade', 'dashboard_inicio']));
    expect(visualizador).not.toContain('beneficiario');
    expect(await tipos('operador')).toEqual(expect.arrayContaining(['beneficiario', 'atendimento', 'frequencia', 'voluntario']));
    expect((await gerar({ tipo: 'beneficiario' }, 'visualizador')).status).toBe(403);
  });
});

describe('POST /api/relatorios e download (RF35, RF37)', () => {
  test('gera com filtros, guarda e baixa o CSV no formato do Excel em português', async () => {
    const res = await gerar({ tipo: 'refeicao', data_inicio: '2026-03-01', data_fim: '2026-03-31', unidade_id: centro.id });
    expect(res.status).toBe(201);
    expect(res.body.dados).toMatchObject({
      tipo: 'refeicao', formato: 'csv', status: 'concluido', linhas: 2, reimportavel: true,
      nome: 'Refeições (2026-03-01 a 2026-03-31)', periodo_inicio: '2026-03-01', periodo_fim: '2026-03-31',
      filtros: { data_inicio: '2026-03-01', data_fim: '2026-03-31', unidade_id: centro.id, projeto_id: null },
    });
    const arquivo = await baixar(res.body.dados.id);
    expect(arquivo.headers['content-type']).toMatch(/text\/csv/);
    expect(arquivo.headers['content-disposition']).toMatch(/attachment; filename="refeicoes-2026-03-01-a-2026-03-31-\d+\.csv"/);
    expect(arquivo.body).toBe(
      '﻿unidade;data;tipo_refeicao;quantidade_servida;beneficiarios_atendidos;desperdicio_kg;producao_kg\r\n'
      + 'Centro;10/03/2026;almoco;120;;2,5;50\r\n'
      + 'Centro;11/03/2026;lanche;60;;;\r\n',
    );
  });

  test('o arquivo exportado volta pela importação sem ajuste (ida e volta)', async () => {
    const { id } = (await gerar({ tipo: 'refeicao' })).body.dados;
    const csv = (await baixar(id)).body;
    await query('DELETE FROM refeicao');
    const importado = await como('supervisor', request(app).post('/api/importar-csv'))
      .field('tabela', 'refeicao').attach('arquivo', Buffer.from(csv, 'utf8'), 'refeicoes.csv');
    expect(importado.status).toBe(201);
    expect(importado.body.dados.linhas_importadas).toBe(4);
    const { rows } = await query("SELECT quantidade_servida, desperdicio_kg::float AS d, producao_kg::float AS p FROM refeicao WHERE data = '2026-03-10' ORDER BY quantidade_servida");
    expect(rows).toEqual([{ quantidade_servida: 90, d: null, p: null }, { quantidade_servida: 120, d: 2.5, p: 50 }]);
  });

  test('colunas escolhidas, com as extras de leitura, na ordem fixa', async () => {
    const res = await gerar({ tipo: 'refeicao', colunas: ['responsavel', 'data', 'quantidade_servida'], unidade_id: norte.id });
    expect(res.body.dados.colunas).toEqual(['data', 'quantidade_servida', 'responsavel']);
    expect((await baixar(res.body.dados.id)).body).toBe('﻿data;quantidade_servida;responsavel\r\n10/03/2026;90;Pessoa operador\r\n');
  });

  test('pedido inválido: tipo, colunas, filtro que o tipo não aceita e período ao contrário voltam juntos', async () => {
    expect((await gerar({ tipo: 'espaco' })).body.erro.campos).toHaveProperty('tipo');
    const res = await gerar({ tipo: 'beneficiario', colunas: ['nome', 'senha'], unidade_id: centro.id });
    expect(res.status).toBe(400);
    expect(res.body.erro.campos).toEqual({ colunas: 'colunas desconhecidas: senha', unidade_id: 'este relatório não filtra por unidade_id' });
    expect((await gerar({ tipo: 'refeicao', data_inicio: '2026-04-01', data_fim: '2026-03-01' })).status).toBe(400);
  });

  test('CPF completo só para o admin', async () => {
    const operador = (await gerar({ tipo: 'beneficiario' })).body.dados.id;
    const admin = (await gerar({ tipo: 'beneficiario' }, 'admin')).body.dados.id;
    expect((await baixar(operador)).body).toContain('Ana Lima;04/05/2010;***.982.247-**;');
    expect((await baixar(admin, 'admin')).body).toContain(`Ana Lima;04/05/2010;${CPF};`);
  });

  test('o arquivo é uma cópia: dados mudados depois não mudam o download', async () => {
    const { id } = (await gerar({ tipo: 'unidade' })).body.dados;
    const antes = (await baixar(id)).body;
    await query("UPDATE unidade SET nome = 'Centro Novo' WHERE id = $1", [centro.id]);
    expect((await baixar(id)).body).toBe(antes);
    expect(antes).toContain('Centro;');
  });

  test('dashboard: indicadores e gráficos da tela, uma linha por número (RF18)', async () => {
    const res = await gerar({ tipo: 'dashboard_refeicoes', data_inicio: '2026-03-01', data_fim: '2026-03-31' }, 'visualizador');
    expect(res.status).toBe(201);
    expect(res.body.dados.reimportavel).toBe(false);
    const csv = (await baixar(res.body.dados.id, 'visualizador')).body;
    expect(csv.split('\r\n')[0]).toBe('﻿secao;chave;rotulo;valor;unidade_medida');
    expect(csv).toContain('Indicadores;refeicoes_servidas;Refeições servidas;270;refeições');
    expect(csv).toContain('Indicadores;desperdicio_percentual;');
    expect(csv).toContain('Refeições por tipo;por_tipo;almoco;210;');
    expect((await gerar({ tipo: 'dashboard_refeicoes', colunas: ['valor'] })).body.erro.campos).toHaveProperty('colunas');
  });

  test('a geração fica na auditoria', async () => {
    const { id } = (await gerar({ tipo: 'unidade' })).body.dados;
    const { rows } = await query("SELECT acao, usuario_id FROM log_auditoria WHERE entidade = 'relatorio' AND entidade_id = $1", [id]);
    expect(rows).toEqual([{ acao: 'exportar', usuario_id: u.operador.id }]);
  });
});

describe('consulta (RF36, RF37)', () => {
  test('cada um vê só os próprios relatórios; o admin vê todos; de outra pessoa = 404', async () => {
    const doOperador = (await gerar({ tipo: 'unidade' })).body.dados.id;
    await gerar({ tipo: 'unidade' }, 'supervisor');
    const lista = async (perfil) => (await como(perfil, request(app).get('/api/relatorios'))).body;
    expect((await lista('operador')).dados.map((r) => r.id)).toEqual([doOperador]);
    expect((await lista('admin')).paginacao.total).toBe(2);
    expect((await como('supervisor', request(app).get(`/api/relatorios/${doOperador}`))).status).toBe(404);
    expect((await baixar(doOperador, 'supervisor')).status).toBe(404);
    expect((await baixar(doOperador, 'admin')).status).toBe(200);
  });

  test('o detalhe traz as primeiras linhas do arquivo para ver na tela', async () => {
    const { id } = (await gerar({ tipo: 'refeicao', unidade_id: centro.id })).body.dados;
    const res = await como('operador', request(app).get(`/api/relatorios/${id}`));
    expect(res.body.dados.previa.cabecalho[0]).toBe('unidade');
    expect(res.body.dados.previa.linhas[0]).toMatchObject({ unidade: 'Centro', data: '10/03/2026', quantidade_servida: '120' });
    expect(res.body.dados).not.toHaveProperty('conteudo');
  });
});

describe('arquivo original das importações (migration 019)', () => {
  test('a importação guarda o arquivo e quem enviou baixa os mesmos bytes; o admin também', async () => {
    const original = Buffer.from('nome;endereco\r\nUnidade Sul;Rua A, 10\r\n', 'latin1');
    const enviado = await como('admin', request(app).post('/api/importar-csv'))
      .field('tabela', 'unidade').attach('arquivo', original, 'unidades.csv');
    expect(enviado.status).toBe(201);
    expect(enviado.body.dados).toMatchObject({ tem_arquivo: true, tamanho_bytes: original.length });

    const lista = await como('admin', request(app).get('/api/importacao'));
    expect(lista.body.dados[0]).toMatchObject({ nome_arquivo: 'unidades.csv', tem_arquivo: true });

    const baixado = await como('admin', request(app).get(`/api/importacao/${enviado.body.dados.id}/arquivo`)).buffer(true)
      .parse((res, fim) => { const partes = []; res.on('data', (c) => partes.push(c)); res.on('end', () => fim(null, Buffer.concat(partes))); });
    expect(baixado.status).toBe(200);
    expect(baixado.headers['content-disposition']).toMatch(/filename="unidades.csv"/);
    expect(Buffer.compare(baixado.body, original)).toBe(0);
    // O supervisor não baixa o arquivo do admin (pode ter CPF completo).
    expect((await como('supervisor', request(app).get(`/api/importacao/${enviado.body.dados.id}/arquivo`))).status).toBe(404);
  });

  test('importação que falhou também guarda o arquivo (para ver o que deu errado)', async () => {
    const res = await como('supervisor', request(app).post('/api/importar-csv'))
      .field('tabela', 'refeicao').attach('arquivo', Buffer.from('unidade;data;tipo_refeicao;quantidade_servida\nInexistente;2026-03-10;almoco;10\n'), 'ruim.csv');
    expect(res.status).toBe(400);
    const { rows } = await query("SELECT status, tamanho_bytes > 0 AS tem FROM importacao_csv WHERE nome_arquivo = 'ruim.csv'");
    expect(rows).toEqual([{ status: 'falhou', tem: true }]);
  });
});
