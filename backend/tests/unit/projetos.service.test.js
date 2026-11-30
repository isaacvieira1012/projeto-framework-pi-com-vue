const { validarProjeto } = require('../../src/services/projetos');
const { ErroValidacao } = require('../../src/utils/erros');

const VALIDO = {
  codigo: '  prj-2026-01 ',
  nome: 'Reforço escolar',
  unidade_id: 1,
  responsavel_id: 4,
  data_inicio: '2026-03-01',
  data_fim: '2026-12-15',
};

function errosDe(entrada) {
  try {
    validarProjeto(entrada);
  } catch (erro) {
    expect(erro).toBeInstanceOf(ErroValidacao);
    return erro.campos;
  }
  throw new Error('deveria ter lançado ErroValidacao');
}

test('normaliza o código (sem espaços, maiúsculas) e aplica os padrões', () => {
  expect(validarProjeto(VALIDO)).toEqual({
    codigo: 'PRJ-2026-01',
    nome: 'Reforço escolar',
    descricao: null,
    objetivos: null,
    unidade_id: 1,
    responsavel_id: 4,
    data_inicio: '2026-03-01',
    data_fim: '2026-12-15',
    status: 'pendente',
    categoria_ids: [],
  });
});

test('obrigatórios ausentes voltam todos juntos (regra 1)', () => {
  expect(errosDe({})).toEqual({
    codigo: 'obrigatório',
    nome: 'obrigatório',
    unidade_id: 'obrigatório',
    responsavel_id: 'obrigatório',
    data_inicio: 'obrigatório',
  });
});

test('tamanhos máximos: código 30, nome 150', () => {
  expect(errosDe({ ...VALIDO, codigo: 'X'.repeat(31), nome: 'n'.repeat(151) }))
    .toEqual({ codigo: 'máximo de 30 caracteres', nome: 'máximo de 150 caracteres' });
});

test('data_fim antes de data_inicio → 400 (regra 3); datas iguais passam', () => {
  expect(errosDe({ ...VALIDO, data_fim: '2026-02-28' })).toEqual({ data_fim: 'não pode ser antes de data_inicio' });
  expect(validarProjeto({ ...VALIDO, data_fim: '2026-03-01' }).data_fim).toBe('2026-03-01');
});

test('data_fim é opcional', () => {
  expect(validarProjeto({ ...VALIDO, data_fim: null }).data_fim).toBeNull();
});

test('status só da lista (regra 4)', () => {
  expect(validarProjeto({ ...VALIDO, status: 'em_andamento' }).status).toBe('em_andamento');
  expect(errosDe({ ...VALIDO, status: 'ativo' }).status).toMatch(/valor inválido/);
});

test('categoria_ids sem repetição; itens inválidos → 400', () => {
  expect(validarProjeto({ ...VALIDO, categoria_ids: [2, 5, 2] }).categoria_ids).toEqual([2, 5]);
  expect(errosDe({ ...VALIDO, categoria_ids: [1, 'x'] }).categoria_ids).toMatch(/identificadores/);
});

test('ids de unidade e responsável precisam ser inteiros positivos', () => {
  expect(errosDe({ ...VALIDO, unidade_id: 0, responsavel_id: 'abc' }))
    .toEqual({ unidade_id: expect.stringMatching(/identificador/), responsavel_id: expect.stringMatching(/identificador/) });
});

describe('validarProjeto em modo edição', () => {
  test('opcional ausente fica undefined (mantém); null explícito apaga; status não é lido', () => {
    const dados = validarProjeto({ ...VALIDO, data_fim: undefined, descricao: null, status: 'cancelado' }, { edicao: true });
    expect(dados.descricao).toBeNull();
    expect(dados.objetivos).toBeUndefined();
    expect(dados.data_fim).toBeUndefined();
    expect(dados.categoria_ids).toBeUndefined();
    expect(dados).not.toHaveProperty('status');
  });

  test('categoria_ids null vira lista vazia (remover todas)', () => {
    expect(validarProjeto({ ...VALIDO, categoria_ids: null }, { edicao: true }).categoria_ids).toEqual([]);
  });

  test('obrigatórios continuam obrigatórios na edição', () => {
    expect(() => validarProjeto({ nome: 'x' }, { edicao: true })).toThrow(ErroValidacao);
  });
});

describe('descreverMudancas', () => {
  const { descreverMudancas } = require('../../src/services/projetos');
  const base = {
    codigo: 'RE-01', nome: 'Reforço', descricao: 'texto', objetivos: null, unidade_nome: 'Centro',
    responsavel_nome: 'Ana', data_inicio: '2026-01-01', data_fim: null, status: 'em_andamento',
    categorias: [{ id: 1, nome: 'Educação' }],
  };

  test('lista só o que mudou, com nomes em vez de ids e "—" para vazio', () => {
    const depois = { ...base, status: 'concluido', data_fim: '2026-11-11', unidade_nome: 'Norte' };
    expect(descreverMudancas(base, depois))
      .toBe('unidade: Centro → Norte; data_fim: — → 2026-11-11; status: em_andamento → concluido');
  });

  test('texto longo aparece só como "alterada"', () => {
    expect(descreverMudancas(base, { ...base, descricao: 'x'.repeat(500) })).toBe('descricao: alterada');
  });

  test('categorias pelos nomes', () => {
    const depois = { ...base, categorias: [{ id: 1, nome: 'Educação' }, { id: 2, nome: 'Cultura' }] };
    expect(descreverMudancas(base, depois)).toBe('categorias: Educação → Educação, Cultura');
  });

  test('nada mudou → null', () => {
    expect(descreverMudancas(base, { ...base })).toBeNull();
  });
});
