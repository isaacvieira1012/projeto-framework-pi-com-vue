// Importação de CSV (SPEC-importacao-csv.md): /api/importacao (text/csv) e /api/importar-csv (multipart do front).
jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));

const request = require('supertest');
const app = require('../../src/app');
const { query, encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { comoPerfil } = require('../helpers/autenticacao');
const { completarCpf } = require('../../src/utils/cpf');
const {
  criarUsuario, criarUnidade, criarProjeto, criarAtividade, criarBeneficiario,
} = require('../helpers/fabricas');

const u = {};
let centro;
const CPF1 = completarCpf('529982247');
const CPF2 = completarCpf('111444777');

beforeEach(async () => {
  await limparBanco();
  for (const perfil of ['admin', 'supervisor', 'operador', 'visualizador']) {
    u[perfil] = await criarUsuario({ perfil, nome: `Pessoa ${perfil}` });
  }
  centro = await criarUnidade({ nome: 'Unidade Centro' });
});
afterAll(encerrar);

const como = (perfil, req) => comoPerfil(req, perfil, u[perfil].id);
const contar = async (tabela) => (await query(`SELECT count(*)::int AS n FROM ${tabela}`)).rows[0].n;

/** Envia como o pop-up do front: FormData com `arquivo` e `tabela`. */
function enviarFormulario(perfil, tabela, conteudo, { nome = 'dados.csv', previa = false } = {}) {
  let req = como(perfil, request(app).post('/api/importar-csv'))
    .field('tabela', tabela)
    .attach('arquivo', Buffer.isBuffer(conteudo) ? conteudo : Buffer.from(conteudo, 'utf8'), nome);
  if (previa) req = req.field('previa', 'true');
  return req;
}


describe('permissões e tabelas', () => {
  test('sem sessão → 401; operador e visualizador → 403', async () => {
    expect((await request(app).get('/api/importacao/tabelas')).status).toBe(401);
    expect((await como('operador', request(app).get('/api/importacao/tabelas'))).status).toBe(403);
    expect((await enviarFormulario('visualizador', 'beneficiarios', 'nome\nAna')).status).toBe(403);
  });

  test('lista as tabelas permitidas com colunas', async () => {
    const res = await como('supervisor', request(app).get('/api/importacao/tabelas'));
    expect(res.status).toBe(200);
    expect(res.body.dados.map((t) => t.tabela).sort()).toEqual(
      ['atendimento', 'beneficiario', 'frequencia', 'patrimonio', 'projeto', 'refeicao', 'visita', 'voluntario'],
    );
  });

  test('unidades: só o admin importa (supervisor → 403 e a tabela nem aparece na lista dele)', async () => {
    const csv = 'nome;endereco\nUnidade Leste;Rua A, 1';
    expect((await enviarFormulario('supervisor', 'unidades', csv)).status).toBe(403);
    const lista = await como('supervisor', request(app).get('/api/importacao/tabelas'));
    expect(lista.body.dados.map((t) => t.tabela)).not.toContain('unidade');
    const res = await enviarFormulario('admin', 'unidades', csv);
    expect(res.status).toBe(201);
    expect((await query("SELECT endereco, status FROM unidade WHERE nome = 'Unidade Leste'")).rows).toEqual([{ endereco: 'Rua A, 1', status: 'ativa' }]);
    const doAdmin = await como('admin', request(app).get('/api/importacao/tabelas'));
    expect(doAdmin.body.dados.map((t) => t.tabela)).toContain('unidade');
  });

  test.each(['usuarios', 'usuario', 'espacos', 'historico', 'institucional'])('tabela "%s" → 400', async (tabela) => {
    const res = await enviarFormulario('admin', tabela, 'nome\nAna');
    expect(res.status).toBe(400);
    expect(res.body.erro.campos).toHaveProperty('tabela');
  });
});

describe('POST /api/importar-csv (formulário do front)', () => {
  test('importa beneficiários (plural do select), grava histórico concluída e auditoria', async () => {
    const csv = `Nome;Data Nascimento;CPF;Contato\nMaria Souza;09/04/2012;${CPF1};(88) 9999-0000\nJoão Lima;;;\n`;
    const res = await enviarFormulario('supervisor', 'beneficiarios', csv, { nome: 'outubro.csv' });
    expect(res.status).toBe(201);
    expect(res.body.dados).toMatchObject({
      tabela_destino: 'beneficiario', nome_arquivo: 'outubro.csv', linhas_importadas: 2, status: 'concluida',
    });
    const { rows } = await query('SELECT nome, data_nascimento, cpf FROM beneficiario ORDER BY id');
    expect(rows).toEqual([
      { nome: 'Maria Souza', data_nascimento: '2012-04-09', cpf: CPF1 },
      { nome: 'João Lima', data_nascimento: null, cpf: null },
    ]);
    const acoes = (await query("SELECT acao, entidade FROM log_auditoria WHERE acao = 'importar'")).rows;
    expect(acoes).toEqual([{ acao: 'importar', entidade: 'importacao_csv' }]);
  });

  test('uma linha inválida: nada é gravado, erro aponta a linha certa e o histórico fica "falhou"', async () => {
    const csv = `nome;cpf\nAna;${CPF1}\nBeto;123.456.789-00\nCarla;${CPF2}\n`;
    const res = await enviarFormulario('admin', 'beneficiarios', csv);
    expect(res.status).toBe(400);
    expect(res.body.erro.campos).toEqual({ 'linha_3.cpf': 'CPF inválido' });
    expect(await contar('beneficiario')).toBe(0);
    const { rows } = await query('SELECT status, linhas_importadas FROM importacao_csv');
    expect(rows).toEqual([{ status: 'falhou', linhas_importadas: 0 }]);
  });

  test('CPF repetido dentro do arquivo é erro da segunda linha', async () => {
    const res = await enviarFormulario('admin', 'beneficiarios', `nome;cpf\nAna;${CPF1}\nBia;${CPF1}`);
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.erro.campos)).toEqual(['linha_3.cpf']);
  });

  test('prévia: não grava, mascara CPF para o supervisor e lista os erros', async () => {
    const csv = `nome;cpf\nAna;${CPF1}\n;${CPF2}\n`;
    const res = await enviarFormulario('supervisor', 'beneficiarios', csv, { previa: true });
    expect(res.status).toBe(200);
    expect(res.body.dados).toMatchObject({ total_linhas: 2, valido: false, total_erros: 1, cabecalho: ['nome', 'cpf'] });
    expect(res.body.dados.linhas_previa[0].valores.cpf).toMatch(/^\*\*\*\./);
    expect(res.body.dados.erros).toEqual([{ linha: 3, campos: { nome: 'obrigatório' } }]);
    expect(await contar('beneficiario')).toBe(0);
    expect(await contar('importacao_csv')).toBe(0);
  });

  test('coluna desconhecida ou obrigatória ausente → 400 sem processar', async () => {
    const desconhecida = await enviarFormulario('admin', 'beneficiarios', 'nome;apelido\nAna;Aninha');
    expect(desconhecida.body.erro.campos.colunas).toMatch(/apelido/);
    const semNome = await enviarFormulario('admin', 'beneficiarios', 'cpf\n123');
    expect(semNome.body.erro.campos.obrigatorias).toMatch(/nome/);
  });

  test('sem arquivo → 400; arquivo acima de 10 MB → 413', async () => {
    const semArquivo = await como('admin', request(app).post('/api/importar-csv')).field('tabela', 'beneficiarios');
    expect(semArquivo.status).toBe(400);
    const grande = Buffer.alloc(10 * 1024 * 1024 + 1, 'a');
    const res = await enviarFormulario('admin', 'beneficiarios', grande);
    expect(res.status).toBe(413);
    expect(res.body.erro.codigo).toBe('CORPO_MUITO_GRANDE');
  });

  test('arquivo em Latin-1 (Excel) é lido certo', async () => {
    const res = await enviarFormulario('admin', 'beneficiarios', Buffer.from('nome\nJosé Conceição\n', 'latin1'));
    expect(res.status).toBe(201);
    expect((await query('SELECT nome FROM beneficiario')).rows[0].nome).toBe('José Conceição');
  });
});

describe('POST /api/importar-csv em outros destinos', () => {
  test('refeições: unidade pelo nome, data dd/mm/aaaa e decimal com vírgula; responsável = quem importa', async () => {
    const csv = 'unidade,data,tipo_refeicao,quantidade_servida,desperdicio_kg\n"unidade centro",10/03/2026,almoco,120,"3,5"';
    const res = await enviarFormulario('supervisor', 'refeicao', csv);
    expect(res.status).toBe(201);
    const { rows } = await query('SELECT unidade_id, responsavel_id, data, desperdicio_kg FROM refeicao');
    expect(rows).toEqual([{ unidade_id: centro.id, responsavel_id: u.supervisor.id, data: '2026-03-10', desperdicio_kg: '3.50' }]);
  });

  test('refeição repetida no arquivo → erro da linha; unidade inexistente → erro da linha', async () => {
    const csv = 'unidade;data;tipo_refeicao;quantidade_servida\n'
      + 'Unidade Centro;2026-03-10;almoco;10\nUnidade Centro;2026-03-10;almoco;20\nNada;2026-03-10;jantar;5';
    const res = await enviarFormulario('admin', 'refeicao', csv, { previa: true });
    expect(res.status).toBe(200);
    expect(res.body.dados.erros.map((e) => e.linha)).toEqual([3, 4]);
    expect(res.body.dados.erros[1].campos).toEqual({ unidade: 'unidade não encontrada' });
    expect(await contar('refeicao')).toBe(0);
  });

  test('frequência: uma linha = um registro, beneficiário pelo CPF', async () => {
    const projeto = await criarProjeto({ unidade_id: centro.id, responsavel_id: u.admin.id });
    const atividade = await criarAtividade({ projeto_id: projeto.id, data: '2026-03-10' });
    const ana = await criarBeneficiario({ nome: 'Ana', cpf: CPF1 });
    const bia = await criarBeneficiario({ nome: 'Bia', cpf: CPF2 });
    for (const b of [ana, bia]) {
      await query(
        'INSERT INTO beneficiario_projeto (beneficiario_id, projeto_id, data_entrada) VALUES ($1, $2, $3)',
        [b.id, projeto.id, '2026-01-01'],
      );
    }
    const csv = `atividade_id;beneficiario_cpf;status;justificativa\n${atividade.id};${CPF1};presente;\n`
      + `${atividade.id};${CPF2};falta_justificada;Atestado`;
    const res = await enviarFormulario('supervisor', 'frequencia', csv);
    expect(res.status).toBe(201);
    expect(res.body.dados.linhas_importadas).toBe(2);
    const { rows } = await query('SELECT beneficiario_id, status, registrado_por FROM frequencia ORDER BY beneficiario_id');
    expect(rows).toEqual([
      { beneficiario_id: ana.id, status: 'presente', registrado_por: u.supervisor.id },
      { beneficiario_id: bia.id, status: 'falta_justificada', registrado_por: u.supervisor.id },
    ]);
  });

  test('frequência: erro do lote aparece com o nome da coluna (sem "registros[0].")', async () => {
    const projeto = await criarProjeto({ unidade_id: centro.id, responsavel_id: u.admin.id });
    const atividade = await criarAtividade({ projeto_id: projeto.id, data: '2026-03-10' });
    await criarBeneficiario({ nome: 'Ana', cpf: CPF1 });
    const csv = `atividade_id;beneficiario_cpf;status\n${atividade.id};${CPF1};falta_justificada`;
    const res = await enviarFormulario('admin', 'frequencia', csv, { previa: true });
    expect(res.body.dados.erros[0].campos).toEqual({ justificativa: 'obrigatória para falta_justificada' });
  });

  test('projetos: unidade pelo nome e responsável pelo e-mail', async () => {
    const csv = `codigo;nome;unidade;responsavel_email;data_inicio\nprj-9;Horta;Unidade Centro;${u.operador.email};2026-02-01`;
    const res = await enviarFormulario('admin', 'projetos', csv);
    expect(res.status).toBe(201);
    const { rows } = await query('SELECT codigo, unidade_id, responsavel_id, status FROM projeto');
    expect(rows).toEqual([{ codigo: 'PRJ-9', unidade_id: centro.id, responsavel_id: u.operador.id, status: 'pendente' }]);
  });

  test('voluntários e patrimônio', async () => {
    expect((await enviarFormulario('admin', 'voluntario', 'nome;email\nCarlos;carlos@teste.local')).status).toBe(201);
    const bem = await enviarFormulario('admin', 'patrimonio', 'codigo;nome;estado_conservacao;unidade\npat-1;Mesa;bom;Unidade Centro');
    expect(bem.status).toBe(201);
    expect((await query('SELECT codigo, situacao FROM patrimonio')).rows).toEqual([{ codigo: 'PAT-1', situacao: 'em_uso' }]);
  });

  test('GET /api/importacao lista o histórico (mais recente primeiro), com filtro de status', async () => {
    await enviarFormulario('admin', 'beneficiario', 'nome\nAna', { nome: 'a.csv' });
    await enviarFormulario('admin', 'beneficiario', 'nome\n', { nome: 'vazio.csv' });
    await enviarFormulario('admin', 'beneficiario', 'nome;cpf\nBia;1', { nome: 'b.csv' });
    const res = await como('supervisor', request(app).get('/api/importacao'));
    expect(res.body.dados.map((i) => [i.nome_arquivo, i.status])).toEqual([['b.csv', 'falhou'], ['a.csv', 'concluida']]);
    expect(res.body.paginacao.total).toBe(2);
    const falhas = await como('supervisor', request(app).get('/api/importacao?status=falhou'));
    expect(falhas.body.dados).toHaveLength(1);
  });
});
