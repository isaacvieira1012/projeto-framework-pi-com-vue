const { normalizarCpf, validarCpf, mascararCpf, completarCpf } = require('../../src/utils/cpf');

// CPFs fictícios montados pela própria regra dos dígitos verificadores.
const VALIDO = completarCpf('123456789'); // 12345678909

describe('validarCpf', () => {
  test('completarCpf gera um CPF que passa na validação', () => {
    expect(VALIDO).toBe('12345678909');
    expect(validarCpf(VALIDO)).toBe(true);
  });

  test.each([
    [VALIDO],
    ['123.456.789-09'],
    [' 123.456.789-09 '],
    [completarCpf('000000001')],
  ])('aceita %p', (cpf) => {
    expect(validarCpf(cpf)).toBe(true);
  });

  test.each([
    ['12345678900', 'dígito verificador errado'],
    ['12345678919', 'segundo dígito errado'],
    ['11111111111', 'sequência repetida'],
    ['00000000000', 'sequência repetida'],
    ['1234567890', 'curto'],
    ['123456789091', 'longo'],
    ['1234567890a', 'letra'],
    ['', 'vazio'],
    [null, 'nulo'],
  ])('recusa %p (%s)', (cpf) => {
    expect(validarCpf(cpf)).toBe(false);
  });
});

test('normalizarCpf tira pontos, traço e espaços', () => {
  expect(normalizarCpf(' 123.456.789-09 ')).toBe('12345678909');
});

test('mascararCpf mostra só os 6 dígitos do meio', () => {
  expect(mascararCpf(VALIDO)).toBe('***.456.789-**');
  expect(mascararCpf('123.456.789-09')).toBe('***.456.789-**');
  expect(mascararCpf(null)).toBeNull();
});
