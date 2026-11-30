const express = require('express');
const request = require('supertest');
const app = require('../../src/app');
const { tratarErros, rotaNaoEncontrada } = require('../../src/middlewares/erros');
const { ErroValidacao, ErroConflito } = require('../../src/utils/erros');

// App de teste com rotas que lançam erros conhecidos, montado com os mesmos middlewares do app real.
function criarAppDeTeste() {
  const teste = express();
  teste.use(express.json({ limit: '1kb' }));
  teste.get('/api/validacao', () => {
    throw new ErroValidacao('Dados inválidos', { data_fim: 'não pode ser antes de data_inicio' });
  });
  teste.get('/api/conflito', (req, res, next) => next(new ErroConflito('CPF já cadastrado')));
  teste.get('/api/pg-unico', (req, res, next) => {
    next(Object.assign(new Error('duplicate key value violates unique constraint "x"'), { code: '23505' }));
  });
  teste.get('/api/falha', () => {
    throw new Error('SELECT * FROM segredo; stack interna');
  });
  teste.post('/api/eco', (req, res) => res.json({ dados: req.body }));
  teste.use('/api', rotaNaoEncontrada);
  teste.use(tratarErros);
  return teste;
}

describe('app real', () => {
  test('GET /api/health continua respondendo', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  test('rota inexistente em /api → 404 no formato padrão', async () => {
    const res = await request(app).get('/api/nao-existe');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ erro: { codigo: 'NAO_ENCONTRADO', mensagem: 'Rota não encontrada' } });
  });

  test('JSON malformado → 400 no formato padrão', async () => {
    const res = await request(app)
      .post('/api/qualquer')
      .set('Content-Type', 'application/json')
      .send('{"nome": ');
    expect(res.status).toBe(400);
    expect(res.body.erro.codigo).toBe('VALIDACAO');
  });
});

describe('tratador de erros', () => {
  const teste = criarAppDeTeste();
  let consoleError;

  beforeEach(() => {
    consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => consoleError.mockRestore());

  test('ErroValidacao → 400 com campos', async () => {
    const res = await request(teste).get('/api/validacao');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      erro: { codigo: 'VALIDACAO', mensagem: 'Dados inválidos', campos: { data_fim: 'não pode ser antes de data_inicio' } },
    });
  });

  test('ErroConflito passado por next → 409', async () => {
    const res = await request(teste).get('/api/conflito');
    expect(res.status).toBe(409);
    expect(res.body.erro).toEqual({ codigo: 'CONFLITO', mensagem: 'CPF já cadastrado' });
  });

  test('erro de UNIQUE do Postgres → 409 sem a mensagem do banco', async () => {
    const res = await request(teste).get('/api/pg-unico');
    expect(res.status).toBe(409);
    expect(JSON.stringify(res.body)).not.toMatch(/duplicate key|constraint/);
  });

  test('erro inesperado → 500 genérico, sem stack nem SQL, e registrado no log', async () => {
    const res = await request(teste).get('/api/falha');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ erro: { codigo: 'ERRO_INTERNO', mensagem: 'Erro interno do servidor' } });
    expect(JSON.stringify(res.body)).not.toMatch(/SELECT|stack/);
    expect(consoleError).toHaveBeenCalled();
  });

  test('erros 4xx não poluem o log', async () => {
    await request(teste).get('/api/validacao');
    expect(consoleError).not.toHaveBeenCalled();
  });

  test('corpo acima do limite → 413', async () => {
    const res = await request(teste).post('/api/eco').send({ texto: 'x'.repeat(2048) });
    expect(res.status).toBe(413);
    expect(res.body.erro.codigo).toBe('CORPO_MUITO_GRANDE');
  });
});
