const { calcularDiferencas, protegerDetalhes, registrarAuditoria } = require('../../src/utils/auditoria');
const { mascararCpf } = require('../../src/utils/cpf');

describe('mascararCpf', () => {
  test.each([
    ['12345678901', '***.456.789-**'],
    ['123.456.789-01', '***.456.789-**'],
    [null, null],
    ['', null],
    ['123', '***.***.***-**'],
  ])('%p → %p', (entrada, saida) => {
    expect(mascararCpf(entrada)).toBe(saida);
  });
});

describe('calcularDiferencas', () => {
  test('só os campos que mudaram, nos dois lados', () => {
    const antes = { id: 1, status: 'falta', justificativa: null, registrado_por: 3 };
    const depois = { id: 1, status: 'falta_justificada', justificativa: 'Atestado', registrado_por: 3 };
    expect(calcularDiferencas(antes, depois)).toEqual({
      antes: { status: 'falta', justificativa: null },
      depois: { status: 'falta_justificada', justificativa: 'Atestado' },
    });
  });

  test('nada mudou → null (PUT sem mudança não grava auditoria)', () => {
    expect(calcularDiferencas({ a: 1, b: 'x' }, { a: 1, b: 'x' })).toBeNull();
  });

  test('undefined e null contam como iguais', () => {
    expect(calcularDiferencas({ a: null }, { a: undefined })).toBeNull();
  });

  test('compara listas e objetos pelo conteúdo', () => {
    expect(calcularDiferencas({ categorias: [1, 2] }, { categorias: [1, 2] })).toBeNull();
    expect(calcularDiferencas({ categorias: [1, 2] }, { categorias: [2] })).not.toBeNull();
  });

  test('`campos` limita a comparação', () => {
    expect(calcularDiferencas({ a: 1, b: 1 }, { a: 2, b: 2 }, ['b'])).toEqual({ antes: { b: 1 }, depois: { b: 2 } });
  });

  test('criação: sem "antes", todos os campos do "depois" aparecem', () => {
    expect(calcularDiferencas(null, { nome: 'Projeto' })).toEqual({ antes: { nome: null }, depois: { nome: 'Projeto' } });
  });
});

describe('protegerDetalhes', () => {
  test('mascara CPF e remove senha, hash e token em qualquer nível', () => {
    const protegido = protegerDetalhes({
      antes: { cpf: '12345678901', senha_hash: 'scrypt$...' },
      depois: { cpf: '98765432100', nome: 'Ana', senha: '123', itens: [{ token: 'abc', beneficiario_cpf: '11122233344' }] },
    });
    expect(protegido).toEqual({
      antes: { cpf: '***.456.789-**' },
      depois: { cpf: '***.654.321-**', nome: 'Ana', itens: [{ beneficiario_cpf: '***.222.333-**' }] },
    });
    expect(JSON.stringify(protegido)).not.toMatch(/scrypt|"senha"|token|12345678901/);
  });
});

describe('registrarAuditoria (validação)', () => {
  const executorFalso = { query: jest.fn(async () => ({ rows: [{ id: 1 }] })) };

  test('ação desconhecida é erro de programação', async () => {
    await expect(registrarAuditoria(executorFalso, { acao: 'apagar' })).rejects.toThrow(/desconhecida/);
  });

  test('sem client da transação é erro de programação', async () => {
    await expect(registrarAuditoria(undefined, { acao: 'criar' })).rejects.toThrow(/client/);
  });

  test('entidade longa demais é recusada', async () => {
    await expect(registrarAuditoria(executorFalso, { acao: 'criar', entidade: 'x'.repeat(61) })).rejects.toThrow(/Entidade/);
  });

  test('grava detalhes como texto JSON já protegido', async () => {
    executorFalso.query.mockClear();
    await registrarAuditoria(executorFalso, {
      usuarioId: 2, acao: 'corrigir', entidade: 'beneficiario', entidadeId: 9, detalhes: { depois: { cpf: '12345678901' } },
    });
    const [, valores] = executorFalso.query.mock.calls[0];
    expect(valores).toEqual([2, 'corrigir', 'beneficiario', 9, '{"depois":{"cpf":"***.456.789-**"}}']);
  });
});
