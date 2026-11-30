const { query, comTransacao, encerrar } = require('../../src/config/database');
const { limparBanco, verificarBancoDeTeste } = require('../helpers/banco');

async function contarCategorias(nome) {
  const { rows } = await query('SELECT count(*)::int AS total FROM categoria WHERE nome = $1', [nome]);
  return rows[0].total;
}

beforeEach(limparBanco);
afterAll(encerrar);

describe('comTransacao', () => {
  test('confirma as escritas quando a função termina sem erro', async () => {
    const resultado = await comTransacao(async (client) => {
      await client.query('INSERT INTO categoria (nome) VALUES ($1)', ['Educação']);
      return 'ok';
    });

    expect(resultado).toBe('ok');
    expect(await contarCategorias('Educação')).toBe(1);
  });

  test('desfaz a primeira escrita quando a segunda falha, e relança o erro', async () => {
    await query('INSERT INTO categoria (nome) VALUES ($1)', ['Saúde']);

    await expect(comTransacao(async (client) => {
      await client.query('INSERT INTO categoria (nome) VALUES ($1)', ['Assistência']);
      await client.query('INSERT INTO categoria (nome) VALUES ($1)', ['Saúde']); // viola o UNIQUE
    })).rejects.toMatchObject({ code: '23505' });

    expect(await contarCategorias('Assistência')).toBe(0);
  });

  test('desfaz tudo quando a função lança um erro da aplicação', async () => {
    await expect(comTransacao(async (client) => {
      await client.query('INSERT INTO categoria (nome) VALUES ($1)', ['Cultura']);
      throw new Error('regra de negócio falhou');
    })).rejects.toThrow('regra de negócio falhou');

    expect(await contarCategorias('Cultura')).toBe(0);
  });

  test('com client externo, participa da transação de quem chamou', async () => {
    await expect(comTransacao(async (client) => {
      await comTransacao(async (mesmoClient) => {
        expect(mesmoClient).toBe(client);
        await mesmoClient.query('INSERT INTO categoria (nome) VALUES ($1)', ['Esporte']);
      }, { client });
      throw new Error('o importador falhou depois');
    })).rejects.toThrow('o importador falhou depois');

    expect(await contarCategorias('Esporte')).toBe(0);
  });
});

describe('limparBanco', () => {
  test('esvazia as tabelas usadas e reinicia a sequência de id', async () => {
    await query("INSERT INTO categoria (nome) VALUES ('A'), ('B')");
    await limparBanco();
    expect(await contarCategorias('A')).toBe(0);
    const { rows } = await query("INSERT INTO categoria (nome) VALUES ('C') RETURNING id");
    expect(rows[0].id).toBe(1);
  });

  test('reinicia a sequência mesmo quando a tabela ficou vazia por rollback', async () => {
    await comTransacao(async (client) => {
      await client.query("INSERT INTO categoria (nome) VALUES ('Desfeita')");
      throw new Error('desfaz');
    }).catch(() => {});
    await limparBanco();
    const { rows } = await query("INSERT INTO categoria (nome) VALUES ('Primeira') RETURNING id");
    expect(rows[0].id).toBe(1);
  });
});

describe('tipos', () => {
  test('DATE volta como texto YYYY-MM-DD, sem deslocamento de fuso', async () => {
    const { rows } = await query("SELECT '2026-03-01'::date AS dia, '2026-12-31'::date AS fim_de_ano");
    expect(rows[0]).toEqual({ dia: '2026-03-01', fim_de_ano: '2026-12-31' });
  });
});

describe('verificarBancoDeTeste', () => {
  const urlTeste = 'postgres://u:s@localhost:5432/gestao_indicadores_test';

  test('aceita NODE_ENV=test com banco terminado em _test', () => {
    expect(() => verificarBancoDeTeste({
      nodeEnv: 'test', urlTeste, urlDesenvolvimento: 'postgres://u:s@localhost:5432/gestao_indicadores',
    })).not.toThrow();
  });

  test('recusa NODE_ENV diferente de test', () => {
    expect(() => verificarBancoDeTeste({ nodeEnv: 'development', urlTeste })).toThrow(/NODE_ENV=test/);
  });

  test('recusa quando a URL de teste é igual à de desenvolvimento', () => {
    expect(() => verificarBancoDeTeste({ nodeEnv: 'test', urlTeste, urlDesenvolvimento: urlTeste }))
      .toThrow(/igual a DATABASE_URL/);
  });

  test('recusa banco cujo nome não termina em _test', () => {
    expect(() => verificarBancoDeTeste({
      nodeEnv: 'test', urlTeste: 'postgres://u:s@localhost:5432/gestao_indicadores',
    })).toThrow(/_test/);
  });

  test('recusa quando a URL de teste não existe', () => {
    expect(() => verificarBancoDeTeste({ nodeEnv: 'test', urlTeste: undefined })).toThrow(/não definida/);
  });
});
