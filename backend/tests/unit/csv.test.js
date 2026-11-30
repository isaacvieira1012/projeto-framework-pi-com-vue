const { lerCsv, normalizarColuna, detectarDelimitador } = require('../../src/utils/csv');

describe('lerCsv', () => {
  test('ponto e vírgula, com BOM e CRLF', () => {
    const r = lerCsv('﻿nome;cpf\r\nMaria;123\r\nJoão;456\r\n');
    expect(r.delimitador).toBe(';');
    expect(r.cabecalho).toEqual(['nome', 'cpf']);
    expect(r.linhas).toEqual([{ linha: 2, valores: ['Maria', '123'] }, { linha: 3, valores: ['João', '456'] }]);
  });

  test('vírgula e tab são detectados', () => {
    expect(lerCsv('a,b\n1,2').linhas[0].valores).toEqual(['1', '2']);
    expect(lerCsv('a\tb\n1\t2').delimitador).toBe('\t');
  });

  test('aspas, aspas escapadas e quebra de linha dentro de aspas; a linha seguinte conta a quebra', () => {
    const r = lerCsv('nome;obs\n"Silva; Maria";"disse ""oi""\nem duas linhas"\nJosé;ok');
    expect(r.linhas[0]).toEqual({ linha: 2, valores: ['Silva; Maria', 'disse "oi"\nem duas linhas'] });
    expect(r.linhas[1]).toEqual({ linha: 4, valores: ['José', 'ok'] });
  });

  test('linhas vazias são ignoradas; espaços nas pontas saem', () => {
    const r = lerCsv('nome\n\n  Ana  \n\n');
    expect(r.linhas).toEqual([{ linha: 3, valores: ['Ana'] }]);
  });

  test('arquivo vazio', () => {
    expect(lerCsv('')).toEqual({ delimitador: ';', cabecalho: [], linhas: [] });
  });

  test('delimitador dentro de aspas não conta na detecção', () => {
    expect(detectarDelimitador('"a,b,c";d\n')).toBe(';');
  });
});

test('normalizarColuna: sem acento, minúsculo, espaço e hífen viram _', () => {
  expect(normalizarColuna(' Data Nascimento ')).toBe('data_nascimento');
  expect(normalizarColuna('Situação')).toBe('situacao');
  expect(normalizarColuna('tipo-refeição')).toBe('tipo_refeicao');
});

describe('gerarCsv / celula (relatórios)', () => {
  const { gerarCsv, celula, lerCsv } = require('../../src/utils/csv');

  test('datas, decimais, vazios, aspas e quebras de linha', () => {
    expect(celula('2026-03-10')).toBe('10/03/2026');
    expect(celula(2.5)).toBe('2,5');
    expect(celula(120)).toBe('120');
    expect(celula(null)).toBe('');
    expect(celula('Rua A; 10')).toBe('"Rua A; 10"');
    expect(celula('diz "oi"\nfim')).toBe('"diz ""oi""\nfim"');
  });

  test('texto que o Excel executaria como fórmula ganha apóstrofo; telefone e número não', () => {
    expect(celula('=SOMA(A1:A9)')).toBe("'=SOMA(A1:A9)");
    expect(celula('@cmd')).toBe("'@cmd");
    expect(celula('+HYPERLINK("x")')).toBe(`"'+HYPERLINK(""x"")"`);
    expect(celula('+55 (88) 99999-0000')).toBe('+55 (88) 99999-0000');
    expect(celula('-3,5')).toBe('-3,5');
  });

  test('o que gerarCsv escreve, lerCsv lê de volta', () => {
    const csv = gerarCsv(['nome', 'obs'], [{ nome: 'Ana', obs: 'a;b' }, { nome: 'Bia', obs: null }]);
    expect(csv.startsWith('﻿')).toBe(true);
    const lido = lerCsv(csv);
    expect(lido.cabecalho).toEqual(['nome', 'obs']);
    expect(lido.linhas.map((l) => l.valores)).toEqual([['Ana', 'a;b'], ['Bia', '']]);
  });
});
