const {
  ErroAplicacao, ErroValidacao, ErroNaoAutenticado, ErroSemPermissao,
  ErroNaoEncontrado, ErroConflito, ErroLimite,
} = require('../../src/utils/erros');
const { converterErro } = require('../../src/middlewares/erros');

describe('classes de erro', () => {
  test.each([
    [new ErroValidacao(), 400, 'VALIDACAO'],
    [new ErroNaoAutenticado(), 401, 'NAO_AUTENTICADO'],
    [new ErroSemPermissao(), 403, 'SEM_PERMISSAO'],
    [new ErroNaoEncontrado(), 404, 'NAO_ENCONTRADO'],
    [new ErroConflito(), 409, 'CONFLITO'],
    [new ErroLimite(), 429, 'MUITAS_TENTATIVAS'],
  ])('%s → %i %s', (erro, status, codigo) => {
    expect(erro).toBeInstanceOf(ErroAplicacao);
    expect(erro.status).toBe(status);
    expect(erro.codigo).toBe(codigo);
    expect(erro.message).toEqual(expect.any(String));
  });

  test('ErroValidacao guarda os campos', () => {
    const erro = new ErroValidacao('Dados inválidos', { data_fim: 'não pode ser antes de data_inicio' });
    expect(erro.campos).toEqual({ data_fim: 'não pode ser antes de data_inicio' });
  });

  test('campos vazios não são guardados', () => {
    expect(new ErroValidacao('x', {}).campos).toBeUndefined();
  });

  test('módulos podem usar um código mais específico com o mesmo status', () => {
    const erro = new ErroSemPermissao('Cadastro aguardando aprovação', 'CONTA_PENDENTE');
    expect(erro.status).toBe(403);
    expect(erro.codigo).toBe('CONTA_PENDENTE');
  });
});

describe('converterErro', () => {
  test.each([
    ['23505', 409, 'CONFLITO'],
    ['23503', 409, 'CONFLITO'],
    ['23502', 400, 'VALIDACAO'],
    ['23514', 400, 'VALIDACAO'],
    ['22P02', 400, 'VALIDACAO'],
    ['22003', 400, 'VALIDACAO'],
    ['22007', 400, 'VALIDACAO'],
    ['22008', 400, 'VALIDACAO'],
  ])('erro do Postgres %s → %i %s', (code, status, codigo) => {
    const erroPg = Object.assign(new Error('mensagem crua do banco com SQL'), { code });
    const convertido = converterErro(erroPg);
    expect(convertido).toMatchObject({ status, codigo });
    expect(convertido.mensagem).not.toMatch(/SQL|banco com/);
  });

  test('código do Postgres desconhecido → 500 genérico', () => {
    const erroPg = Object.assign(new Error('deadlock detected'), { code: '40P01' });
    expect(converterErro(erroPg)).toEqual({ status: 500, codigo: 'ERRO_INTERNO', mensagem: 'Erro interno do servidor' });
  });

  test('erro qualquer → 500 sem a mensagem original', () => {
    expect(converterErro(new TypeError('cannot read x of undefined')))
      .toEqual({ status: 500, codigo: 'ERRO_INTERNO', mensagem: 'Erro interno do servidor' });
  });

  test('JSON malformado → 400; corpo grande demais → 413', () => {
    expect(converterErro({ type: 'entity.parse.failed' })).toMatchObject({ status: 400, codigo: 'VALIDACAO' });
    expect(converterErro({ type: 'entity.too.large' })).toMatchObject({ status: 413, codigo: 'CORPO_MUITO_GRANDE' });
  });

  test('ErroAplicacao mantém status, código, mensagem e campos', () => {
    expect(converterErro(new ErroValidacao('Dados inválidos', { nome: 'obrigatório' }))).toEqual({
      status: 400, codigo: 'VALIDACAO', mensagem: 'Dados inválidos', campos: { nome: 'obrigatório' },
    });
  });
});
