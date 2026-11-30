// scripts/popular.js: admin padrão + dados de exemplo no banco de teste.
const request = require('supertest');
const app = require('../../src/app');
const { query, encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { limitador } = require('../../src/services/auth');
const { ADMIN_PADRAO, SENHA_DEMO_PADRAO, garantirAdminPadrao } = require('../../scripts/popular');
const { popularDadosExemplo } = require('../../scripts/dados-exemplo');
const { popularDadosTelas } = require('../../scripts/dados-telas');

beforeEach(async () => {
  await limparBanco();
  limitador.limpar();
});
afterAll(encerrar);

const entrar = (email, senha) => request(app).post('/api/auth/login').send({ email, senha });

test('cria o admin padrão, que entra com o e-mail e a senha padrão; rodar de novo não duplica', async () => {
  expect((await garantirAdminPadrao()).criado).toBe(true);
  const res = await entrar(ADMIN_PADRAO.email, ADMIN_PADRAO.senha);
  expect(res.status).toBe(200);
  expect(res.body.dados).toMatchObject({ email: ADMIN_PADRAO.email, perfil: 'admin' });

  await query("UPDATE usuario SET status = 'inativo', senha_hash = 'x' WHERE email = $1", [ADMIN_PADRAO.email]);
  expect((await garantirAdminPadrao()).criado).toBe(false);
  expect((await entrar(ADMIN_PADRAO.email, ADMIN_PADRAO.senha)).status).toBe(200);
  expect((await query('SELECT count(*)::int AS n FROM usuario WHERE email = $1', [ADMIN_PADRAO.email])).rows[0].n).toBe(1);
});

test('dados de exemplo: preenche os módulos e os usuários de demonstração entram', async () => {
  await garantirAdminPadrao();
  const resumo = await popularDadosExemplo({ senha: SENHA_DEMO_PADRAO });
  expect(resumo).toMatchObject({ unidades: 3, beneficiarios: 40, voluntarios: 15 });
  for (const tabela of ['projeto', 'atividade', 'atendimento', 'frequencia', 'visita', 'refeicao', 'patrimonio', 'utilizacao_espaco']) {
    expect((await query(`SELECT count(*)::int AS n FROM ${tabela}`)).rows[0].n).toBeGreaterThan(0);
  }
  expect((await entrar('operador@demo.local', SENHA_DEMO_PADRAO)).body.dados.perfil).toBe('operador');

  // Banco com dados: sem --limpar recusa; com limpar recarrega sem duplicar.
  await expect(popularDadosExemplo({ senha: SENHA_DEMO_PADRAO })).rejects.toThrow(/já tem projetos/);
  await popularDadosExemplo({ senha: SENHA_DEMO_PADRAO, limpar: true });
  expect((await query('SELECT count(*)::int AS n FROM unidade')).rows[0].n).toBe(3);
});

test('dados das telas: protótipos de Usuários, Visitas e Unidades vêm do banco e rodar de novo não duplica', async () => {
  await garantirAdminPadrao();
  await popularDadosExemplo({ senha: SENHA_DEMO_PADRAO });
  expect(await popularDadosTelas({ senha: SENHA_DEMO_PADRAO })).toEqual({
    usuarios: 12, unidades: 9, visitas: 5, movimentacoes: 3, projetos: 7, beneficiarios: 6, atendimentos: 3, chamadas: 3, voluntarios: 3, espacos: 3, reservas: 3,
    refeicoes: 3, patrimonios: 3, movimentacoes_patrimonio: 2,
  });
  expect(await popularDadosTelas({ senha: SENHA_DEMO_PADRAO })).toEqual({
    usuarios: 0, unidades: 0, visitas: 0, movimentacoes: 0, projetos: 0, beneficiarios: 0, atendimentos: 0, chamadas: 0, voluntarios: 0, espacos: 0, reservas: 0,
    refeicoes: 0, patrimonios: 0, movimentacoes_patrimonio: 0,
  });

  const contar = async (sql) => (await query(sql)).rows[0].n;
  expect(await contar('SELECT count(*)::int AS n FROM unidade')).toBe(12);
  expect(await contar("SELECT count(*)::int AS n FROM unidade WHERE status = 'em_manutencao'")).toBe(1);
  expect(await contar("SELECT count(*)::int AS n FROM unidade WHERE status = 'inativa'")).toBe(1);
  const { rows } = await query("SELECT status, ultimo_acesso FROM usuario WHERE email = 'rafael.lima@empresa.com'");
  expect(rows).toEqual([{ status: 'pendente', ultimo_acesso: null }]);
  expect((await entrar('joao.silva@empresa.com', SENHA_DEMO_PADRAO)).body.dados.perfil).toBe('admin');

  // Frequência do protótipo: Projeto A 100%, B 95%, C 80%.
  const { rows: chamadas } = await query(
    `SELECT p.codigo, round(avg((f.status = 'presente')::int) * 100)::int AS presenca, count(*)::int AS pessoas
       FROM frequencia f JOIN atividade a ON a.id = f.atividade_id JOIN projeto p ON p.id = a.projeto_id
      WHERE p.codigo IN ('PRJ-A', 'PRJ-B', 'PRJ-C') GROUP BY p.codigo ORDER BY p.codigo`,
  );
  expect(chamadas).toEqual([
    { codigo: 'PRJ-A', presenca: 100, pessoas: 4 }, { codigo: 'PRJ-B', presenca: 95, pessoas: 20 }, { codigo: 'PRJ-C', presenca: 80, pessoas: 5 },
  ]);
  const { rows: atendimentos } = await query(
    "SELECT b.nome, a.situacao FROM atendimento a JOIN beneficiario b ON b.id = a.beneficiario_id WHERE a.data >= '2025-11-17' AND a.data <= '2025-11-20' ORDER BY a.data DESC",
  );
  expect(atendimentos).toEqual([
    { nome: 'Maria Silva', situacao: 'em_andamento' }, { nome: 'João Pereira', situacao: 'pendente' }, { nome: 'Ana Alves', situacao: 'concluido' },
  ]);

  // Refeições e Patrimônio (Group 148), conferidos pelos dashboards de outubro de 2026.
  const sessao = request.agent(app);
  await sessao.post('/api/auth/login').send({ email: 'joao.silva@empresa.com', senha: SENHA_DEMO_PADRAO });
  const outubro = '?data_inicio=2026-10-01&data_fim=2026-10-31';
  const leste = (await query("SELECT id FROM unidade WHERE nome = 'Unidade Leste'")).rows[0].id;
  const refeicoes = (await sessao.get(`/api/dashboard/refeicoes${outubro}&unidade_id=${leste}`)).body;
  expect(refeicoes.tabela.linhas.map((l) => [l.data, l.tipo_refeicao, l.quantidade_servida, l.responsavel])).toEqual([
    ['2026-10-28', 'almoco', 140, 'João Silva'], ['2026-10-26', 'cafe_da_manha', 82, 'Maria Oliveira'], ['2026-10-24', 'lanche', 118, 'Ana Souza'],
  ]);
  expect(refeicoes.kpis.find((k) => k.chave === 'desperdicio_percentual').valor).toBe(3.2); // 4,1 kg de 129,3 kg

  const patrimonio = (await sessao.get(`/api/dashboard/patrimonio${outubro}`)).body;
  const doPrototipo = patrimonio.tabela.linhas.filter((l) => ['PAT-213', 'PAT-214', 'PAT-215'].includes(l.codigo));
  expect(doPrototipo.map((l) => [l.data, l.codigo, l.descricao, l.responsavel, l.situacao])).toEqual([
    ['2026-10-28', 'PAT-215', 'Enviado para manutenção: Atualização e limpeza do sistema.', 'João Silva', 'em_manutencao'],
    ['2026-10-26', 'PAT-214', 'Transferido para Auditório Principal.', 'Maria Oliveira', 'em_uso'],
    ['2026-10-24', 'PAT-213', 'Novo patrimônio cadastrado no sistema.', 'Ana Souza', 'em_uso'],
  ]);
});
