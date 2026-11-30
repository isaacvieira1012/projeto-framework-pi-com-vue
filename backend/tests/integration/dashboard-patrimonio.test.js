jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));

const request = require('supertest');
const app = require('../../src/app');
const { query, encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { comoPerfil } = require('../helpers/autenticacao');
const { criarUsuario, criarUnidade, criarEspaco, criarBem } = require('../helpers/fabricas');

let centro;

// Inventário hoje:
//   N-1 Notebook  informatica  bom      Centro  em_uso
//   N-2 Notebook  Informatica  regular  Centro  em_manutencao   (categoria com outra caixa: mesma categoria)
//   C-1 Cadeira   (sem)        ruim     Norte   em_uso
//   P-1 Projetor  informatica  bom      Centro  inativo (baixado: fora dos gráficos de inventário)
// Movimentações (todas feitas pela API, em março e abril de 2026): veja o beforeEach.
beforeEach(async () => {
  await limparBanco();
  const supervisor = await criarUsuario({ perfil: 'supervisor', nome: 'Sup' });
  centro = await criarUnidade({ nome: 'Centro' });
  const norte = await criarUnidade({ nome: 'Norte' });
  const sala1 = await criarEspaco({ unidade_id: centro.id, nome: 'Sala 1' });
  const sala2 = await criarEspaco({ unidade_id: centro.id, nome: 'Sala 2' });
  const n1 = await criarBem({ codigo: 'N-1', nome: 'Notebook', categoria: 'informatica', estado_conservacao: 'bom', unidade_id: centro.id, espaco_id: sala1.id });
  const n2 = await criarBem({ codigo: 'N-2', nome: 'Notebook', categoria: 'Informatica', estado_conservacao: 'regular', unidade_id: centro.id, espaco_id: sala1.id });
  await criarBem({ codigo: 'C-1', nome: 'Cadeira', estado_conservacao: 'ruim', unidade_id: norte.id });
  const p1 = await criarBem({ codigo: 'P-1', nome: 'Projetor', categoria: 'informatica', estado_conservacao: 'bom', unidade_id: centro.id });

  const mover = (bem, corpo) => comoPerfil(request(app).post(`/api/patrimonio/${bem.id}/movimentacoes`), 'supervisor', supervisor.id).send(corpo);
  await mover(n1, { tipo: 'transferencia', data: '2026-03-02', espaco_destino_id: sala2.id }); // 1ª transferência: origem desconhecida
  await mover(n1, { tipo: 'transferencia', data: '2026-04-05', espaco_destino_id: sala1.id }); // origem = Sala 2
  await mover(n2, { tipo: 'manutencao', data: '2026-03-15', motivo: 'Tela' });
  await mover(p1, { tipo: 'baixa', data: '2026-04-20', motivo: 'Queimado' });
});
afterAll(encerrar);

const pedir = (params, perfil = 'visualizador') => comoPerfil(request(app).get(`/api/dashboard/patrimonio${params}`), perfil);
const kpis = (res) => Object.fromEntries(res.body.kpis.map((k) => [k.chave, k.valor]));
const grafico = (res, chave) => res.body.graficos.find((g) => g.chave === chave).series;
const PERIODO = '?data_inicio=2026-03-01&data_fim=2026-04-30';

test('KPIs: inventário de hoje + movimentações do período', async () => {
  const res = await pedir(PERIODO);
  expect(res.status).toBe(200);
  expect(kpis(res)).toEqual({ total_bens: 3, em_uso: 2, em_manutencao: 1, baixados: 1, movimentacoes_no_periodo: 4, total_patrimonios: 4 });
  expect(res.body.sem_dados).toBe(false);
});

test('protótipo: total e categorias com os inativos (em uso + manutenção + inativos = total)', async () => {
  const res = await pedir(PERIODO);
  const k = kpis(res);
  expect(k.total_patrimonios).toBe(k.em_uso + k.em_manutencao + k.baixados);
  expect(grafico(res, 'patrimonios_por_categoria')).toEqual([{ rotulo: 'informatica', valor: 3 }, { rotulo: 'sem categoria', valor: 1 }]);
});

test('evolução do total: 6 meses, pela data de aquisição ou, sem ela, pela data de cadastro', async () => {
  await query("UPDATE patrimonio SET data_aquisicao = '2026-02-10' WHERE codigo = 'N-1'");
  await query("UPDATE patrimonio SET data_aquisicao = NULL, criado_em = '2026-04-03 10:00' WHERE codigo = 'N-2'");
  await query("UPDATE patrimonio SET data_aquisicao = '2025-06-01' WHERE codigo IN ('C-1', 'P-1')"); // P-1 inativo conta
  const res = await pedir(PERIODO);
  const evolucao = res.body.graficos.find((g) => g.chave === 'evolucao_total');
  expect(evolucao.tipo).toBe('linha');
  expect(evolucao.series).toEqual([
    { rotulo: '2025-11', valor: 2 }, { rotulo: '2025-12', valor: 2 }, { rotulo: '2026-01', valor: 2 },
    { rotulo: '2026-02', valor: 3 }, { rotulo: '2026-03', valor: 3 }, { rotulo: '2026-04', valor: 4 },
  ]);
});

test('tabela: cadastros do período entram como "Novo patrimônio cadastrado", com quem cadastrou', async () => {
  const admin = await criarUsuario({ perfil: 'admin', nome: 'Adm' });
  const criado = await comoPerfil(request(app).post('/api/patrimonio'), 'admin', admin.id)
    .send({ codigo: 'M-1', nome: 'Mesa', estado_conservacao: 'novo', unidade_id: centro.id });
  expect(criado.status).toBe(201);
  await query("UPDATE patrimonio SET criado_em = '2026-04-25 09:00' WHERE codigo = 'M-1'");
  const res = await pedir(PERIODO);
  expect(res.body.tabela.linhas[0]).toEqual({
    data: '2026-04-25', codigo: 'M-1', bem: 'Mesa', tipo: 'cadastro', origem: null, destino: null, responsavel: 'Adm', motivo: null,
    descricao: 'Novo patrimônio cadastrado no sistema.', situacao: 'em_uso',
  });
});

test('gráficos de inventário (só bens ativos) e de movimentações', async () => {
  const res = await pedir(PERIODO);
  expect(grafico(res, 'por_categoria')).toEqual([{ rotulo: 'informatica', valor: 2 }, { rotulo: 'sem categoria', valor: 1 }]);
  expect(grafico(res, 'por_unidade')).toEqual([{ rotulo: 'Centro', valor: 2 }, { rotulo: 'Norte', valor: 1 }]);
  expect(grafico(res, 'por_estado')).toEqual([{ rotulo: 'bom', valor: 1 }, { rotulo: 'regular', valor: 1 }, { rotulo: 'ruim', valor: 1 }]);
  expect(grafico(res, 'movimentacoes_por_mes')).toEqual([{ rotulo: '2026-03', valor: 2 }, { rotulo: '2026-04', valor: 2 }]);
  expect(grafico(res, 'movimentacoes_por_tipo')).toEqual([{ rotulo: 'transferencia', valor: 2 }, { rotulo: 'baixa', valor: 1 }, { rotulo: 'manutencao', valor: 1 }]);
});

test('tabela: últimas movimentações, com origem calculada pela transferência anterior', async () => {
  const res = await pedir(PERIODO);
  expect(res.body.tabela.linhas).toEqual([
    {
      data: '2026-04-20', codigo: 'P-1', bem: 'Projetor', tipo: 'baixa', origem: null, destino: null, responsavel: 'Sup', motivo: 'Queimado',
      descricao: 'Baixa do patrimônio: Queimado.', situacao: 'inativo',
    },
    {
      data: '2026-04-05', codigo: 'N-1', bem: 'Notebook', tipo: 'transferencia', origem: 'Sala 2', destino: 'Sala 1', responsavel: 'Sup', motivo: null,
      descricao: 'Transferido de Sala 2 para Sala 1.', situacao: 'em_uso',
    },
    {
      data: '2026-03-15', codigo: 'N-2', bem: 'Notebook', tipo: 'manutencao', origem: null, destino: null, responsavel: 'Sup', motivo: 'Tela',
      descricao: 'Enviado para manutenção: Tela.', situacao: 'em_manutencao',
    },
    {
      data: '2026-03-02', codigo: 'N-1', bem: 'Notebook', tipo: 'transferencia', origem: null, destino: 'Sala 2', responsavel: 'Sup', motivo: null,
      descricao: 'Transferido para Sala 2.', situacao: 'em_uso',
    },
  ]);
});

test('filtro de unidade (pela unidade atual do bem)', async () => {
  const res = await pedir(`${PERIODO}&unidade_id=${centro.id}`);
  expect(kpis(res)).toEqual({ total_bens: 2, em_uso: 1, em_manutencao: 1, baixados: 1, movimentacoes_no_periodo: 4, total_patrimonios: 3 });
});

test('período sem movimentações: inventário continua preenchido, sem_dados true', async () => {
  const res = await pedir('?data_inicio=2025-01-01&data_fim=2025-01-31');
  expect(res.body.sem_dados).toBe(true);
  expect(kpis(res)).toMatchObject({ total_bens: 3, movimentacoes_no_periodo: 0 });
  expect(grafico(res, 'por_categoria')).not.toEqual([]);
  expect(grafico(res, 'movimentacoes_por_mes')).toEqual([]);
  expect(res.body.tabela.linhas).toEqual([]);
});

test('os rótulos deixam claro o que é "hoje" e o que é do período (RNF14)', async () => {
  const res = await pedir(PERIODO);
  const rotulos = Object.fromEntries(res.body.kpis.map((k) => [k.chave, k.rotulo]));
  expect(rotulos.total_bens).toMatch(/hoje/);
  expect(rotulos.movimentacoes_no_periodo).toMatch(/período/);
});
