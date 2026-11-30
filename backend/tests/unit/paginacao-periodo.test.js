const { lerPaginacao, montarPaginacao } = require('../../src/utils/paginacao');
const { lerPeriodo, limitesDoMes } = require('../../src/utils/periodo');
const { ErroValidacao } = require('../../src/utils/erros');

describe('lerPaginacao', () => {
  test('padrão: página 1, 20 por página', () => {
    expect(lerPaginacao({})).toEqual({ pagina: 1, porPagina: 20, limit: 20, offset: 0 });
  });

  test('lê da query (texto) e calcula o offset', () => {
    expect(lerPaginacao({ pagina: '3', por_pagina: '50' })).toEqual({ pagina: 3, porPagina: 50, limit: 50, offset: 100 });
  });

  test('aceita os limites 1 e 100', () => {
    expect(lerPaginacao({ por_pagina: '1' }).porPagina).toBe(1);
    expect(lerPaginacao({ por_pagina: '100' }).porPagina).toBe(100);
  });

  test.each([
    [{ por_pagina: '0' }, 'por_pagina'],
    [{ por_pagina: '101' }, 'por_pagina'],
    [{ pagina: '0' }, 'pagina'],
    [{ pagina: 'abc' }, 'pagina'],
    [{ pagina: '1.5' }, 'pagina'],
  ])('%p → 400 no campo %s', (query, campo) => {
    try {
      lerPaginacao(query);
      throw new Error('deveria ter lançado');
    } catch (erro) {
      expect(erro).toBeInstanceOf(ErroValidacao);
      expect(Object.keys(erro.campos)).toEqual([campo]);
    }
  });

  test('montarPaginacao usa snake_case e converte o total (COUNT do pg vem como texto)', () => {
    expect(montarPaginacao({ pagina: 2, porPagina: 20 }, '57')).toEqual({ pagina: 2, por_pagina: 20, total: 57 });
  });
});

describe('lerPeriodo', () => {
  const HOJE = '2026-11-10';

  test('sem nada → tudo null', () => {
    expect(lerPeriodo({}, { hoje: HOJE })).toEqual({ data_inicio: null, data_fim: null, unidade_id: null });
  });

  test('lê as datas e a unidade', () => {
    expect(lerPeriodo({ data_inicio: '2026-01-01', data_fim: '2026-03-31', unidade_id: '2' }, { hoje: HOJE }))
      .toEqual({ data_inicio: '2026-01-01', data_fim: '2026-03-31', unidade_id: 2 });
  });

  test('só um dos limites: o outro fica aberto (null)', () => {
    expect(lerPeriodo({ data_inicio: '2026-01-01' }, { hoje: HOJE }))
      .toEqual({ data_inicio: '2026-01-01', data_fim: null, unidade_id: null });
  });

  test('padraoMesCorrente sem datas → mês do "hoje"', () => {
    expect(lerPeriodo({}, { padraoMesCorrente: true, hoje: HOJE }))
      .toEqual({ data_inicio: '2026-11-01', data_fim: '2026-11-30', unidade_id: null });
  });

  test('padraoMesCorrente com uma das datas → respeita o que veio', () => {
    expect(lerPeriodo({ data_fim: '2026-06-30' }, { padraoMesCorrente: true, hoje: HOJE }))
      .toEqual({ data_inicio: null, data_fim: '2026-06-30', unidade_id: null });
  });

  test('data_fim antes de data_inicio → 400', () => {
    expect(() => lerPeriodo({ data_inicio: '2026-05-10', data_fim: '2026-05-01' }, { hoje: HOJE }))
      .toThrow(ErroValidacao);
  });

  test('erros de data e de unidade voltam juntos', () => {
    try {
      lerPeriodo({ data_inicio: '2026-02-30', unidade_id: 'x' }, { hoje: HOJE });
      throw new Error('deveria ter lançado');
    } catch (erro) {
      expect(Object.keys(erro.campos).sort()).toEqual(['data_inicio', 'unidade_id']);
    }
  });
});

describe('limitesDoMes', () => {
  test.each([
    ['2026-02-10', '2026-02-01', '2026-02-28'],
    ['2028-02-01', '2028-02-01', '2028-02-29'],
    ['2026-12-31', '2026-12-01', '2026-12-31'],
    ['2026-04-15', '2026-04-01', '2026-04-30'],
  ])('%s → %s a %s', (data, inicio, fim) => {
    expect(limitesDoMes(data)).toEqual({ inicio, fim });
  });
});
