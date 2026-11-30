const { calcularIdade, validarBeneficiario, apresentar } = require('../../src/services/beneficiarios');
const { ErroValidacao } = require('../../src/utils/erros');
const { encontrarCpfCompleto } = require('../helpers/varreduraCpf');
const { completarCpf } = require('../../src/utils/cpf');
const { encerrar } = require('../../src/config/database');

afterAll(encerrar);

describe('calcularIdade', () => {
  test.each([
    ['2012-04-09', '2026-11-11', 14],
    ['2012-11-11', '2026-11-11', 14], // aniversário hoje
    ['2012-11-12', '2026-11-11', 13], // amanhã
    ['2012-02-29', '2026-02-28', 13], // nascido em 29/02, ano não bissexto: ainda não
    ['2012-02-29', '2026-03-01', 14],
    ['2012-02-29', '2028-02-29', 16],
  ])('%s em %s → %i', (nascimento, hoje, idade) => {
    expect(calcularIdade(nascimento, hoje)).toBe(idade);
  });

  test('sem data → null', () => {
    expect(calcularIdade(null)).toBeNull();
  });
});

describe('validarBeneficiario', () => {
  const CPF = completarCpf('123456789');

  test('normaliza o CPF para 11 dígitos e aplica os padrões', () => {
    expect(validarBeneficiario({ nome: ' Maria ', cpf: '123.456.789-09' })).toEqual({
      nome: 'Maria', data_nascimento: null, cpf: CPF, contato: null,
    });
  });

  test('regras 1 e 2: todos os erros juntos', () => {
    try {
      validarBeneficiario({ cpf: '111.111.111-11', data_nascimento: '1899-12-31', contato: 'x'.repeat(101) });
      throw new Error('deveria ter lançado');
    } catch (erro) {
      expect(erro).toBeInstanceOf(ErroValidacao);
      expect(erro.campos).toEqual({
        nome: 'obrigatório',
        data_nascimento: 'não pode ser antes de 1900-01-01',
        cpf: 'CPF inválido',
        contato: 'máximo de 100 caracteres',
      });
    }
  });

  test('nascimento no futuro → 400', () => {
    expect(() => validarBeneficiario({ nome: 'X', data_nascimento: '2999-01-01' })).toThrow(ErroValidacao);
  });

  test('edição: CPF ausente fica undefined (mantém); null apaga', () => {
    expect(validarBeneficiario({ nome: 'X' }, { edicao: true }).cpf).toBeUndefined();
    expect(validarBeneficiario({ nome: 'X', cpf: null }, { edicao: true }).cpf).toBeNull();
  });
});

describe('varredura de CPF (o detector funciona)', () => {
  test('acha CPF completo só com dígitos e formatado; ignora o mascarado e números de outro tamanho', () => {
    expect(encontrarCpfCompleto({ cpf: '12345678909' })).toBe('12345678909');
    expect(encontrarCpfCompleto({ obs: 'doc 123.456.789-09' })).toBe('123.456.789-09');
    expect(encontrarCpfCompleto({ cpf: '***.456.789-**' })).toBeNull();
    expect(encontrarCpfCompleto({ id: 1234567890, codigo: '123456789012' })).toBeNull();
  });
});

describe('apresentar', () => {
  const linha = { id: 1, nome: 'Maria', data_nascimento: null, cpf: completarCpf('987654321'), contato: null, ativo: true, criado_em: new Date() };

  test('admin vê o CPF completo; os outros perfis veem mascarado', () => {
    expect(apresentar(linha, { perfil: 'admin' }).cpf).toBe(linha.cpf);
    for (const perfil of ['supervisor', 'operador']) {
      const saida = apresentar(linha, { perfil });
      expect(saida.cpf).toBe('***.654.321-**');
      expect(encontrarCpfCompleto(saida)).toBeNull();
    }
  });

  test('expõe status em vez do boolean ativo (P14)', () => {
    const saida = apresentar({ ...linha, ativo: false }, { perfil: 'admin' });
    expect(saida.status).toBe('inativo');
    expect(saida).not.toHaveProperty('ativo');
  });
});
