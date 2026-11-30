// Registros que aparecem nos protótipos das telas (Usuários, Visitas, Unidades, Início, Atendimentos, Frequência,
// Beneficiário, Voluntários, Espaços, Refeições e Patrimônio). Assim as telas mostram, vindo do banco, as mesmas
// pessoas, tabelas e linhas do design. Os totais grandes dos cards não são inventados: são as contagens do banco.
// Pode rodar várias vezes: o que já existe não é duplicado.
// Chamado pelo `npm run popular` (scripts/popular.js), depois dos dados de exemplo.
const { nodeEnv } = require('../src/config/env');
const { comTransacao } = require('../src/config/database');
const { gerarHash } = require('../src/utils/senha');
const { completarCpf } = require('../src/utils/cpf');

// Tela Usuários (lista). ultimo_acesso null = nunca entrou ("—" na tela).
const USUARIOS_TELA = [
  { nome: 'João Silva', email: 'joao.silva@empresa.com', perfil: 'admin', status: 'ativo', criado: '2026-03-15', acesso: '2026-10-24 09:12' },
  { nome: 'Maria Alves', email: 'maria.alves@empresa.com', perfil: 'operador', status: 'ativo', criado: '2026-05-02', acesso: '2026-10-23 14:30' },
  { nome: 'Carlos Souza', email: 'carlos.souza@empresa.com', perfil: 'supervisor', status: 'inativo', criado: '2026-01-10', acesso: null },
  { nome: 'Ana Ferreira', email: 'ana.ferreira@empresa.com', perfil: 'visualizador', status: 'ativo', criado: '2026-07-22', acesso: '2026-10-21 08:45' },
  { nome: 'Rafael Lima', email: 'rafael.lima@empresa.com', perfil: 'operador', status: 'pendente', criado: '2026-10-01', acesso: null },
  // Responsáveis das visitas do Dashboard Visitas
  { nome: 'Maria Silva', email: 'maria.silva@empresa.com', perfil: 'operador', status: 'ativo', criado: '2026-02-03', acesso: '2026-10-20 10:00' },
  { nome: 'João Pereira', email: 'joao.pereira@empresa.com', perfil: 'operador', status: 'ativo', criado: '2026-02-03', acesso: '2026-10-18 16:20' },
  { nome: 'Ana Alves', email: 'ana.alves@empresa.com', perfil: 'operador', status: 'ativo', criado: '2026-03-01', acesso: '2026-10-15 11:05' },
  { nome: 'Eduardo Lima', email: 'eduardo.lima@empresa.com', perfil: 'operador', status: 'ativo', criado: '2026-04-11', acesso: '2026-10-22 09:40' },
  { nome: 'Alice Marques', email: 'alice.marques@empresa.com', perfil: 'operador', status: 'ativo', criado: '2026-05-20', acesso: '2026-10-19 13:15' },
  // Responsáveis das movimentações do Dashboard Unidades (só o admin altera unidades)
  { nome: 'Maria Oliveira', email: 'maria.oliveira@empresa.com', perfil: 'admin', status: 'ativo', criado: '2026-01-20', acesso: '2026-10-28 10:02' },
  { nome: 'Ana Souza', email: 'ana.souza@empresa.com', perfil: 'admin', status: 'ativo', criado: '2026-02-14', acesso: '2026-10-20 15:30' },
];

// Dashboard Unidades: 12 unidades (10 ativas, 1 em manutenção, 1 inativa). As datas de cadastro desenham a curva
// "Evolução de unidades": 9 até maio, 10 em junho e julho, 11 em agosto e setembro, 12 em outubro.
const UNIDADES_TELA = [
  { nome: 'Unidade Centro', endereco: 'Rua São Pedro, 120 — Centro', status: 'ativa', criado: '2026-01-05' },
  { nome: 'Unidade Norte', endereco: 'Av. Leão Sampaio, 890 — Triângulo', status: 'em_manutencao', criado: '2026-01-05' },
  { nome: 'Unidade Leste', endereco: 'Rua Santa Luzia, 310 — Santa Tereza', status: 'ativa', criado: '2026-01-19' },
  { nome: 'Unidade Oeste', endereco: 'Rua do Cruzeiro, 75 — Salesianos', status: 'ativa', criado: '2026-02-09' },
  { nome: 'Unidade Triângulo', endereco: 'Rua José Marrocos, 44 — Triângulo', status: 'ativa', criado: '2026-02-23' },
  { nome: 'Unidade Pirajá', endereco: 'Rua Pirajá, 512 — Pirajá', status: 'inativa', criado: '2026-03-10' },
  { nome: 'Unidade Franciscanos', endereco: 'Rua dos Franciscanos, 18 — Franciscanos', status: 'ativa', criado: '2026-03-30' },
  { nome: 'Unidade Tiradentes', endereco: 'Av. Tiradentes, 1020 — Tiradentes', status: 'ativa', criado: '2026-04-21' },
  { nome: 'Unidade São Miguel', endereco: 'Rua São Miguel, 67 — São Miguel', status: 'ativa', criado: '2026-05-12' },
  { nome: 'Unidade Lagoa Seca', endereco: 'Rua da Lagoa, 230 — Lagoa Seca', status: 'ativa', criado: '2026-06-16' },
  { nome: 'Unidade Romeirão', endereco: 'Rua Padre Cícero, 300 — Romeirão', status: 'ativa', criado: '2026-08-04' },
  { nome: 'Unidade Sul', endereco: 'Rua Padre Cícero, 45 — Romeirão', status: 'ativa', criado: '2026-10-20 11:00' },
];

// "Últimas movimentações" do Dashboard Unidades = o histórico de alterações (log_auditoria) das unidades.
const MOVIMENTACOES_TELA = [
  {
    unidade: 'Unidade Centro', acao: 'editar', responsavel: 'maria.oliveira@empresa.com', quando: '2026-10-28 10:05',
    detalhes: { antes: { endereco: 'Rua São Pedro, 100 — Centro' }, depois: { endereco: 'Rua São Pedro, 120 — Centro' } },
  },
  {
    unidade: 'Unidade Norte', acao: 'alterar_status', responsavel: 'joao.silva@empresa.com', quando: '2026-10-14 08:30',
    detalhes: { antes: { status: 'ativa' }, depois: { status: 'em_manutencao' } },
  },
  {
    unidade: 'Unidade Sul', acao: 'criar', responsavel: 'ana.souza@empresa.com', quando: '2026-10-20 11:00',
    detalhes: { depois: { nome: 'Unidade Sul', endereco: 'Rua Padre Cícero, 45 — Romeirão', status: 'ativa' } },
  },
];

// Dashboard Visitas (tabela). O banco guarda uma data por visita (a de início do "Período" do protótipo) e o status
// da visita: "Concluído" = realizada; "Em andamento" e "Pendente" = agendada.
const VISITAS_TELA = [
  { visitado: 'Família Silva', responsavel: 'maria.silva@empresa.com', data: '2026-03-01', tipo: 'domiciliar', status: 'agendada', finalidade: 'Acompanhamento familiar' },
  { visitado: 'Escola Municipal Sol', responsavel: 'joao.pereira@empresa.com', data: '2026-04-15', tipo: 'institucional', status: 'agendada', finalidade: 'Parceria para o reforço escolar' },
  { visitado: 'Família Alves', responsavel: 'ana.alves@empresa.com', data: '2026-05-10', tipo: 'domiciliar', status: 'realizada', finalidade: 'Acompanhamento familiar', resultado: 'Família orientada e encaminhada ao CRAS.' },
  { visitado: 'Centro Comunitário Esperança', responsavel: 'eduardo.lima@empresa.com', data: '2026-06-01', tipo: 'institucional', status: 'agendada', finalidade: 'Articulação de oficinas no bairro' },
  { visitado: 'UBS Vila Nova', responsavel: 'alice.marques@empresa.com', data: '2026-07-15', tipo: 'tecnica', status: 'realizada', finalidade: 'Campanha de vacinação', resultado: 'Calendário de vacinação combinado com a UBS.' },
];

/** Grava tudo numa transação. Devolve quantos registros novos entraram de cada tipo. */
async function popularDadosTelas({ senha }) {
  if (!['development', 'test'].includes(nodeEnv)) {
    throw new Error(`Este script só pode rodar em development ou test (atual: ${nodeEnv}).`);
  }
  const hash = await gerarHash(senha);
  return comTransacao(async (c) => {
    const novos = { usuarios: 0, unidades: 0, visitas: 0, movimentacoes: 0 };

    const idsUsuarios = {};
    for (const u of USUARIOS_TELA) {
      const { rows } = await c.query(
        `INSERT INTO usuario (perfil_id, nome, email, senha_hash, status, criado_em, ultimo_acesso)
         SELECT id, $2, $3, $4, $5, $6, $7 FROM perfil WHERE nome = $1
         ON CONFLICT (email) DO NOTHING RETURNING id`,
        [u.perfil, u.nome, u.email, hash, u.status, u.criado, u.acesso],
      );
      if (rows.length) novos.usuarios += 1;
      idsUsuarios[u.email] = rows.length ? rows[0].id
        : (await c.query('SELECT id FROM usuario WHERE email = $1', [u.email])).rows[0].id;
    }

    // Unidades: cria as que faltam; nas que já existem (Centro, Norte e Sul dos dados de exemplo) acerta
    // endereço, status e data de cadastro para baterem com o protótipo.
    const idsUnidades = {};
    for (const un of UNIDADES_TELA) {
      const { rows } = await c.query(
        `INSERT INTO unidade (nome, endereco, status, criado_em) VALUES ($1, $2, $3, $4)
         ON CONFLICT (nome) DO UPDATE SET endereco = EXCLUDED.endereco, status = EXCLUDED.status, criado_em = EXCLUDED.criado_em
         RETURNING id, (xmax = 0) AS criada`,
        [un.nome, un.endereco, un.status, un.criado],
      );
      if (rows[0].criada) novos.unidades += 1;
      idsUnidades[un.nome] = rows[0].id;
    }

    for (const m of MOVIMENTACOES_TELA) {
      const entidadeId = idsUnidades[m.unidade];
      const { rows } = await c.query(
        `SELECT 1 FROM log_auditoria WHERE entidade = 'unidade' AND entidade_id = $1 AND acao = $2 AND data_hora = $3`,
        [entidadeId, m.acao, m.quando],
      );
      if (rows.length) continue;
      await c.query(
        `INSERT INTO log_auditoria (usuario_id, acao, entidade, entidade_id, detalhes, data_hora)
         VALUES ($1, $2, 'unidade', $3, $4, $5)`,
        [idsUsuarios[m.responsavel], m.acao, entidadeId, JSON.stringify(m.detalhes), m.quando],
      );
      novos.movimentacoes += 1;
    }

    const centro = idsUnidades['Unidade Centro'];
    for (const v of VISITAS_TELA) {
      const { rows } = await c.query('SELECT 1 FROM visita WHERE visitado = $1 AND data = $2', [v.visitado, v.data]);
      if (rows.length) continue;
      await c.query(
        `INSERT INTO visita (unidade_id, responsavel_id, data, tipo, status, visitado, finalidade, resultado)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [centro, idsUsuarios[v.responsavel], v.data, v.tipo, v.status, v.visitado, v.finalidade, v.resultado || null],
      );
      novos.visitas += 1;
    }

    Object.assign(novos, await popularModulos(c, idsUsuarios, idsUnidades));
    return novos;
  });
}

// ---------------------------------------------------------------------------------------------
// Protótipos de Início, Atendimentos, Frequência, Beneficiário, Voluntários e Espaços (Group 142, 143, 146, 147)

// "Projeto A/B/C" aparecem nas tabelas de Atendimentos, Frequência e Beneficiário; os outros, na tabela do Início.
// Datas dos protótipos com ano trocado (ex.: fim 30/08/2025 para início 15/04/2026) foram acertadas para 2026.
const PROJETOS_TELA = [
  { codigo: 'PRJ-A', nome: 'Projeto A', unidade: 'Unidade Centro', responsavel: 'maria.silva@empresa.com', inicio: '2025-09-01', fim: '2026-12-31', status: 'em_andamento', categoria: 'Assistência Social' },
  { codigo: 'PRJ-B', nome: 'Projeto B', unidade: 'Unidade Norte', responsavel: 'joao.pereira@empresa.com', inicio: '2025-09-01', fim: '2026-12-31', status: 'em_andamento', categoria: 'Saúde' },
  { codigo: 'PRJ-C', nome: 'Projeto C', unidade: 'Unidade Sul', responsavel: 'ana.alves@empresa.com', inicio: '2025-09-01', fim: '2026-12-31', status: 'em_andamento', categoria: 'Educação' },
  { codigo: 'PRJ-INCLUSAO', nome: 'Projeto de inclusão social', unidade: 'Unidade Centro', responsavel: 'maria.silva@empresa.com', inicio: '2026-03-01', fim: '2026-06-30', status: 'em_andamento', categoria: 'Assistência Social' },
  { codigo: 'PRJ-SAUDE-COM', nome: 'Campanha de Saúde Comunitária', unidade: 'Unidade Norte', responsavel: 'joao.pereira@empresa.com', inicio: '2026-04-15', fim: '2026-08-30', status: 'pendente', categoria: 'Saúde' },
  { codigo: 'PRJ-EDUCACIONAL', nome: 'Ação Educacional', unidade: 'Unidade Sul', responsavel: 'ana.alves@empresa.com', inicio: '2026-05-10', fim: '2026-09-20', status: 'concluido', categoria: 'Educação' },
  { codigo: 'PRJ-JOVEM', nome: 'Projeto Jovem Aprendiz', unidade: 'Unidade Centro', responsavel: 'eduardo.lima@empresa.com', inicio: '2026-06-01', fim: '2026-11-30', status: 'em_andamento', categoria: 'Educação' },
];

// Beneficiários das tabelas de Atendimentos e de Beneficiário. Os CPFs do protótipo (555.555.555-55, 000.000.000-00)
// são inválidos; aqui são gerados pela regra dos dígitos verificadores.
const BENEFICIARIOS_TELA = [
  { nome: 'Maria Silva', cpf9: '418362957', nascimento: '1988-03-12', projeto: 'PRJ-A', ativo: true },
  { nome: 'João Pereira', cpf9: '527194806', nascimento: '2010-07-25', projeto: 'PRJ-B', ativo: true },
  { nome: 'Ana Alves', cpf9: '639501284', nascimento: '2001-11-02', projeto: 'PRJ-C', ativo: true },
  { nome: 'Maria da Silva', cpf9: '555123987', nascimento: '1975-05-30', projeto: 'PRJ-A', ativo: false },
  { nome: 'João Gomes', cpf9: '222481736', nascimento: '2014-02-18', projeto: 'PRJ-B', ativo: true },
  { nome: 'Luisa Arrais', cpf9: '310927465', nascimento: '1996-09-09', projeto: 'PRJ-C', ativo: true },
];

// Tabela "Últimos Atendimentos" (Data, Beneficiário, Projeto, Status), com as datas do protótipo.
const ATENDIMENTOS_TELA = [
  { beneficiario: 'Maria Silva', projeto: 'PRJ-A', data: '2025-11-20', situacao: 'em_andamento', tipo: 'social' },
  { beneficiario: 'João Pereira', projeto: 'PRJ-B', data: '2025-11-18', situacao: 'pendente', tipo: 'saude' },
  { beneficiario: 'Ana Alves', projeto: 'PRJ-C', data: '2025-11-17', situacao: 'concluido', tipo: 'pedagogico' },
];

// Tabela de Frequência: Projeto A 100%, Projeto B 95% (19 de 20), Projeto C 80% (4 de 5). As outras pessoas da
// chamada são beneficiários ativos dos dados de exemplo, vinculados ao projeto para poderem estar na lista.
const CHAMADAS_TELA = [
  { projeto: 'PRJ-A', data: '2025-10-15', turno: 'manha', presentes: 4, faltas: 0 },
  { projeto: 'PRJ-B', data: '2025-10-14', turno: 'tarde', presentes: 19, faltas: 1 },
  { projeto: 'PRJ-C', data: '2025-10-13', turno: 'noite', presentes: 4, faltas: 1 },
];

// Tabela "Últimos voluntários cadastrados". A coluna "Unidades" do protótipo não tem campo no banco (decisão pendente).
const VOLUNTARIOS_TELA = [
  { nome: 'Lucas Pereira', area: 'Eventos', situacao: 'ativo', cadastro: '2026-10-28' },
  { nome: 'Júlia Mendes', area: 'Ações Sociais', situacao: 'ativo', cadastro: '2026-10-27' },
  { nome: 'Rodrigo Alves', area: 'Comunicação', situacao: 'em_validacao', cadastro: '2026-10-25' },
];

// Tabela "Últimas reservas dos espaços". Tipos do protótipo sem equivalente (sala de reunião, sala de aula) = 'sala'.
const ESPACOS_TELA = [
  { nome: 'Auditório Principal', tipo: 'auditorio', capacidade: 120 },
  { nome: 'Sala de Reunião 02', tipo: 'sala', capacidade: 12 },
  { nome: 'Sala de Aula 04', tipo: 'sala', capacidade: 30 },
];
const RESERVAS_TELA = [
  { espaco: 'Auditório Principal', data: '2026-10-28', inicio: '14:00', fim: '16:00', atividade: 'Reunião acadêmica', responsavel: 'joao.silva@empresa.com', status: 'confirmada' },
  { espaco: 'Sala de Reunião 02', data: '2026-10-26', inicio: '18:00', fim: '20:00', atividade: 'Planejamento de projeto', responsavel: 'maria.oliveira@empresa.com', status: 'realizada', participantes: 10 },
  { espaco: 'Sala de Aula 04', data: '2026-10-24', inicio: '14:00', fim: '17:00', atividade: 'Oficina de capacitação', responsavel: 'ana.souza@empresa.com', status: 'realizada', participantes: 22 },
];

// ---------------------------------------------------------------------------------------------
// Protótipos de Refeições e Patrimônio (Group 148). O Histórico não tem registros próprios: ele compara os
// indicadores calculados a partir dos outros módulos.

// Tabela "Últimos registros das refeições". Na Unidade Leste, que não tem refeições nos dados de exemplo
// (uma refeição por unidade, data e tipo). A 3ª linha do protótipo diz "PAT-213" na coluna Refeição: virou lanche.
// A coluna Status do protótipo não existe (refeição não tem status).
const REFEICOES_TELA = [
  { data: '2026-10-28', tipo: 'almoco', quantidade: 140, beneficiarios: 138, responsavel: 'joao.silva@empresa.com', producao: 63, desperdicio: 2 },
  { data: '2026-10-26', tipo: 'cafe_da_manha', quantidade: 82, beneficiarios: 80, responsavel: 'maria.oliveira@empresa.com', producao: 25, desperdicio: 0.8 },
  { data: '2026-10-24', tipo: 'lanche', quantidade: 118, beneficiarios: 116, responsavel: 'ana.souza@empresa.com', producao: 41.3, desperdicio: 1.3 },
];

// Tabela "Últimas movimentações dos patrimônios": um bem em manutenção, um transferido e um cadastrado.
const PATRIMONIOS_TELA = [
  { codigo: 'PAT-215', nome: 'Notebook Dell', categoria: 'Equipamentos de TI', estado: 'bom', aquisicao: '2025-08-12', criado: '2026-01-15 09:00' },
  { codigo: 'PAT-214', nome: 'Projetor Epson', categoria: 'Equip. Audiovisual', estado: 'bom', aquisicao: '2025-11-03', criado: '2026-01-15 09:00' },
  { codigo: 'PAT-213', nome: 'Mesa de Reunião', categoria: 'Mobiliário', estado: 'novo', aquisicao: null, criado: '2026-10-24 10:00', cadastrou: 'ana.souza@empresa.com' },
];
const MOVIMENTACOES_PATRIMONIO_TELA = [
  { codigo: 'PAT-215', tipo: 'manutencao', data: '2026-10-28', responsavel: 'joao.silva@empresa.com', motivo: 'Atualização e limpeza do sistema', situacao: 'em_manutencao' },
  { codigo: 'PAT-214', tipo: 'transferencia', data: '2026-10-26', responsavel: 'maria.oliveira@empresa.com', destino: 'Auditório Principal', situacao: 'em_uso' },
];

/** Refeições e patrimônio do Group 148 (dentro da transação de popularDadosTelas). Não duplica. */
async function popularRefeicoesPatrimonio(c, idsUsuarios, idsUnidades, idsEspacos) {
  const novos = { refeicoes: 0, patrimonios: 0, movimentacoes_patrimonio: 0 };
  const um = async (sql, valores) => (await c.query(sql, valores)).rows[0];

  const leste = idsUnidades['Unidade Leste'];
  for (const r of REFEICOES_TELA) {
    if (await um('SELECT 1 FROM refeicao WHERE unidade_id = $1 AND data = $2 AND tipo_refeicao = $3', [leste, r.data, r.tipo])) continue;
    await c.query(
      `INSERT INTO refeicao (unidade_id, responsavel_id, data, tipo_refeicao, quantidade_servida, beneficiarios_atendidos, desperdicio_kg, producao_kg)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [leste, idsUsuarios[r.responsavel], r.data, r.tipo, r.quantidade, r.beneficiarios, r.desperdicio, r.producao],
    );
    novos.refeicoes += 1;
  }

  // Bens que entraram sem passar pelo cadastro do sistema (dados de exemplo, ou antes da migration 017, que deu a
  // todos a data em que rodou) usam a data de aquisição como data de cadastro. Os cadastrados pela API têm o
  // registro 'criar' na auditoria e não mudam.
  await c.query(
    `UPDATE patrimonio b SET criado_em = b.data_aquisicao
      WHERE b.data_aquisicao IS NOT NULL AND b.criado_em::date > b.data_aquisicao
        AND NOT EXISTS (SELECT 1 FROM log_auditoria l WHERE l.entidade = 'patrimonio' AND l.entidade_id = b.id AND l.acao = 'criar')
        AND b.codigo NOT IN (${PATRIMONIOS_TELA.map((_, i) => `$${i + 1}`).join(', ')})`,
    PATRIMONIOS_TELA.map((p) => p.codigo),
  );

  const centro = idsUnidades['Unidade Centro'];
  const idsBens = {};
  for (const p of PATRIMONIOS_TELA) {
    const existente = await um('SELECT id FROM patrimonio WHERE codigo = $1', [p.codigo]);
    if (existente) { idsBens[p.codigo] = existente.id; continue; }
    const { id } = await um(
      `INSERT INTO patrimonio (codigo, nome, categoria, estado_conservacao, situacao, data_aquisicao, unidade_id, criado_em)
       VALUES ($1, $2, $3, $4, 'em_uso', $5, $6, $7) RETURNING id`,
      [p.codigo, p.nome, p.categoria, p.estado, p.aquisicao, centro, p.criado],
    );
    idsBens[p.codigo] = id;
    // Quem cadastrou aparece na tabela do dashboard (vem do log de auditoria).
    if (p.cadastrou) {
      await c.query(
        `INSERT INTO log_auditoria (usuario_id, acao, entidade, entidade_id, detalhes, data_hora)
         VALUES ($1, 'criar', 'patrimonio', $2, $3, $4)`,
        [idsUsuarios[p.cadastrou], id, JSON.stringify({ depois: { codigo: p.codigo, nome: p.nome } }), p.criado],
      );
    }
    novos.patrimonios += 1;
  }

  for (const m of MOVIMENTACOES_PATRIMONIO_TELA) {
    const bem = idsBens[m.codigo];
    if (await um('SELECT 1 FROM movimentacao_patrimonio WHERE patrimonio_id = $1 AND tipo = $2 AND data = $3', [bem, m.tipo, m.data])) continue;
    const destino = m.destino ? idsEspacos[m.destino] : null;
    await c.query(
      `INSERT INTO movimentacao_patrimonio (patrimonio_id, espaco_destino_id, usuario_id, tipo, data, motivo)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [bem, destino, idsUsuarios[m.responsavel], m.tipo, m.data, m.motivo || null],
    );
    await c.query(
      'UPDATE patrimonio SET situacao = $1, espaco_id = COALESCE($2, espaco_id) WHERE id = $3',
      [m.situacao, destino, bem],
    );
    novos.movimentacoes_patrimonio += 1;
  }

  return novos;
}

/** Grava os registros dos protótipos dos módulos (dentro da transação de popularDadosTelas). Não duplica. */
async function popularModulos(c, idsUsuarios, idsUnidades) {
  const novos = { projetos: 0, beneficiarios: 0, atendimentos: 0, chamadas: 0, voluntarios: 0, espacos: 0, reservas: 0 };
  const um = async (sql, valores) => (await c.query(sql, valores)).rows[0];

  const idsProjetos = {};
  for (const p of PROJETOS_TELA) {
    const existente = await um('SELECT id FROM projeto WHERE codigo = $1', [p.codigo]);
    if (existente) { idsProjetos[p.codigo] = existente.id; continue; }
    const { id } = await um(
      `INSERT INTO projeto (codigo, nome, descricao, unidade_id, responsavel_id, data_inicio, data_fim, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [p.codigo, p.nome, `Registro do protótipo das telas (${p.nome}).`, idsUnidades[p.unidade], idsUsuarios[p.responsavel], p.inicio, p.fim, p.status],
    );
    idsProjetos[p.codigo] = id;
    await c.query(
      `INSERT INTO projeto_categoria (projeto_id, categoria_id)
       SELECT $1, id FROM categoria WHERE nome = $2`,
      [id, p.categoria],
    );
    await c.query('INSERT INTO historico_projeto (projeto_id, usuario_id, descricao) VALUES ($1, $2, $3)', [id, idsUsuarios[p.responsavel], 'Projeto criado']);
    novos.projetos += 1;
  }

  const idsBeneficiarios = {};
  for (const b of BENEFICIARIOS_TELA) {
    const cpf = completarCpf(b.cpf9);
    let linha = await um('SELECT id FROM beneficiario WHERE cpf = $1', [cpf]);
    if (!linha) {
      linha = await um(
        'INSERT INTO beneficiario (nome, data_nascimento, cpf, ativo) VALUES ($1, $2, $3, $4) RETURNING id',
        [b.nome, b.nascimento, cpf, b.ativo],
      );
      novos.beneficiarios += 1;
    }
    idsBeneficiarios[b.nome] = linha.id;
    await vincular(c, linha.id, idsProjetos[b.projeto]);
  }

  for (const a of ATENDIMENTOS_TELA) {
    const beneficiario = idsBeneficiarios[a.beneficiario];
    if (await um('SELECT 1 FROM atendimento WHERE beneficiario_id = $1 AND data = $2', [beneficiario, a.data])) continue;
    const projeto = PROJETOS_TELA.find((p) => p.codigo === a.projeto);
    await c.query(
      `INSERT INTO atendimento (beneficiario_id, projeto_id, unidade_id, responsavel_id, data, tipo, situacao)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [beneficiario, idsProjetos[a.projeto], idsUnidades[projeto.unidade], idsUsuarios[projeto.responsavel], a.data, a.tipo, a.situacao],
    );
    novos.atendimentos += 1;
  }

  for (const ch of CHAMADAS_TELA) {
    const projetoId = idsProjetos[ch.projeto];
    const nomeAtividade = `Encontro ${ch.data.split('-').reverse().join('/')}`;
    if (await um('SELECT 1 FROM atividade WHERE projeto_id = $1 AND nome = $2', [projetoId, nomeAtividade])) continue;
    const responsavel = idsUsuarios[PROJETOS_TELA.find((p) => p.codigo === ch.projeto).responsavel];
    const { id: atividadeId } = await um(
      'INSERT INTO atividade (projeto_id, nome, data, turno, concluida) VALUES ($1, $2, $3, $4, true) RETURNING id',
      [projetoId, nomeAtividade, ch.data, ch.turno],
    );
    // Quem está na chamada: os beneficiários ativos do protótipo vinculados ao projeto e, para completar,
    // beneficiários ativos dos dados de exemplo (que passam a ter vínculo com o projeto).
    const total = ch.presentes + ch.faltas;
    const doPrototipo = BENEFICIARIOS_TELA.filter((b) => b.projeto === ch.projeto && b.ativo).map((b) => idsBeneficiarios[b.nome]);
    const { rows: extras } = await c.query(
      'SELECT id FROM beneficiario WHERE ativo AND NOT (id = ANY($1)) ORDER BY id LIMIT $2',
      [Object.values(idsBeneficiarios), Math.max(0, total - doPrototipo.length)],
    );
    const lista = [...doPrototipo, ...extras.map((e) => e.id)].slice(0, total);
    for (const [i, beneficiarioId] of lista.entries()) {
      await vincular(c, beneficiarioId, projetoId);
      await c.query(
        `INSERT INTO frequencia (atividade_id, beneficiario_id, registrado_por, status)
         VALUES ($1, $2, $3, $4) ON CONFLICT (atividade_id, beneficiario_id) DO NOTHING`,
        [atividadeId, beneficiarioId, responsavel, i < ch.presentes ? 'presente' : 'falta'],
      );
    }
    novos.chamadas += 1;
  }

  for (const v of VOLUNTARIOS_TELA) {
    if (await um('SELECT 1 FROM voluntario WHERE nome = $1', [v.nome])) continue;
    await c.query(
      'INSERT INTO voluntario (nome, area_atuacao, situacao, data_cadastro) VALUES ($1, $2, $3, $4)',
      [v.nome, v.area, v.situacao, v.cadastro],
    );
    novos.voluntarios += 1;
  }

  const centro = idsUnidades['Unidade Centro'];
  const idsEspacos = {};
  for (const e of ESPACOS_TELA) {
    let linha = await um('SELECT id FROM espaco WHERE unidade_id = $1 AND nome = $2', [centro, e.nome]);
    if (!linha) {
      linha = await um(
        "INSERT INTO espaco (unidade_id, nome, tipo, capacidade, situacao) VALUES ($1, $2, $3, $4, 'disponivel') RETURNING id",
        [centro, e.nome, e.tipo, e.capacidade],
      );
      novos.espacos += 1;
    }
    idsEspacos[e.nome] = linha.id;
  }
  for (const r of RESERVAS_TELA) {
    const espaco = idsEspacos[r.espaco];
    if (await um('SELECT 1 FROM utilizacao_espaco WHERE espaco_id = $1 AND data = $2 AND hora_inicio = $3', [espaco, r.data, r.inicio])) continue;
    await c.query(
      `INSERT INTO utilizacao_espaco (espaco_id, responsavel_id, data, hora_inicio, hora_fim, atividade, qtd_participantes, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [espaco, idsUsuarios[r.responsavel], r.data, r.inicio, r.fim, r.atividade, r.participantes || null, r.status],
    );
    novos.reservas += 1;
  }

  Object.assign(novos, await popularRefeicoesPatrimonio(c, idsUsuarios, idsUnidades, idsEspacos));
  return novos;
}

/** Vínculo ativo do beneficiário com o projeto desde o início do projeto, se ainda não existir. */
async function vincular(c, beneficiarioId, projetoId) {
  const { rows } = await c.query(
    'SELECT 1 FROM beneficiario_projeto WHERE beneficiario_id = $1 AND projeto_id = $2 AND data_saida IS NULL',
    [beneficiarioId, projetoId],
  );
  if (rows.length) return;
  await c.query(
    'INSERT INTO beneficiario_projeto (beneficiario_id, projeto_id, data_entrada) SELECT $1, $2, data_inicio FROM projeto WHERE id = $2',
    [beneficiarioId, projetoId],
  );
}

module.exports = {
  popularDadosTelas, USUARIOS_TELA, UNIDADES_TELA, VISITAS_TELA, MOVIMENTACOES_TELA,
  PROJETOS_TELA, BENEFICIARIOS_TELA, ATENDIMENTOS_TELA, CHAMADAS_TELA, VOLUNTARIOS_TELA, ESPACOS_TELA, RESERVAS_TELA,
  REFEICOES_TELA, PATRIMONIOS_TELA, MOVIMENTACOES_PATRIMONIO_TELA,
};
