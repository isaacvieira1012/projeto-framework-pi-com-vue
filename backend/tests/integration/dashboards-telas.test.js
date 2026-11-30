// Campos acrescentados aos dashboards para os protótipos das telas Atendimentos, Início, Espaços e Voluntários.
jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));

const request = require('supertest');
const app = require('../../src/app');
const { query, encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { comoPerfil } = require('../helpers/autenticacao');
const { dataDeHoje } = require('../../src/utils/validacao');
const {
  criarUsuario, criarUnidade, criarProjeto, criarBeneficiario, criarAtendimento, criarEspaco,
} = require('../helpers/fabricas');

let admin;
let unidade;
beforeEach(async () => {
  await limparBanco();
  admin = await criarUsuario({ perfil: 'admin', nome: 'Ana Admin' });
  unidade = await criarUnidade({ nome: 'Centro' });
});
afterAll(encerrar);

const ver = (url) => comoPerfil(request(app).get(url), 'admin', admin.id);
const kpis = (res) => Object.fromEntries(res.body.kpis.map((k) => [k.chave, k.valor]));
const grafico = (res, chave) => res.body.graficos.find((g) => g.chave === chave).series;
const MARCO = 'data_inicio=2026-03-01&data_fim=2026-03-31';

test('Atendimentos: cada situação em um card e o gráfico "Status dos atendimentos"', async () => {
  const b = await criarBeneficiario();
  for (const situacao of ['concluido', 'concluido', 'em_andamento', 'pendente', 'cancelado']) {
    await criarAtendimento({ beneficiario_id: b.id, unidade_id: unidade.id, responsavel_id: admin.id, data: '2026-03-10', situacao });
  }
  const res = await ver(`/api/dashboard/atendimentos?${MARCO}`);
  expect(kpis(res)).toMatchObject({
    total_atendimentos: 4, registrados: 5, concluidos: 2, em_andamento: 1, so_pendentes: 1, cancelados: 1, pendentes: 2,
  });
  expect(grafico(res, 'por_situacao')).toEqual([
    { rotulo: 'concluido', valor: 2 }, { rotulo: 'em_andamento', valor: 1 }, { rotulo: 'pendente', valor: 1 }, { rotulo: 'cancelado', valor: 1 },
  ]);
  const vazio = await ver('/api/dashboard/atendimentos?data_inicio=2020-01-01&data_fim=2020-01-31');
  expect(grafico(vazio, 'por_situacao')).toEqual([]);
});

test('Início: projetos em andamento, atendimentos por mês, categorias e tabela de projetos (iguais ao Institucional)', async () => {
  const b = await criarBeneficiario();
  await criarProjeto({ nome: 'Horta', unidade_id: unidade.id, responsavel_id: admin.id, status: 'em_andamento' });
  await criarAtendimento({ beneficiario_id: b.id, unidade_id: unidade.id, responsavel_id: admin.id, data: '2026-03-10' });
  const inicio = await ver(`/api/dashboard/inicio?${MARCO}`);
  const institucional = await ver(`/api/dashboard/institucional?${MARCO}`);
  expect(kpis(inicio).projetos_ativos).toBe(1);
  expect(grafico(inicio, 'atendimentos_por_mes')).toEqual(grafico(institucional, 'atendimentos_por_mes'));
  expect(grafico(inicio, 'projetos_por_categoria')).toEqual(grafico(institucional, 'projetos_por_categoria'));
  expect(inicio.body.tabela).toEqual(institucional.body.tabela);
  expect(inicio.body.tabela.linhas.map((l) => l.nome)).toEqual(['Horta']);
});

test('Espaços: total, reservados hoje, livres, inativos, espaços por tipo e taxa de ocupação', async () => {
  const sala = await criarEspaco({ unidade_id: unidade.id, nome: 'Sala 1', tipo: 'sala' });
  const auditorio = await criarEspaco({ unidade_id: unidade.id, nome: 'Auditório', tipo: 'auditorio' });
  await criarEspaco({ unidade_id: unidade.id, nome: 'Antiga', tipo: 'sala', situacao: 'inativo' });
  const reservar = (espaco, data, inicio, fim, status) => query(
    `INSERT INTO utilizacao_espaco (espaco_id, responsavel_id, data, hora_inicio, hora_fim, atividade, qtd_participantes, status)
     VALUES ($1, $2, $3, $4, $5, 'Teste', $6, $7)`,
    [espaco.id, admin.id, data, inicio, fim, status === 'realizada' ? 10 : null, status],
  );
  await reservar(sala, '2026-03-10', '08:00', '12:00', 'realizada');
  await reservar(auditorio, '2026-03-11', '09:00', '16:00', 'realizada');
  await reservar(sala, '2026-03-12', '08:00', '13:00', 'cancelada');
  await reservar(sala, dataDeHoje(), '14:00', '15:00', 'confirmada');

  const res = await ver(`/api/dashboard/espacos?${MARCO}`);
  expect(kpis(res)).toMatchObject({ total_espacos: 2, reservados_hoje: 1, livres_hoje: 1, inativos: 1, espacos_disponiveis: 2 });
  expect(grafico(res, 'espacos_por_tipo')).toEqual([{ rotulo: 'auditorio', valor: 1 }, { rotulo: 'sala', valor: 1 }]);
  // Março/2026: 22 dias úteis × 2 espaços × 10 h = 440 h; 4 h + 7 h reservadas (a cancelada não conta) = 0,025.
  expect(grafico(res, 'taxa_ocupacao_por_mes')).toEqual([{ rotulo: '2026-03', valor: 0.025 }]);
});

test('Voluntários: total, inativos e ativos no fim de cada mês, reconstruídos pelo histórico', async () => {
  const voluntario = async (nome, situacao, cadastro) => (await query(
    'INSERT INTO voluntario (nome, situacao, data_cadastro) VALUES ($1, $2, $3) RETURNING id', [nome, situacao, cadastro],
  )).rows[0].id;
  await voluntario('Sempre ativa', 'ativo', '2025-12-10');
  const saiu = await voluntario('Saiu em fevereiro', 'inativo', '2025-10-05');
  await voluntario('Em validação', 'em_validacao', '2026-03-02');
  await query(
    `INSERT INTO log_auditoria (usuario_id, acao, entidade, entidade_id, detalhes, data_hora)
     VALUES ($1, 'alterar_status', 'voluntario', $2, $3, '2026-02-15 10:00')`,
    [admin.id, saiu, JSON.stringify({ antes: { situacao: 'ativo' }, depois: { situacao: 'inativo' } })],
  );

  const res = await ver(`/api/dashboard/voluntarios?${MARCO}`);
  expect(kpis(res)).toMatchObject({ total_voluntarios: 3, voluntarios_ativos: 1, em_validacao: 1, inativos: 1 });
  expect(grafico(res, 'ativos_por_mes')).toEqual([
    { rotulo: '2025-10', valor: 1 }, { rotulo: '2025-11', valor: 1 }, { rotulo: '2025-12', valor: 2 },
    { rotulo: '2026-01', valor: 2 }, { rotulo: '2026-02', valor: 1 }, { rotulo: '2026-03', valor: 1 },
  ]);

  // "Últimos voluntários cadastrados" = a lista ordenada pelos mais recentes.
  const lista = await ver('/api/voluntarios?ordenar=recentes&por_pagina=3');
  expect(lista.body.dados.map((v) => v.nome)).toEqual(['Em validação', 'Sempre ativa', 'Saiu em fevereiro']);
  expect((await ver('/api/voluntarios?ordenar=qualquer')).status).toBe(400);
});
