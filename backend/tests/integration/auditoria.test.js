const { query, comTransacao, encerrar } = require('../../src/config/database');
const { registrarAuditoria } = require('../../src/utils/auditoria');
const { limparBanco } = require('../helpers/banco');
const { criarUsuario } = require('../helpers/fabricas');

beforeEach(limparBanco);
afterAll(encerrar);

async function linhasDeAuditoria() {
  const { rows } = await query('SELECT usuario_id, acao, entidade, entidade_id, detalhes FROM log_auditoria ORDER BY id');
  return rows;
}

test('grava a linha dentro da transação, com detalhes em JSON', async () => {
  const usuario = await criarUsuario();

  await comTransacao(async (client) => {
    await client.query("INSERT INTO categoria (nome) VALUES ('Educação')");
    await registrarAuditoria(client, {
      usuarioId: usuario.id, acao: 'criar', entidade: 'categoria', entidadeId: 1,
      detalhes: { depois: { nome: 'Educação' } },
    });
  });

  const linhas = await linhasDeAuditoria();
  expect(linhas).toEqual([{
    usuario_id: usuario.id, acao: 'criar', entidade: 'categoria', entidade_id: 1,
    detalhes: '{"depois":{"nome":"Educação"}}',
  }]);
  expect(await query('SELECT * FROM log_auditoria').then((r) => r.rowCount)).toBe(1);
});

test('se a auditoria falhar, a alteração também é desfeita', async () => {
  // usuario_id inexistente viola a FK de log_auditoria → a auditoria falha depois da escrita principal.
  await expect(comTransacao(async (client) => {
    await client.query("INSERT INTO categoria (nome) VALUES ('Saúde')");
    await registrarAuditoria(client, { usuarioId: 999, acao: 'criar', entidade: 'categoria', entidadeId: 1 });
  })).rejects.toMatchObject({ code: '23503' });

  const { rows } = await query("SELECT count(*)::int AS total FROM categoria WHERE nome = 'Saúde'");
  expect(rows[0].total).toBe(0);
  expect(await linhasDeAuditoria()).toEqual([]);
});

test('se a alteração falhar depois, a linha de auditoria também é desfeita', async () => {
  const usuario = await criarUsuario();

  await expect(comTransacao(async (client) => {
    await registrarAuditoria(client, { usuarioId: usuario.id, acao: 'editar', entidade: 'categoria', entidadeId: 1 });
    throw new Error('falha na regra depois da auditoria');
  })).rejects.toThrow('falha na regra');

  expect(await linhasDeAuditoria()).toEqual([]);
});

test('login_falhou pode ser gravado fora de transação e sem usuário', async () => {
  const { pool } = require('../../src/config/database');
  await registrarAuditoria(pool, { acao: 'login_falhou', detalhes: { email: 'alguem@teste.local' } });

  const linhas = await linhasDeAuditoria();
  expect(linhas).toEqual([{
    usuario_id: null, acao: 'login_falhou', entidade: null, entidade_id: null,
    detalhes: '{"email":"alguem@teste.local"}',
  }]);
});
