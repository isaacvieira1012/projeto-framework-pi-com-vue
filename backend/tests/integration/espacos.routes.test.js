jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));

const request = require('supertest');
const app = require('../../src/app');
const { query, encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { comoPerfil } = require('../helpers/autenticacao');
const { criarUsuario, criarUnidade, criarEspaco, criarProjeto, criarBem } = require('../helpers/fabricas');
const { dataDeHoje } = require('../../src/utils/validacao');
const { horariosSobrepoem } = require('../../src/services/espacos');

const AMANHA = (() => { const d = new Date(); d.setDate(d.getDate() + 1); return dataDeHoje(d); })();
const u = {};
let centro;
let norte;
let sala;

beforeEach(async () => {
  await limparBanco();
  for (const perfil of ['admin', 'supervisor', 'operador', 'visualizador']) {
    u[perfil] = await criarUsuario({ perfil, nome: `Pessoa ${perfil}` });
  }
  u.outroOperador = await criarUsuario({ perfil: 'operador', nome: 'Outro operador' });
  centro = await criarUnidade({ nome: 'Centro' });
  norte = await criarUnidade({ nome: 'Norte' });
  sala = await criarEspaco({ unidade_id: centro.id, nome: 'Sala 1', capacidade: 20 });
});
afterAll(encerrar);

const como = (perfil, req, id = (u[perfil] || u.operador).id) => comoPerfil(req, perfil, id);
const reservar = (dados, perfil = 'operador', espacoId = sala.id, id) => como(perfil, request(app).post(`/api/espacos/${espacoId}/utilizacoes`), id)
  .send({ data: AMANHA, hora_inicio: '14:00', hora_fim: '16:00', atividade: 'Oficina', ...dados });

test('sobreposição de horário: encostar não conflita', () => {
  expect(horariosSobrepoem({ hora_inicio: '14:00', hora_fim: '16:00' }, { hora_inicio: '16:00', hora_fim: '18:00' })).toBe(false);
  expect(horariosSobrepoem({ hora_inicio: '14:00', hora_fim: '16:00' }, { hora_inicio: '15:30', hora_fim: '17:00' })).toBe(true);
});

describe('espaços (RF49)', () => {
  test('cadastra disponível; nome repetido na unidade → 409; outra unidade pode', async () => {
    const res = await como('supervisor', request(app).post('/api/espacos')).send({ unidade_id: centro.id, nome: 'Auditório', tipo: 'auditorio', capacidade: 80 });
    expect(res.status).toBe(201);
    expect(res.body.dados).toMatchObject({ nome: 'Auditório', situacao: 'disponivel', unidade_nome: 'Centro', capacidade: 80 });
    const repetido = await como('admin', request(app).post('/api/espacos')).send({ unidade_id: centro.id, nome: 'auditório', tipo: 'sala' });
    expect(repetido.status).toBe(409);
    const outra = await como('admin', request(app).post('/api/espacos')).send({ unidade_id: norte.id, nome: 'Auditório', tipo: 'auditorio' });
    expect(outra.status).toBe(201);
  });

  test('validação junta os campos; operador e visualizador não cadastram; todos consultam', async () => {
    const res = await como('admin', request(app).post('/api/espacos')).send({ nome: '', tipo: 'garagem', capacidade: 0 });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.erro.campos).sort()).toEqual(['capacidade', 'nome', 'tipo', 'unidade_id']);
    expect((await como('operador', request(app).post('/api/espacos')).send({})).status).toBe(403);
    const lista = await como('visualizador', request(app).get(`/api/espacos?unidade_id=${centro.id}&tipo=sala`));
    expect(lista.status).toBe(200);
    expect(lista.body.dados.map((e) => e.nome)).toEqual(['Sala 1']);
    expect((await request(app).get('/api/espacos')).status).toBe(401);
  });

  test('editar: ausente mantém, null limpa; com bens não muda de unidade', async () => {
    const res = await como('admin', request(app).put(`/api/espacos/${sala.id}`)).send({ unidade_id: centro.id, nome: 'Sala Azul', tipo: 'sala', capacidade: null });
    expect(res.status).toBe(200);
    expect(res.body.dados).toMatchObject({ nome: 'Sala Azul', capacidade: null });
    await criarBem({ unidade_id: centro.id, espaco_id: sala.id });
    const mudar = await como('admin', request(app).put(`/api/espacos/${sala.id}`)).send({ unidade_id: norte.id, nome: 'Sala Azul', tipo: 'sala' });
    expect(mudar.status).toBe(409);
  });

  test('situação: em manutenção não recebe reserva (409); auditoria gravada', async () => {
    const res = await como('supervisor', request(app).patch(`/api/espacos/${sala.id}/status`)).send({ situacao: 'em_manutencao' });
    expect(res.body.dados.situacao).toBe('em_manutencao');
    expect((await reservar({})).status).toBe(409);
    const { rows } = await query("SELECT acao FROM log_auditoria WHERE entidade = 'espaco' AND entidade_id = $1", [sala.id]);
    expect(rows.map((r) => r.acao)).toContain('alterar_status');
  });
});

describe('utilizações (RF50)', () => {
  test('reserva em nome próprio; o detalhe mostra a próxima reserva', async () => {
    const res = await reservar({ responsavel_id: u.admin.id, qtd_participantes: 12 });
    expect(res.status).toBe(201);
    expect(res.body.dados).toMatchObject({ status: 'confirmada', hora_inicio: '14:00', hora_fim: '16:00', responsavel_id: u.operador.id, espaco_nome: 'Sala 1' });
    const detalhe = await como('visualizador', request(app).get(`/api/espacos/${sala.id}`));
    expect(detalhe.body.dados.proximas_reservas).toHaveLength(1);
  });

  test('horário sobreposto → 409; encostado entra; cancelada libera o horário', async () => {
    const primeira = await reservar({});
    const sobreposta = await reservar({ hora_inicio: '15:00', hora_fim: '17:00' });
    expect(sobreposta.status).toBe(409);
    expect(sobreposta.body.erro.mensagem).toMatch(/14:00–16:00/);
    expect((await reservar({ hora_inicio: '16:00', hora_fim: '18:00' })).status).toBe(201);
    const cancelar = await como('operador', request(app).patch(`/api/espacos/utilizacoes/${primeira.body.dados.id}/status`)).send({ status: 'cancelada' });
    expect(cancelar.status).toBe(200);
    expect((await reservar({ hora_inicio: '15:00', hora_fim: '16:00' })).status).toBe(201);
  });

  test('concorrência: duas reservas iguais ao mesmo tempo → só uma entra', async () => {
    const respostas = await Promise.all([reservar({}), reservar({}, 'supervisor'), reservar({}, 'admin')]);
    expect(respostas.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    const { rows } = await query('SELECT count(*)::int AS total FROM utilizacao_espaco');
    expect(rows[0].total).toBe(1);
  });

  test('validações: fim antes do início, acima da capacidade, projeto cancelado, realizada no futuro', async () => {
    const projeto = await criarProjeto({ status: 'cancelado', unidade_id: centro.id });
    const res = await reservar({ hora_fim: '13:00', qtd_participantes: 25 });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.erro.campos)).toEqual(['hora_fim']);
    const capacidade = await reservar({ qtd_participantes: 25, projeto_id: projeto.id });
    expect(Object.keys(capacidade.body.erro.campos).sort()).toEqual(['projeto_id', 'qtd_participantes']);
    expect((await reservar({ status: 'realizada' })).status).toBe(400);
  });

  test('operador não mexe na reserva de outra pessoa (403); supervisor corrige', async () => {
    const { body } = await reservar({});
    const id = body.dados.id;
    const outro = await como('operador', request(app).patch(`/api/espacos/utilizacoes/${id}/status`), u.outroOperador.id).send({ status: 'cancelada' });
    expect(outro.status).toBe(403);
    const corrigir = await como('supervisor', request(app).put(`/api/espacos/utilizacoes/${id}`)).send({ data: AMANHA, hora_inicio: '08:00', hora_fim: '09:30' });
    expect(corrigir.status).toBe(200);
    expect(corrigir.body.dados).toMatchObject({ hora_inicio: '08:00', hora_fim: '09:30', atividade: 'Oficina' });
  });

  test('realizada exige participantes e é final; agenda filtra por status', async () => {
    const hoje = dataDeHoje();
    const { body } = await reservar({ data: hoje, hora_inicio: '08:00', hora_fim: '10:00' });
    const id = body.dados.id;
    const semQtd = await como('operador', request(app).patch(`/api/espacos/utilizacoes/${id}/status`)).send({ status: 'realizada' });
    expect(semQtd.body.erro.campos).toHaveProperty('qtd_participantes');
    const ok = await como('operador', request(app).patch(`/api/espacos/utilizacoes/${id}/status`)).send({ status: 'realizada', qtd_participantes: 15 });
    expect(ok.body.dados).toMatchObject({ status: 'realizada', qtd_participantes: 15 });
    expect((await como('admin', request(app).patch(`/api/espacos/utilizacoes/${id}/status`)).send({ status: 'cancelada' })).status).toBe(400);
    const todas = await como('visualizador', request(app).get(`/api/espacos/utilizacoes?unidade_id=${centro.id}&status=realizada`));
    expect(todas.body.dados.map((x) => x.id)).toEqual([id]);
    expect((await como('visualizador', request(app).get(`/api/espacos/utilizacoes?unidade_id=${norte.id}`))).body.dados).toEqual([]);
    const agenda = await como('visualizador', request(app).get(`/api/espacos/utilizacoes?espaco_id=${sala.id}&status=realizada`));
    expect(agenda.body.dados.map((x) => x.id)).toEqual([id]);
  });
});

describe('GET /api/dashboard/espacos', () => {
  test('KPIs, gráficos e próximas reservas; período vazio → sem_dados', async () => {
    await query(
      `INSERT INTO utilizacao_espaco (espaco_id, responsavel_id, data, hora_inicio, hora_fim, qtd_participantes, status) VALUES
        ($1, $2, '2026-03-05', '08:00', '10:30', 10, 'realizada'),
        ($1, $2, '2026-03-06', '08:00', '09:00', 5, 'realizada'),
        ($1, $2, '2026-03-07', '08:00', '09:00', NULL, 'cancelada')`,
      [sala.id, u.operador.id],
    );
    await reservar({});
    await criarEspaco({ unidade_id: norte.id, situacao: 'em_manutencao' });
    const res = await como('visualizador', request(app).get('/api/dashboard/espacos?data_inicio=2026-03-01&data_fim=2026-03-31'));
    expect(res.status).toBe(200);
    const k = Object.fromEntries(res.body.kpis.map((x) => [x.chave, x.valor]));
    expect(k).toEqual({ espacos_disponiveis: 1, em_manutencao: 1, utilizacoes_no_periodo: 2, horas_de_uso: 3.5, participantes: 15, total_espacos: 2, reservados_hoje: 0, livres_hoje: 1, inativos: 0 });
    expect(res.body.graficos.find((g) => g.chave === 'uso_por_espaco').series).toEqual([{ rotulo: 'Sala 1', valor: 3.5 }]);
    expect(res.body.tabela.linhas).toHaveLength(1);
    expect(res.body.tabela.linhas[0]).toMatchObject({ espaco: 'Sala 1', horario: '14:00–16:00' });
    const vazio = await como('admin', request(app).get('/api/dashboard/espacos?data_inicio=2025-01-01&data_fim=2025-01-31'));
    expect(vazio.body.sem_dados).toBe(true);
  });
});
