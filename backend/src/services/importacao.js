// Importação de CSV (SPEC-importacao-csv.md, SPEC.md §7.11).
//
// Cada linha passa pelo `criar` do service dono da tabela, com as MESMAS regras de um cadastro digitado (RNF08).
// Tudo roda em uma única transação; cada linha fica num SAVEPOINT para os erros se acumularem por linha
// sem abortar a transação. A prévia faz o mesmo caminho e sempre desfaz no fim (não grava nada).
const { comTransacao, pool } = require('../config/database');
const { Validador, validarId } = require('../utils/validacao');
const { lerPaginacao, montarPaginacao } = require('../utils/paginacao');
const { lerCsv, normalizarColuna } = require('../utils/csv');
const { normalizarCpf, mascararCpf } = require('../utils/cpf');
const { registrarAuditoria } = require('../utils/auditoria');
const {
  ErroAplicacao, ErroValidacao, ErroSemPermissao, ErroNaoEncontrado, converterErro,
} = require('../utils/erros');
const repo = require('../repositories/importacao');

const LIMITE_LINHAS = 5000;
const LINHAS_PREVIA = 5;
const LIMITE_ERROS = 100;
const LIMITE_BYTES_FALHA = 256 * 1024;
const TABELAS_COM_CPF = new Set(['beneficiario', 'atendimento', 'frequencia', 'voluntario']);
const STATUS = Object.freeze(['concluida', 'falhou']);

// Serviços carregados sob demanda (evita ciclos de require).
const servico = (nome) => require(`./${nome}`);

const COLUNAS_DATA = new Set(['data', 'data_nascimento', 'data_inicio', 'data_fim', 'data_aquisicao']);
const COLUNAS_DECIMAL = new Set(['desperdicio_kg', 'producao_kg']);

/**
 * Tabelas permitidas (D11). `obrigatorias` aceita alternativas: ['unidade', 'unidade_id'] = uma das duas.
 * `gravar(dados, usuario, { client })` chama o service dono, na transação do importador.
 */
const DESTINOS = Object.freeze({
  beneficiario: {
    rotulo: 'Beneficiários',
    colunas: ['nome', 'data_nascimento', 'cpf', 'contato'],
    obrigatorias: ['nome'],
    gravar: (dados, usuario, opcoes) => servico('beneficiarios').criar(dados, usuario, opcoes),
  },
  visita: {
    rotulo: 'Visitas',
    colunas: ['unidade', 'unidade_id', 'data', 'tipo', 'visitado', 'finalidade', 'observacoes', 'resultado', 'status'],
    obrigatorias: [['unidade', 'unidade_id'], 'data', 'tipo', 'visitado', 'finalidade'],
    gravar: (dados, usuario, opcoes) => servico('visitas').criar(dados, usuario, opcoes),
  },
  refeicao: {
    rotulo: 'Refeições',
    colunas: ['unidade', 'unidade_id', 'data', 'tipo_refeicao', 'quantidade_servida', 'beneficiarios_atendidos', 'desperdicio_kg', 'producao_kg'],
    obrigatorias: [['unidade', 'unidade_id'], 'data', 'tipo_refeicao', 'quantidade_servida'],
    gravar: (dados, usuario, opcoes) => servico('refeicoes').criar(dados, usuario, opcoes),
  },
  atendimento: {
    rotulo: 'Atendimentos',
    colunas: ['beneficiario_id', 'beneficiario_cpf', 'projeto_codigo', 'projeto_id', 'unidade', 'unidade_id', 'data', 'tipo', 'situacao', 'observacoes'],
    obrigatorias: [['beneficiario_id', 'beneficiario_cpf'], ['unidade', 'unidade_id'], 'data', 'tipo', 'situacao'],
    gravar: (dados, usuario, opcoes) => servico('atendimentos').criar(dados, usuario, opcoes),
  },
  frequencia: {
    rotulo: 'Frequência',
    colunas: ['atividade_id', 'beneficiario_id', 'beneficiario_cpf', 'status', 'justificativa'],
    obrigatorias: ['atividade_id', ['beneficiario_id', 'beneficiario_cpf'], 'status'],
    // Uma linha = um registro (D8): vira uma chamada de um registro só, na transação do importador.
    gravar: async (dados, usuario, opcoes) => {
      const lote = {
        atividade_id: dados.atividade_id,
        registros: [{ beneficiario_id: dados.beneficiario_id, status: dados.status, justificativa: dados.justificativa }],
      };
      try {
        const [criado] = await servico('frequencia').registrarChamada(lote, usuario, opcoes);
        return criado;
      } catch (erro) {
        // "registros[0].status" → "status", para o erro apontar a coluna do CSV.
        if (erro instanceof ErroAplicacao && erro.campos) {
          erro.campos = Object.fromEntries(Object.entries(erro.campos).map(([c, m]) => [c.replace(/^registros\[0\]\./, ''), m]));
        }
        throw erro;
      }
    },
  },
  projeto: {
    rotulo: 'Projetos',
    colunas: ['codigo', 'nome', 'descricao', 'objetivos', 'unidade', 'unidade_id', 'responsavel_email', 'responsavel_id', 'data_inicio', 'data_fim', 'status'],
    obrigatorias: ['codigo', 'nome', ['unidade', 'unidade_id'], ['responsavel_email', 'responsavel_id'], 'data_inicio'],
    gravar: (dados, usuario, opcoes) => servico('projetos').criar(dados, usuario, opcoes),
  },
  voluntario: {
    rotulo: 'Voluntários',
    colunas: ['nome', 'cpf', 'telefone', 'email', 'area_atuacao', 'disponibilidade'],
    obrigatorias: ['nome'],
    gravar: (dados, usuario, opcoes) => servico('voluntarios').criar(dados, usuario, opcoes),
  },
  patrimonio: {
    rotulo: 'Patrimônio',
    colunas: ['codigo', 'nome', 'categoria', 'estado_conservacao', 'unidade', 'unidade_id', 'espaco_id', 'data_aquisicao'],
    obrigatorias: ['codigo', 'nome', 'estado_conservacao', ['unidade', 'unidade_id']],
    gravar: (dados, usuario, opcoes) => servico('patrimonio').criar(dados, usuario, opcoes),
  },
  // Botão "Enviar CSV" do Dashboard Unidades. Só o admin cadastra unidades (SPEC.md §7.6), então só ele importa.
  unidade: {
    rotulo: 'Unidades',
    colunas: ['nome', 'endereco'],
    obrigatorias: ['nome'],
    perfis: ['admin'],
    gravar: (dados, usuario, opcoes) => servico('unidades').criar(dados, usuario, opcoes),
  },
});

// Os valores do <select id="tabelaDestino"> do front (plural) apontam para o destino da SPEC (singular).
const APELIDOS = Object.freeze({
  beneficiarios: 'beneficiario',
  visitas: 'visita',
  refeicoes: 'refeicao',
  atendimentos: 'atendimento',
  projetos: 'projeto',
  voluntarios: 'voluntario',
  bens: 'patrimonio',
  unidades: 'unidade',
});

// ---------------------------------------------------------------------------------------------
// Entrada

/**
 * Resolve o nome da tabela (singular, plural do front, maiúsculas ou acento). Fora da lista → 400.
 * Destino restrito a alguns perfis (ex.: unidade, só admin) → 403 para os outros.
 */
function resolverTabela(bruto, usuario) {
  const v = new Validador({ tabela: bruto });
  const texto = v.texto('tabela', { obrigatorio: true, max: 60 });
  v.verificar();
  const chave = normalizarColuna(texto);
  const tabela = DESTINOS[chave] ? chave : APELIDOS[chave];
  if (!tabela) {
    throw new ErroValidacao('Tabela de destino não aceita importação', {
      tabela: `use uma de: ${Object.keys(DESTINOS).join(', ')}`,
    });
  }
  const { perfis } = DESTINOS[tabela];
  if (perfis && !perfis.includes(usuario.perfil)) {
    throw new ErroSemPermissao(`Seu perfil não pode importar ${DESTINOS[tabela].rotulo.toLowerCase()}`);
  }
  return tabela;
}

function lerNomeArquivo(bruto) {
  const nome = String(bruto ?? '').trim().replace(/[\r\n]/g, '');
  return (nome || 'arquivo.csv').slice(0, 200);
}

/** Lê o CSV e confere o cabeçalho (regras 2–4). Problema no arquivo como um todo → 400. */
function lerArquivo(tabela, texto) {
  const destino = DESTINOS[tabela];
  const { cabecalho: bruto, linhas } = lerCsv(texto);
  if (bruto.length === 0) throw new ErroValidacao('Arquivo vazio', { arquivo: 'o CSV precisa ter cabeçalho e ao menos uma linha' });

  const cabecalho = bruto.map(normalizarColuna);
  const campos = {};
  const desconhecidas = cabecalho.filter((c) => !destino.colunas.includes(c));
  if (desconhecidas.length > 0) campos.colunas = `colunas desconhecidas: ${desconhecidas.join(', ')}`;
  const repetidas = cabecalho.filter((c, i) => cabecalho.indexOf(c) !== i);
  if (repetidas.length > 0) campos.cabecalho = `colunas repetidas: ${[...new Set(repetidas)].join(', ')}`;
  const faltando = destino.obrigatorias
    .filter((regra) => !(Array.isArray(regra) ? regra : [regra]).some((c) => cabecalho.includes(c)))
    .map((regra) => (Array.isArray(regra) ? regra.join(' ou ') : regra));
  if (faltando.length > 0) campos.obrigatorias = `colunas obrigatórias ausentes: ${faltando.join(', ')}`;
  if (linhas.length === 0) campos.arquivo = 'o CSV não tem linhas de dados';
  if (linhas.length > LIMITE_LINHAS) campos.arquivo = `no máximo ${LIMITE_LINHAS} linhas por arquivo (veio ${linhas.length})`;
  if (Object.keys(campos).length > 0) throw new ErroValidacao('Arquivo CSV inválido', campos);

  return { cabecalho, linhas };
}

/** Converte "31/12/2025" em "2025-12-31" e "1,5" em "1.5". O resto segue como veio (o service valida). */
function ajustarValor(coluna, valor) {
  if (valor === '') return null;
  if (COLUNAS_DATA.has(coluna)) {
    const br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(valor);
    if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  }
  if (COLUNAS_DECIMAL.has(coluna) && /^-?\d+,\d+$/.test(valor)) return valor.replace(',', '.');
  return valor;
}

function montarObjeto(cabecalho, valores) {
  return Object.fromEntries(cabecalho.map((coluna, i) => [coluna, ajustarValor(coluna, valores[i] ?? '')]));
}

/** Regra 5: troca as chaves naturais por ids (com cache por importação para cortar milhares de SELECTs repetidos). */
async function traduzirChaves(client, linha, cache = new Map()) {
  const dados = { ...linha };
  const erros = {};

  async function resolver(colunaNatural, colunaId, buscar, naoEncontrado, preparar = (x) => x) {
    const valor = dados[colunaNatural];
    delete dados[colunaNatural];
    if (valor === undefined || valor === null) return;
    if (dados[colunaId] !== undefined && dados[colunaId] !== null) return; // o id explícito vence
    const chavePreparada = preparar(valor);
    const chaveCache = `${colunaNatural}:${String(chavePreparada).trim().toLowerCase()}`;
    let ids = cache.get(chaveCache);
    if (!ids) {
      ids = await buscar(client, chavePreparada);
      if (ids.length === 1) cache.set(chaveCache, ids);
    }
    if (ids.length === 0) erros[colunaNatural] = naoEncontrado;
    else if (ids.length > 1) erros[colunaNatural] = `valor ambíguo; use ${colunaId}`;
    else dados[colunaId] = ids[0];
  }

  await resolver('unidade', 'unidade_id', repo.idsDaUnidadePorNome, 'unidade não encontrada');
  await resolver('projeto_codigo', 'projeto_id', repo.idsDoProjetoPorCodigo, 'projeto não encontrado');
  await resolver('beneficiario_cpf', 'beneficiario_id', repo.idsDoBeneficiarioPorCpf, 'beneficiário não encontrado', normalizarCpf);
  await resolver('responsavel_email', 'responsavel_id', repo.idsDoUsuarioPorEmail, 'usuário não encontrado');
  return { dados, erros };
}

/** Erro de uma linha → { campo: mensagem }. Erro que não é de regra (bug, banco fora) sobe e vira 500. */
function errosDaLinha(erro) {
  if (erro instanceof ErroAplicacao) return erro.campos ? { ...erro.campos } : { linha: erro.message };
  const convertido = converterErro(erro);
  if (convertido.status >= 500) throw erro;
  return { linha: convertido.mensagem };
}

/**
 * Processa todas as linhas dentro da transação `client`, cada uma num SAVEPOINT.
 * Devolve { gravadas, erros: [{ linha, campos }] }.
 */
async function processarLinhas(client, tabela, cabecalho, linhas, usuario) {
  const destino = DESTINOS[tabela];
  const erros = [];
  const cacheChaves = new Map();
  let gravadas = 0;

  for (const { linha, valores } of linhas) {
    if (valores.length !== cabecalho.length) {
      erros.push({ linha, campos: { linha: `esperava ${cabecalho.length} colunas, veio ${valores.length}` } });
      continue;
    }
    await client.query('SAVEPOINT linha_csv');
    try {
      const traducao = await traduzirChaves(client, montarObjeto(cabecalho, valores), cacheChaves);
      if (Object.keys(traducao.erros).length > 0) throw new ErroValidacao('Dados inválidos', traducao.erros);
      await destino.gravar(traducao.dados, usuario, { client });
      await client.query('RELEASE SAVEPOINT linha_csv');
      gravadas += 1;
    } catch (erro) {
      await client.query('ROLLBACK TO SAVEPOINT linha_csv');
      erros.push({ linha, campos: errosDaLinha(erro) });
    }
  }
  return { gravadas, erros };
}

/** Linhas da prévia como objeto, com CPF mascarado para quem não é admin (regra 9). */
function linhasDaPrevia(cabecalho, linhas, usuario) {
  return linhas.slice(0, LINHAS_PREVIA).map(({ linha, valores }) => {
    const objeto = Object.fromEntries(cabecalho.map((c, i) => [c, valores[i] ?? null]));
    for (const campo of ['cpf', 'beneficiario_cpf']) {
      if (objeto[campo] && usuario.perfil !== 'admin') objeto[campo] = mascararCpf(objeto[campo]);
    }
    return { linha, valores: objeto };
  });
}

/** Lista de erros por linha → campos achatados para o ErroValidacao: { "linha_7.cpf": "CPF inválido" }. */
function achatarErros(erros) {
  const campos = {};
  for (const { linha, campos: porCampo } of erros.slice(0, LIMITE_ERROS)) {
    for (const [campo, mensagem] of Object.entries(porCampo)) campos[`linha_${linha}.${campo}`] = mensagem;
  }
  return campos;
}

class DesfazerPrevia extends Error {
  constructor(resultado) {
    super('prévia desfeita');
    this.resultado = resultado;
  }
}

// ---------------------------------------------------------------------------------------------
// Operações

/** Tabelas que o perfil pode importar, com as colunas aceitas de cada uma. */
function listarTabelas(usuario) {
  return Object.entries(DESTINOS).filter(([, d]) => !d.perfis || d.perfis.includes(usuario.perfil)).map(([tabela, d]) => ({
    tabela,
    rotulo: d.rotulo,
    colunas: d.colunas,
    obrigatorias: d.obrigatorias.map((r) => (Array.isArray(r) ? r.join(' ou ') : r)),
  }));
}

/** POST /api/importar-csv com previa=true — valida tudo e não grava nada (regra 10). */
async function previa({ tabela: tabelaBruta, texto, nomeArquivo }, usuario) {
  const tabela = resolverTabela(tabelaBruta, usuario);
  const { cabecalho, linhas } = lerArquivo(tabela, texto);
  let erros;
  try {
    await comTransacao(async (client) => {
      const resultado = await processarLinhas(client, tabela, cabecalho, linhas, usuario);
      throw new DesfazerPrevia(resultado);
    });
  } catch (erro) {
    if (!(erro instanceof DesfazerPrevia)) throw erro;
    ({ erros } = erro.resultado);
  }
  return {
    tabela,
    nome_arquivo: lerNomeArquivo(nomeArquivo),
    total_linhas: linhas.length,
    cabecalho,
    linhas_previa: linhasDaPrevia(cabecalho, linhas, usuario),
    erros: erros.slice(0, LIMITE_ERROS),
    total_erros: erros.length,
    valido: erros.length === 0,
  };
}

/** POST /api/importar-csv — tudo ou nada (regra 7) e registro da tentativa (regra 8). */
async function importar({ tabela: tabelaBruta, texto, nomeArquivo, bytes = null }, usuario) {
  const tabela = resolverTabela(tabelaBruta, usuario);
  const nome = lerNomeArquivo(nomeArquivo);
  const { cabecalho, linhas } = lerArquivo(tabela, texto);

  try {
    return await comTransacao(async (client) => {
      const { gravadas, erros } = await processarLinhas(client, tabela, cabecalho, linhas, usuario);
      if (erros.length > 0) {
        throw new ErroValidacao(
          `Nada foi importado: ${erros.length} linha(s) com erro`,
          achatarErros(erros),
        );
      }
      const registro = await repo.inserir(client, {
        usuarioId: usuario.id, tabelaDestino: tabela, nomeArquivo: nome, linhasImportadas: gravadas, status: 'concluida', arquivo: bytes,
      });
      await registrarAuditoria(client, {
        usuarioId: usuario.id, acao: 'importar', entidade: 'importacao_csv', entidadeId: registro.id,
        detalhes: { tabela, nome_arquivo: nome, linhas_importadas: gravadas, status: 'concluida' },
      });
      return registro;
    });
  } catch (erro) {
    // A falha é registrada depois do rollback (regra 8), numa transação própria.
    // Só retém o arquivo bruto em falhas pequenas (<= 256 KB) para evitar DoS de armazenamento BYTEA com uploads de 10 MB.
    const arquivoFalha = bytes && bytes.length <= LIMITE_BYTES_FALHA ? bytes : null;
    try {
      await comTransacao(async (client) => {
        const registro = await repo.inserir(client, {
          usuarioId: usuario.id, tabelaDestino: tabela, nomeArquivo: nome, linhasImportadas: 0, status: 'falhou', arquivo: arquivoFalha,
        });
        await registrarAuditoria(client, {
          usuarioId: usuario.id, acao: 'importar', entidade: 'importacao_csv', entidadeId: registro.id,
          detalhes: { tabela, nome_arquivo: nome, linhas_importadas: 0, status: 'falhou' },
        });
      });
    } catch (erroHistorico) {
      console.error('Falha ao registrar importação recusada:', erroHistorico.message);
    }
    throw erro;
  }
}

/** GET /api/importacao — histórico, paginado. Filtros: ?tabela= e ?status=. */
async function listar(query = {}) {
  const paginacao = lerPaginacao(query);
  const v = new Validador(query);
  const filtros = {
    tabela: v.opcao('tabela', Object.keys(DESTINOS)) ?? null,
    status: v.opcao('status', STATUS) ?? null,
  };
  v.verificar();
  const [dados, total] = await Promise.all([repo.listar(pool, filtros, paginacao), repo.contar(pool, filtros)]);
  return { dados, paginacao: montarPaginacao(paginacao, total) };
}

function mascararCpfsEmBufferCsv(buffer) {
  const utf8 = buffer.toString('utf8');
  const texto = utf8.includes('\uFFFD') ? buffer.toString('latin1') : utf8;
  const mascarado = texto.replace(/\b(\d{3})\.?(\d{3})\.?(\d{3})-?(\d{2})\b/g, '***.$2.$3-**');
  return Buffer.from(mascarado, 'utf8');
}

/**
 * GET /api/importacao/:id/arquivo: o arquivo enviado (migration 019).
 * O supervisor baixa só os que ele mesmo enviou; para quem não é admin, CPFs em tabelas de pessoas saem mascarados (LGPD).
 */
async function arquivo(idBruto, usuario) {
  const id = validarId(idBruto);
  const registro = await repo.buscarArquivo(pool, id);
  if (!registro || (usuario.perfil !== 'admin' && registro.usuario_id !== usuario.id)) {
    throw new ErroNaoEncontrado('Importação não encontrada');
  }
  if (!registro.arquivo) throw new ErroNaoEncontrado('Esta importação é anterior à migration 019 e não tem o arquivo guardado');
  const bytes = usuario.perfil !== 'admin' && TABELAS_COM_CPF.has(registro.tabela_destino)
    ? mascararCpfsEmBufferCsv(registro.arquivo)
    : registro.arquivo;
  return { nome: registro.nome_arquivo, bytes };
}

module.exports = {
  listarTabelas, previa, importar, listar, arquivo, resolverTabela, DESTINOS, APELIDOS, LIMITE_LINHAS,
};
