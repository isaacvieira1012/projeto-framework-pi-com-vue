const { permitir, PERFIS } = require('../../src/middlewares/autenticacao');
const { gerarHash, conferirSenha, problemaNaSenha } = require('../../src/utils/senha');
const { LimitadorDeLogin } = require('../../src/services/auth');
const { encerrar } = require('../../src/config/database');

afterAll(encerrar);

describe('permitir', () => {
  test('os perfis são os quatro da SPEC', () => {
    expect(PERFIS).toEqual(['admin', 'supervisor', 'operador', 'visualizador']);
  });

  test('falha ao montar a rota com perfil inexistente ou lista vazia', () => {
    expect(() => permitir('administrador')).toThrow(/administrador/);
    expect(() => permitir()).toThrow(/nenhum/);
  });

  test('sem req.usuario → 401', () => {
    const next = jest.fn();
    permitir('admin')({}, {}, next);
    expect(next.mock.calls[0][0]).toMatchObject({ status: 401 });
  });

  test('perfil na lista → segue sem erro; fora da lista → 403', () => {
    const next = jest.fn();
    permitir('admin', 'operador')({ usuario: { perfil: 'operador' } }, {}, next);
    expect(next).toHaveBeenCalledWith();

    const negado = jest.fn();
    permitir('admin')({ usuario: { perfil: 'visualizador' } }, {}, negado);
    expect(negado.mock.calls[0][0]).toMatchObject({ status: 403, codigo: 'SEM_PERMISSAO' });
  });
});

describe('senha (scrypt)', () => {
  test('confere a senha certa e recusa a errada', async () => {
    const hash = await gerarHash('Segredo123');
    expect(hash).toMatch(/^scrypt\$16384\$8\$1\$[^$]+\$[^$]+$/);
    expect(await conferirSenha('Segredo123', hash)).toBe(true);
    expect(await conferirSenha('segredo123', hash)).toBe(false);
  });

  test('a mesma senha gera hashes diferentes (sal aleatório)', async () => {
    expect(await gerarHash('Segredo123')).not.toBe(await gerarHash('Segredo123'));
  });

  test.each([null, undefined, '', 'sem-login', 'scrypt$x$y', 'bcrypt$1$2$3$4$5'])('hash inválido %p → false, sem lançar', async (hash) => {
    expect(await conferirSenha('Segredo123', hash)).toBe(false);
  });

  test('hash adulterado → false', async () => {
    const hash = await gerarHash('Segredo123');
    const adulterado = `${hash.slice(0, -4)}AAAA`;
    expect(await conferirSenha('Segredo123', adulterado)).toBe(false);
  });

  test.each([
    ['curta1', 'mínimo de 8 caracteres'],
    ['semnumeros', 'precisa ter letras e números'],
    ['12345678', 'precisa ter letras e números'],
    ['Segredo123', null],
    ['Ação2026x', null],
  ])('regra de senha: %p → %p', (senha, esperado) => {
    expect(problemaNaSenha(senha)).toBe(esperado);
  });
});

describe('LimitadorDeLogin', () => {
  function comRelogio() {
    let agora = 0;
    const limitador = new LimitadorDeLogin({ agora: () => agora });
    return { limitador, avancar: (ms) => { agora += ms; } };
  }
  const MIN = 60 * 1000;

  test('bloqueia na 5ª falha dentro de 15 minutos', () => {
    const { limitador } = comRelogio();
    for (let i = 0; i < 4; i += 1) limitador.registrarFalha('a@x');
    expect(limitador.bloqueado('a@x')).toBe(false);
    limitador.registrarFalha('a@x');
    expect(limitador.bloqueado('a@x')).toBe(true);
    expect(limitador.bloqueado('b@x')).toBe(false);
  });

  test('o bloqueio dura 15 minutos', () => {
    const { limitador, avancar } = comRelogio();
    for (let i = 0; i < 5; i += 1) limitador.registrarFalha('a@x');
    avancar(14 * MIN);
    expect(limitador.bloqueado('a@x')).toBe(true);
    avancar(2 * MIN);
    expect(limitador.bloqueado('a@x')).toBe(false);
  });

  test('falhas espalhadas por mais de 15 minutos não bloqueiam', () => {
    const { limitador, avancar } = comRelogio();
    for (let i = 0; i < 4; i += 1) limitador.registrarFalha('a@x');
    avancar(16 * MIN);
    limitador.registrarFalha('a@x');
    expect(limitador.bloqueado('a@x')).toBe(false);
  });

  test('limpar (login certo) zera o contador', () => {
    const { limitador } = comRelogio();
    for (let i = 0; i < 4; i += 1) limitador.registrarFalha('a@x');
    limitador.limpar('a@x');
    limitador.registrarFalha('a@x');
    expect(limitador.bloqueado('a@x')).toBe(false);
  });
});
