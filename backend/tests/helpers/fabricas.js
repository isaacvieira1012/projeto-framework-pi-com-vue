// Fábricas de dados para os testes de integração. Dados sempre fictícios (nunca CPF ou nome real).
const { query } = require('../../src/config/database');

async function criarPerfil(nome = 'admin') {
  const { rows } = await query(
    `INSERT INTO perfil (nome) VALUES ($1)
     ON CONFLICT (nome) DO UPDATE SET nome = EXCLUDED.nome
     RETURNING *`,
    [nome],
  );
  return rows[0];
}

let sequenciaUsuario = 0;

async function criarUsuario({ perfil = 'admin', nome, email, status = 'ativo', senha_hash: senhaHash } = {}) {
  sequenciaUsuario += 1;
  const perfilCriado = await criarPerfil(perfil);
  const { rows } = await query(
    `INSERT INTO usuario (perfil_id, nome, email, senha_hash, status)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [
      perfilCriado.id,
      nome || `Usuário Teste ${sequenciaUsuario}`,
      email || `usuario${sequenciaUsuario}@teste.local`,
      senhaHash || 'hash-de-teste',
      status,
    ],
  );
  return rows[0];
}

let sequenciaGeral = 0;
function proximo() {
  sequenciaGeral += 1;
  return sequenciaGeral;
}

async function criarUnidade({ nome, status = 'ativa' } = {}) {
  const { rows } = await query(
    'INSERT INTO unidade (nome, endereco, status) VALUES ($1, $2, $3) RETURNING *',
    [nome || `Unidade Teste ${proximo()}`, 'Rua Fictícia, 100', status],
  );
  return rows[0];
}

async function criarCategoria(nome) {
  const { rows } = await query('INSERT INTO categoria (nome) VALUES ($1) RETURNING *', [nome || `Categoria ${proximo()}`]);
  return rows[0];
}

/** Cria um projeto direto no banco (sem passar pelo service), com unidade e responsável se não vierem. */
async function criarProjeto(campos = {}) {
  const unidadeId = campos.unidade_id || (await criarUnidade()).id;
  const responsavelId = campos.responsavel_id || (await criarUsuario()).id;
  const { rows } = await query(
    `INSERT INTO projeto (codigo, nome, unidade_id, responsavel_id, data_inicio, data_fim, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [
      campos.codigo || `PRJ-T${proximo()}`,
      campos.nome || 'Projeto de teste',
      unidadeId,
      responsavelId,
      campos.data_inicio || '2026-01-01',
      campos.data_fim === undefined ? '2026-12-31' : campos.data_fim,
      campos.status || 'em_andamento',
    ],
  );
  return rows[0];
}

/** Cria uma atividade direto no banco; cria o projeto se não vier `projeto_id`. */
async function criarAtividade(campos = {}) {
  const projetoId = campos.projeto_id || (await criarProjeto()).id;
  const { rows } = await query(
    'INSERT INTO atividade (projeto_id, nome, data, turno, concluida) VALUES ($1, $2, $3, $4, $5) RETURNING *',
    [projetoId, campos.nome || `Atividade ${proximo()}`, campos.data || '2026-03-10', campos.turno || null, campos.concluida || false],
  );
  return rows[0];
}

/** Beneficiário fictício. CPF só se informado (use CPFs gerados para teste, nunca reais). */
async function criarBeneficiario(campos = {}) {
  const { rows } = await query(
    'INSERT INTO beneficiario (nome, data_nascimento, cpf, contato, ativo) VALUES ($1, $2, $3, $4, $5) RETURNING *',
    [
      campos.nome || `Beneficiário ${proximo()}`,
      campos.data_nascimento || null,
      campos.cpf || null,
      campos.contato || null,
      campos.ativo === undefined ? true : campos.ativo,
    ],
  );
  return rows[0];
}

/** Atendimento direto no banco. Precisa de beneficiario_id, unidade_id e responsavel_id. */
async function criarAtendimento(campos) {
  const { rows } = await query(
    `INSERT INTO atendimento (beneficiario_id, projeto_id, unidade_id, responsavel_id, data, tipo, situacao, observacoes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [
      campos.beneficiario_id, campos.projeto_id || null, campos.unidade_id, campos.responsavel_id,
      campos.data || '2026-03-10', campos.tipo || 'social', campos.situacao || 'concluido', campos.observacoes || null,
    ],
  );
  return rows[0];
}

/** Registro de frequência direto no banco. Precisa de atividade_id, beneficiario_id e registrado_por. */
async function criarFrequencia(campos) {
  const { rows } = await query(
    `INSERT INTO frequencia (atividade_id, beneficiario_id, registrado_por, status, justificativa)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [campos.atividade_id, campos.beneficiario_id, campos.registrado_por, campos.status || 'presente', campos.justificativa || null],
  );
  return rows[0];
}

/** Espaço de uma unidade (a tabela existe desde a 001; o módulo `espacos` ainda não). */
async function criarEspaco(campos = {}) {
  const unidadeId = campos.unidade_id || (await criarUnidade()).id;
  const { rows } = await query(
    'INSERT INTO espaco (unidade_id, nome, tipo, capacidade, situacao) VALUES ($1, $2, $3, $4, $5) RETURNING *',
    [unidadeId, campos.nome || `Sala Teste ${proximo()}`, campos.tipo || 'sala', campos.capacidade || 20, campos.situacao || 'disponivel'],
  );
  return rows[0];
}

/** Bem do patrimônio direto no banco. */
async function criarBem(campos = {}) {
  const unidadeId = campos.unidade_id || (await criarUnidade()).id;
  const { rows } = await query(
    `INSERT INTO patrimonio (codigo, nome, categoria, estado_conservacao, situacao, data_aquisicao, unidade_id, espaco_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [
      campos.codigo || `PAT-${proximo()}`, campos.nome || 'Bem de teste', campos.categoria || null,
      campos.estado_conservacao || 'bom', campos.situacao || 'em_uso', campos.data_aquisicao || null,
      unidadeId, campos.espaco_id || null,
    ],
  );
  return rows[0];
}

/** Visita direto no banco. Precisa de unidade_id e responsavel_id. */
async function criarVisita(campos) {
  const { rows } = await query(
    `INSERT INTO visita (unidade_id, responsavel_id, data, tipo, status, visitado, finalidade, resultado)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [
      campos.unidade_id, campos.responsavel_id, campos.data || '2026-03-10', campos.tipo || 'domiciliar',
      campos.status || 'agendada', campos.visitado || `Família ${proximo()}`, campos.finalidade || 'Acompanhamento',
      campos.resultado || null,
    ],
  );
  return rows[0];
}

module.exports = {
  criarVisita,
  criarEspaco,
  criarBem,
  criarPerfil,
  criarUsuario,
  criarUnidade,
  criarCategoria,
  criarProjeto,
  criarAtividade,
  criarBeneficiario,
  criarAtendimento,
  criarFrequencia,
};
