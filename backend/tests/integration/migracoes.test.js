// Confere o que as migrations 002–018 garantem no banco (restrições que não dependem do código).
const { query, encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { criarUsuario, criarUnidade, criarProjeto, criarBeneficiario, criarEspaco } = require('../helpers/fabricas');

beforeEach(limparBanco);
afterAll(encerrar);

test('002: os quatro perfis existem e sobrevivem à limpeza dos testes', async () => {
  const { rows } = await query('SELECT nome FROM perfil ORDER BY id');
  expect(rows.map((r) => r.nome)).toEqual(expect.arrayContaining(['admin', 'supervisor', 'operador', 'visualizador']));
});

test('003: usuário nasce ativo e só aceita ativo, inativo, pendente', async () => {
  const usuario = await criarUsuario();
  expect(usuario.status).toBe('ativo');
  await expect(query("UPDATE usuario SET status = 'bloqueado' WHERE id = $1", [usuario.id])).rejects.toMatchObject({ code: '23514' });
  await expect(query("UPDATE usuario SET status = 'pendente' WHERE id = $1", [usuario.id])).resolves.toBeDefined();
});

test('004: tabela de sessão no formato do connect-pg-simple', async () => {
  const { rows } = await query(
    "SELECT column_name FROM information_schema.columns WHERE table_name = 'sessao' ORDER BY ordinal_position",
  );
  expect(rows.map((r) => r.column_name)).toEqual(['sid', 'sess', 'expire']);
});

test('005: unidade nasce ativa e só aceita ativa, em_manutencao, inativa', async () => {
  const { rows } = await query("INSERT INTO unidade (nome) VALUES ('Nova') RETURNING status");
  expect(rows[0].status).toBe('ativa');
  const unidade = await criarUnidade();
  await expect(query("UPDATE unidade SET status = 'fechada' WHERE id = $1", [unidade.id])).rejects.toMatchObject({ code: '23514' });
});

test('006: no máximo um vínculo ativo por par; saída depois da entrada; sair e voltar guarda os dois períodos', async () => {
  const projeto = await criarProjeto();
  const beneficiario = await criarBeneficiario();
  const vincular = (entrada, saida = null) => query(
    'INSERT INTO beneficiario_projeto (beneficiario_id, projeto_id, data_entrada, data_saida) VALUES ($1, $2, $3, $4)',
    [beneficiario.id, projeto.id, entrada, saida],
  );
  await expect(vincular('2026-03-01', '2026-02-01')).rejects.toMatchObject({ code: '23514' });
  await vincular('2026-01-01', '2026-02-28'); // primeiro período, encerrado
  await vincular('2026-04-01'); // voltou: segundo período, ativo
  await expect(vincular('2026-05-01')).rejects.toMatchObject({ code: '23505' }); // dois ativos: não
  const { rows } = await query('SELECT count(*)::int AS total FROM beneficiario_projeto');
  expect(rows[0].total).toBe(2);
});

test('007: beneficiário recebe a data de cadastro automaticamente', async () => {
  const beneficiario = await criarBeneficiario();
  expect(beneficiario.criado_em).toBeInstanceOf(Date);
});

test('011: utilização nasce confirmada e só aceita confirmada, realizada, cancelada; espaço com tipo e situação fixos', async () => {
  const espaco = await criarEspaco();
  const usuario = await criarUsuario();
  const { rows } = await query(
    "INSERT INTO utilizacao_espaco (espaco_id, responsavel_id, data, hora_inicio) VALUES ($1, $2, '2026-03-01', '08:00') RETURNING status",
    [espaco.id, usuario.id],
  );
  expect(rows[0].status).toBe('confirmada');
  await expect(query("UPDATE utilizacao_espaco SET status = 'pendente'")).rejects.toMatchObject({ code: '23514' });
  await expect(query("UPDATE espaco SET tipo = 'garagem' WHERE id = $1", [espaco.id])).rejects.toMatchObject({ code: '23514' });
  await expect(query("UPDATE espaco SET situacao = 'ocupado' WHERE id = $1", [espaco.id])).rejects.toMatchObject({ code: '23514' });
});

test('012: os 14 índices da P11 existem', async () => {
  const { rows } = await query("SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname LIKE '%\_idx'");
  const nomes = rows.map((r) => r.indexname);
  expect(nomes).toEqual(expect.arrayContaining([
    'atendimento_data_idx', 'atendimento_beneficiario_idx', 'atendimento_unidade_data_idx', 'frequencia_beneficiario_idx',
    'atividade_projeto_data_idx', 'movimentacao_patrimonio_bem_data_idx', 'patrimonio_unidade_situacao_idx', 'projeto_unidade_status_idx',
    'visita_unidade_data_idx', 'refeicao_unidade_data_idx', 'utilizacao_espaco_espaco_data_idx', 'participacao_voluntario_atividade_idx',
    'log_auditoria_entidade_idx', 'log_auditoria_data_hora_idx',
  ]));
});

test('017: patrimônio ganha data de cadastro automática', async () => {
  const unidade = await criarUnidade();
  const { rows } = await query(
    "INSERT INTO patrimonio (unidade_id, codigo, nome, estado_conservacao, situacao) VALUES ($1, 'X-1', 'Mesa', 'bom', 'em_uso') RETURNING criado_em",
    [unidade.id],
  );
  expect(rows[0].criado_em).toBeInstanceOf(Date);
});

test('018: produção opcional, maior que 0 e nunca menor que o desperdício', async () => {
  const unidade = await criarUnidade();
  const usuario = await criarUsuario();
  const inserir = (producao, desperdicio, tipo) => query(
    `INSERT INTO refeicao (unidade_id, responsavel_id, data, tipo_refeicao, quantidade_servida, producao_kg, desperdicio_kg)
     VALUES ($1, $2, '2026-03-10', $3, 10, $4, $5)`,
    [unidade.id, usuario.id, tipo, producao, desperdicio],
  );
  await expect(inserir(null, 2, 'almoco')).resolves.toBeDefined();
  await expect(inserir(0, null, 'jantar')).rejects.toMatchObject({ code: '23514' });
  await expect(inserir(5, 6, 'lanche')).rejects.toMatchObject({ code: '23514' });
  await expect(inserir(5, 5, 'cafe_da_manha')).resolves.toBeDefined();
});

test('013: restrições CHECK de status, situação e tipo protegem o banco direto', async () => {
  const projeto = await criarProjeto();
  await expect(query("UPDATE projeto SET status = 'arquivado' WHERE id = $1", [projeto.id])).rejects.toMatchObject({ code: '23514' });

  const unidade = await criarUnidade();
  await expect(
    query("INSERT INTO patrimonio (unidade_id, codigo, nome, estado_conservacao, situacao) VALUES ($1, 'P-9', 'Mesa', 'quebrado', 'em_uso')", [unidade.id]),
  ).rejects.toMatchObject({ code: '23514' });
  await expect(
    query("INSERT INTO voluntario (nome, situacao, data_cadastro) VALUES ('Teste', 'pendente', '2026-03-01')"),
  ).rejects.toMatchObject({ code: '23514' });
});

test('014 e 015: colunas booleanas legadas usuario.ativo e unidade.ativa foram removidas', async () => {
  const { rows } = await query(
    `SELECT table_name, column_name
       FROM information_schema.columns
      WHERE table_schema = 'public'
        AND ((table_name = 'usuario' AND column_name = 'ativo')
          OR (table_name = 'unidade' AND column_name = 'ativa'))`,
  );
  expect(rows).toEqual([]);
});

test('020: índices adicionais de performance e unicidade existem', async () => {
  const { rows } = await query("SELECT indexname FROM pg_indexes WHERE schemaname = 'public'");
  const nomes = rows.map((r) => r.indexname);
  expect(nomes).toEqual(expect.arrayContaining([
    'recuperacao_senha_token_hash_idx',
    'recuperacao_senha_usuario_idx',
    'sessao_usuario_id_idx',
    'participacao_voluntario_voluntario_data_idx',
    'beneficiario_projeto_beneficiario_entrada_idx',
    'historico_projeto_projeto_data_idx',
    'refeicao_unidade_data_tipo_unico',
    'espaco_unidade_nome_unico',
    'participacao_voluntario_par_unico',
    'unidade_nome_lower_unico',
    'categoria_nome_lower_unico',
    'projeto_codigo_upper_unico',
    'usuario_email_lower_unico',
  ]));
});
