const { Validador, validarId, dataDeHoje, ehDataReal } = require('../../src/utils/validacao');
const { ErroValidacao } = require('../../src/utils/erros');

const HOJE = '2026-11-10';
const validador = (entrada) => new Validador(entrada, { hoje: HOJE });

describe('ausente × vazio × presente', () => {
  test('campo ausente → undefined; null, "" ou espaços → null', () => {
    const v = validador({ a: null, b: '', c: '   ' });
    expect(v.texto('nao_existe')).toBeUndefined();
    expect(v.texto('a')).toBeNull();
    expect(v.texto('b')).toBeNull();
    expect(v.texto('c')).toBeNull();
    expect(v.temErros).toBe(false);
  });

  test('obrigatório ausente ou vazio → "obrigatório"', () => {
    const v = validador({ b: '  ' });
    v.texto('a', { obrigatorio: true });
    v.texto('b', { obrigatorio: true });
    expect(v.erros).toEqual({ a: 'obrigatório', b: 'obrigatório' });
  });

  test('entrada que não é objeto vira objeto vazio', () => {
    expect(validador(null).texto('x')).toBeUndefined();
    expect(validador([1, 2]).texto('0')).toBeUndefined();
  });
});

describe('verificar', () => {
  test('junta TODOS os erros em um único ErroValidacao', () => {
    const v = validador({ nome: 'x'.repeat(5), data: '2026-02-30', status: 'qualquer' });
    v.texto('nome', { max: 3 });
    v.data('data');
    v.opcao('status', ['ativo', 'inativo']);
    v.texto('obrigatorio', { obrigatorio: true });

    let lancado;
    try { v.verificar(); } catch (erro) { lancado = erro; }
    expect(lancado).toBeInstanceOf(ErroValidacao);
    expect(Object.keys(lancado.campos).sort()).toEqual(['data', 'nome', 'obrigatorio', 'status']);
  });

  test('sem erros não lança', () => {
    expect(() => validador({}).verificar()).not.toThrow();
  });

  test('o primeiro erro de um campo é o que vale', () => {
    const v = validador({});
    v.erro('x', 'primeiro');
    v.erro('x', 'segundo');
    expect(v.erros.x).toBe('primeiro');
  });
});

describe('texto', () => {
  test('apara espaços e aplica min e max sobre o texto aparado', () => {
    const v = validador({ a: '  Maria  ', b: 'abcd', c: 'a' });
    expect(v.texto('a', { max: 5 })).toBe('Maria');
    expect(v.texto('b', { max: 3 })).toBeUndefined();
    expect(v.texto('c', { min: 2 })).toBeUndefined();
    expect(v.erros).toEqual({ b: 'máximo de 3 caracteres', c: 'mínimo de 2 caracteres' });
  });

  test('não aceita número nem objeto', () => {
    const v = validador({ a: 12, b: {} });
    v.texto('a');
    v.texto('b');
    expect(v.erros).toEqual({ a: 'deve ser texto', b: 'deve ser texto' });
  });
});

describe('inteiro e id', () => {
  test('aceita número inteiro e texto só com dígitos', () => {
    const v = validador({ a: 5, b: '42', c: ' 7 ' });
    expect(v.inteiro('a')).toBe(5);
    expect(v.inteiro('b')).toBe(42);
    expect(v.inteiro('c')).toBe(7);
  });

  test.each([[1.5], ['1.5'], ['12abc'], [true], ['1e3']])('recusa %p', (valor) => {
    const v = validador({ a: valor });
    expect(v.inteiro('a')).toBeUndefined();
    expect(v.erros.a).toBe('deve ser um número inteiro');
  });

  test('aplica min e o limite do INTEGER do Postgres', () => {
    const v = validador({ a: 0, b: 2147483648 });
    v.inteiro('a', { min: 1 });
    v.inteiro('b');
    expect(v.erros).toEqual({ a: 'deve ser no mínimo 1', b: 'deve ser no máximo 2147483647' });
  });

  test.each([[0], [-1], ['abc'], ['2147483648'], [1.2]])('id recusa %p', (valor) => {
    const v = validador({ id: valor });
    expect(v.id('id')).toBeUndefined();
    expect(v.erros.id).toMatch(/identificador/);
  });

  test('id aceita 1 e o maior INTEGER', () => {
    const v = validador({ a: 1, b: '2147483647' });
    expect(v.id('a')).toBe(1);
    expect(v.id('b')).toBe(2147483647);
  });
});

describe('decimal', () => {
  test('aceita número ou texto com ponto, limita casas e faixa', () => {
    const v = validador({ a: 3.5, b: '12.25', c: '1.234', d: '1,5', e: -1 });
    expect(v.decimal('a', { casas: 2 })).toBe(3.5);
    expect(v.decimal('b', { casas: 2 })).toBe(12.25);
    v.decimal('c', { casas: 2 });
    v.decimal('d');
    v.decimal('e', { min: 0 });
    expect(v.erros).toEqual({
      c: 'no máximo 2 casas decimais',
      d: 'deve ser um número (use ponto para decimais)',
      e: 'deve ser no mínimo 0',
    });
  });
});

describe('booleano', () => {
  test('aceita true/false e "true"/"false"', () => {
    const v = validador({ a: true, b: 'false', c: 'sim' });
    expect(v.booleano('a')).toBe(true);
    expect(v.booleano('b')).toBe(false);
    expect(v.booleano('c')).toBeUndefined();
  });
});

describe('data', () => {
  test.each(['2028-02-29', '2026-12-31', '1900-01-01'])('aceita %s', (data) => {
    expect(validador({ d: data }).data('d')).toBe(data);
  });

  test.each(['2026-02-29', '2026-02-30', '2026-13-01', '2026-1-01', '01/03/2026', '2026-03-01T00:00:00Z'])(
    'recusa %s',
    (data) => {
      const v = validador({ d: data });
      expect(v.data('d')).toBeUndefined();
      expect(v.erros.d).toBe('data inválida (use AAAA-MM-DD)');
    },
  );

  test('naoFutura usa o "hoje" do validador: hoje passa, amanhã não', () => {
    const v = validador({ hoje: HOJE, amanha: '2026-11-11' });
    expect(v.data('hoje', { naoFutura: true })).toBe(HOJE);
    expect(v.data('amanha', { naoFutura: true })).toBeUndefined();
    expect(v.erros.amanha).toBe('não pode ser no futuro');
  });

  test('minima', () => {
    const v = validador({ d: '1899-12-31' });
    v.data('d', { minima: '1900-01-01' });
    expect(v.erros.d).toBe('não pode ser antes de 1900-01-01');
  });
});

describe('hora, email, opcao, listaDeIds, intervalo', () => {
  test('hora HH:MM (aceita HH:MM:SS e devolve HH:MM)', () => {
    const v = validador({ a: '14:00', b: '09:30:15', c: '24:00', d: '9:00' });
    expect(v.hora('a')).toBe('14:00');
    expect(v.hora('b')).toBe('09:30');
    v.hora('c');
    v.hora('d');
    expect(Object.keys(v.erros)).toEqual(['c', 'd']);
  });

  test('email normaliza para minúsculas e valida o formato', () => {
    const v = validador({ a: '  Ana@Exemplo.ORG ', b: 'sem-arroba' });
    expect(v.email('a')).toBe('ana@exemplo.org');
    expect(v.email('b')).toBeUndefined();
    expect(v.erros.b).toBe('e-mail inválido');
  });

  test('opcao lista os valores aceitos na mensagem', () => {
    const v = validador({ s: 'Ativo' });
    v.opcao('s', ['ativo', 'inativo']);
    expect(v.erros.s).toBe('valor inválido; use: ativo, inativo');
  });

  test('listaDeIds remove repetidos e recusa itens inválidos', () => {
    const v = validador({ a: [2, '5', 2], b: [1, 0], c: 'x' });
    expect(v.listaDeIds('a')).toEqual([2, 5]);
    v.listaDeIds('b');
    v.listaDeIds('c');
    expect(Object.keys(v.erros)).toEqual(['b', 'c']);
  });

  test('intervalo: fim antes do início marca o campo do fim; datas iguais passam', () => {
    const v = validador({});
    v.intervalo('data_inicio', '2026-05-10', 'data_fim', '2026-05-09');
    expect(v.erros).toEqual({ data_fim: 'não pode ser antes de data_inicio' });

    const iguais = validador({});
    iguais.intervalo('data_inicio', '2026-05-10', 'data_fim', '2026-05-10');
    expect(iguais.temErros).toBe(false);
  });

  test('intervalo ignora quando uma das datas falta', () => {
    const v = validador({});
    v.intervalo('data_inicio', '2026-05-10', 'data_fim', null);
    expect(v.temErros).toBe(false);
  });
});

describe('validarId', () => {
  test('devolve o número para um id válido', () => {
    expect(validarId('15')).toBe(15);
  });

  test.each(['0', '-3', 'abc', '2147483648', undefined])('lança 400 para %p', (valor) => {
    expect(() => validarId(valor)).toThrow(ErroValidacao);
  });
});

describe('juntarValidacoes', () => {
  const { juntarValidacoes } = require('../../src/utils/validacao');
  const falha = (campos) => () => { throw new ErroValidacao('x', campos); };

  test('devolve os resultados na ordem quando nada falha', () => {
    expect(juntarValidacoes(() => 1, () => 'b')).toEqual([1, 'b']);
  });

  test('junta os campos de todos os leitores que falharam', () => {
    try {
      juntarValidacoes(falha({ pagina: 'erro' }), () => 2, falha({ data_fim: 'erro', status: 'erro' }));
      throw new Error('deveria ter lançado');
    } catch (erro) {
      expect(erro).toBeInstanceOf(ErroValidacao);
      expect(erro.campos).toEqual({ pagina: 'erro', data_fim: 'erro', status: 'erro' });
    }
  });

  test('erro que não é de validação sobe sem ser engolido', () => {
    expect(() => juntarValidacoes(() => { throw new TypeError('bug'); })).toThrow(TypeError);
  });
});

describe('datas auxiliares', () => {
  test('dataDeHoje formata com zeros à esquerda no fuso do servidor', () => {
    expect(dataDeHoje(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });

  test('ehDataReal', () => {
    expect(ehDataReal('2024-02-29')).toBe(true);
    expect(ehDataReal('2023-02-29')).toBe(false);
    expect(ehDataReal(20240229)).toBe(false);
  });
});
