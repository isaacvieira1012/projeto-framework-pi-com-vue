// Módulo relatorios (RF18, RF30, RF35–RF38, RF44): gera relatórios CSV, guarda cada arquivo no banco e deixa
// consultar e baixar de novo.
//
// - Tipos de DADOS (os mesmos 9 da importação): as colunas padrão são as da importação, então o arquivo exportado
//   volta pela tela "Enviar CSV" sem ajuste. As colunas extras (nomes, responsável...) são só para leitura.
// - Tipos de DASHBOARD: os indicadores e gráficos do painel, uma linha por número (RF18).
// - O arquivo é uma cópia: baixar de novo devolve o mesmo CSV, mesmo que os dados tenham mudado depois.
// - Cada pessoa vê e baixa só os próprios relatórios; o admin vê todos. O arquivo guarda o que o autor podia ver
//   (o CPF completo só sai para o admin), então outro perfil não pode baixá-lo.
const { comTransacao, pool } = require('../config/database');
const { Validador, validarId, juntarValidacoes } = require('../utils/validacao');
const { lerPaginacao, montarPaginacao } = require('../utils/paginacao');
const { lerPeriodo } = require('../utils/periodo');
const { gerarCsv, lerCsv } = require('../utils/csv');
const { mascararCpf } = require('../utils/cpf');
const { registrarAuditoria } = require('../utils/auditoria');
const { ErroValidacao, ErroSemPermissao, ErroNaoEncontrado } = require('../utils/erros');
const repo = require('../repositories/relatorios');

const TODOS = Object.freeze(['admin', 'supervisor', 'operador', 'visualizador']);
const EQUIPE = Object.freeze(['admin', 'supervisor', 'operador']);
const LIMITE_LINHAS = 50000;
const LINHAS_PREVIA = 20;
const COLUNAS_CPF = Object.freeze(['cpf', 'beneficiario_cpf']);

// Quem pode exportar cada tipo = quem pode ver a lista do módulo (SPEC.md §7.6).
const TIPOS_DADOS = Object.freeze({
  beneficiario: {
    rotulo: 'Beneficiários', perfis: EQUIPE,
    colunas: ['nome', 'data_nascimento', 'cpf', 'contato'], extras: ['ativo', 'data_cadastro'],
  },
  visita: {
    rotulo: 'Visitas', perfis: EQUIPE,
    colunas: ['unidade', 'data', 'tipo', 'visitado', 'finalidade', 'observacoes', 'resultado', 'status'], extras: ['responsavel'],
  },
  refeicao: {
    rotulo: 'Refeições', perfis: TODOS,
    colunas: ['unidade', 'data', 'tipo_refeicao', 'quantidade_servida', 'beneficiarios_atendidos', 'desperdicio_kg', 'producao_kg'],
    extras: ['responsavel'],
  },
  atendimento: {
    rotulo: 'Atendimentos', perfis: EQUIPE,
    colunas: ['beneficiario_id', 'beneficiario_cpf', 'projeto_codigo', 'unidade', 'data', 'tipo', 'situacao', 'observacoes'],
    extras: ['beneficiario_nome', 'projeto_nome', 'responsavel'],
  },
  frequencia: {
    rotulo: 'Frequência', perfis: EQUIPE,
    colunas: ['atividade_id', 'beneficiario_id', 'beneficiario_cpf', 'status', 'justificativa'],
    extras: ['data', 'projeto', 'atividade', 'beneficiario_nome'],
  },
  projeto: {
    rotulo: 'Projetos', perfis: TODOS,
    colunas: ['codigo', 'nome', 'descricao', 'objetivos', 'unidade', 'responsavel_email', 'data_inicio', 'data_fim', 'status'],
    extras: ['responsavel'],
  },
  voluntario: {
    rotulo: 'Voluntários', perfis: EQUIPE,
    colunas: ['nome', 'cpf', 'telefone', 'email', 'area_atuacao', 'disponibilidade'], extras: ['situacao', 'data_cadastro'],
  },
  patrimonio: {
    rotulo: 'Patrimônio', perfis: TODOS,
    colunas: ['codigo', 'nome', 'categoria', 'estado_conservacao', 'unidade', 'espaco_id', 'data_aquisicao'],
    extras: ['situacao', 'espaco'],
  },
  unidade: {
    rotulo: 'Unidades', perfis: TODOS, colunas: ['nome', 'endereco'], extras: ['status'],
  },
});

// Dashboards (RF18): cada um chama o mesmo service da tela, então os números do CSV são os da tela.
const servico = (nome) => require(`./${nome}`);
const TIPOS_DASHBOARD = Object.freeze({
  dashboard_inicio: { rotulo: 'Dashboard Início', gerar: (q, u) => servico('dashboard-geral').inicio(q, u) },
  dashboard_institucional: { rotulo: 'Dashboard Institucional', gerar: (q, u) => servico('dashboard-geral').institucional(q, u) },
  dashboard_atendimentos: { rotulo: 'Dashboard Atendimentos', gerar: (q, u) => servico('atendimentos').dashboard(q, u), projeto: true },
  dashboard_frequencia: { rotulo: 'Dashboard Frequência', gerar: (q, u) => servico('frequencia').dashboard(q, u), projeto: true },
  dashboard_beneficiarios: { rotulo: 'Dashboard Beneficiários', gerar: (q, u) => servico('beneficiarios').dashboard(q, u) },
  dashboard_patrimonio: { rotulo: 'Dashboard Patrimônio', gerar: (q, u) => servico('patrimonio').dashboard(q, u) },
  dashboard_visitas: { rotulo: 'Dashboard Visitas', gerar: (q, u) => servico('visitas').dashboard(q, u) },
  dashboard_refeicoes: { rotulo: 'Dashboard Refeições', gerar: (q, u) => servico('refeicoes').dashboard(q, u) },
  dashboard_espacos: { rotulo: 'Dashboard Espaços', gerar: (q, u) => servico('espacos').dashboard(q, u) },
  dashboard_voluntarios: { rotulo: 'Dashboard Voluntários', gerar: (q, u) => servico('voluntarios').dashboard(q, u) },
  dashboard_unidades: { rotulo: 'Dashboard Unidades', gerar: (q, u) => servico('unidades').dashboard(q, u) },
});
const COLUNAS_DASHBOARD = Object.freeze(['secao', 'chave', 'rotulo', 'valor', 'unidade_medida']);

const TIPOS = Object.freeze([...Object.keys(TIPOS_DADOS), ...Object.keys(TIPOS_DASHBOARD)]);

function ehDashboard(tipo) {
  return tipo in TIPOS_DASHBOARD;
}

function perfisDoTipo(tipo) {
  return ehDashboard(tipo) ? TODOS : TIPOS_DADOS[tipo].perfis;
}

function filtrosDoTipo(tipo) {
  if (!ehDashboard(tipo)) return repo.filtrosDoTipo(tipo);
  return ['data_inicio', 'data_fim', 'unidade_id', ...(TIPOS_DASHBOARD[tipo].projeto ? ['projeto_id'] : [])];
}

/** GET /api/relatorios/tipos — o que o perfil pode exportar, com colunas e filtros (RF38). */
function listarTipos(usuario) {
  return TIPOS.filter((tipo) => perfisDoTipo(tipo).includes(usuario.perfil)).map((tipo) => {
    const dados = TIPOS_DADOS[tipo];
    return {
      tipo,
      rotulo: dados ? dados.rotulo : TIPOS_DASHBOARD[tipo].rotulo,
      categoria: dados ? 'dados' : 'dashboard',
      colunas: dados ? dados.colunas : COLUNAS_DASHBOARD,
      colunas_extras: dados ? dados.extras : [],
      filtros: filtrosDoTipo(tipo),
      reimportavel: Boolean(dados),
    };
  });
}

/** Lê o pedido de geração (POST /api/relatorios). Todos os problemas de campo voltam juntos. */
function lerPedido(entrada, usuario) {
  const [base, periodo] = juntarValidacoes(() => {
    const v = new Validador(entrada);
    const lido = {
      tipo: v.opcao('tipo', TIPOS, { obrigatorio: true }),
      nome: v.texto('nome', { max: 150 }),
      projeto_id: v.id('projeto_id'),
    };
    const colunas = v.bruto('colunas');
    if (colunas !== undefined && colunas !== null) {
      const lista = Array.isArray(colunas) ? colunas : String(colunas).split(',');
      lido.colunas = lista.map((c) => String(c).trim()).filter(Boolean);
      if (lido.colunas.length === 0) v.erro('colunas', 'escolha pelo menos uma coluna');
    }
    v.verificar();
    return lido;
  }, () => lerPeriodo(entrada));

  const { tipo } = base;
  if (!perfisDoTipo(tipo).includes(usuario.perfil)) throw new ErroSemPermissao('Seu perfil não pode exportar este relatório');

  const campos = {};
  const aceitos = filtrosDoTipo(tipo);
  const filtros = { ...periodo, projeto_id: base.projeto_id ?? null };
  for (const filtro of ['data_inicio', 'data_fim', 'unidade_id', 'projeto_id']) {
    if (filtros[filtro] !== null && filtros[filtro] !== undefined && !aceitos.includes(filtro)) {
      campos[filtro] = `este relatório não filtra por ${filtro}`;
    }
  }

  let colunas = ehDashboard(tipo) ? [...COLUNAS_DASHBOARD] : [...TIPOS_DADOS[tipo].colunas];
  if (base.colunas) {
    if (ehDashboard(tipo)) {
      campos.colunas = 'o relatório de dashboard tem colunas fixas';
    } else {
      const possiveis = [...TIPOS_DADOS[tipo].colunas, ...TIPOS_DADOS[tipo].extras];
      const desconhecidas = base.colunas.filter((c) => !possiveis.includes(c));
      if (desconhecidas.length) campos.colunas = `colunas desconhecidas: ${desconhecidas.join(', ')}`;
      else colunas = possiveis.filter((c) => base.colunas.includes(c)); // ordem fixa, sem repetidas
    }
  }
  if (Object.keys(campos).length > 0) throw new ErroValidacao('Dados inválidos', campos);
  return { tipo, nome: base.nome, filtros, colunas };
}

/** Linhas do relatório: dados do banco, ou os números do dashboard. */
async function montarLinhas({ tipo, filtros }, usuario) {
  if (ehDashboard(tipo)) {
    const query = Object.fromEntries(Object.entries(filtros).filter(([, valor]) => valor !== null && valor !== undefined));
    const painel = await TIPOS_DASHBOARD[tipo].gerar(query, usuario);
    const corpo = painel.kpis ? painel : painel.dados; // o resumo de beneficiários vem dentro de `dados`
    const linhas = (corpo.kpis || []).map((k) => ({
      secao: 'Indicadores', chave: k.chave, rotulo: k.rotulo, valor: k.valor, unidade_medida: k.unidade_medida,
    }));
    for (const g of corpo.graficos || []) {
      for (const ponto of g.series) linhas.push({ secao: g.titulo, chave: g.chave, rotulo: ponto.rotulo, valor: ponto.valor, unidade_medida: null });
    }
    return { linhas, periodo: corpo.periodo || filtros };
  }

  const linhas = await repo.linhasDoTipo(pool, tipo, filtros, LIMITE_LINHAS);
  if (linhas.length > LIMITE_LINHAS) {
    throw new ErroValidacao('Relatório grande demais', {
      linhas: `no máximo ${LIMITE_LINHAS} linhas por relatório; filtre por período ou unidade`,
    });
  }
  if (usuario.perfil !== 'admin') {
    for (const linha of linhas) {
      for (const coluna of COLUNAS_CPF) if (linha[coluna]) linha[coluna] = mascararCpf(linha[coluna]);
    }
  }
  return { linhas, periodo: filtros };
}

function rotuloDoTipo(tipo) {
  return ehDashboard(tipo) ? TIPOS_DASHBOARD[tipo].rotulo : TIPOS_DADOS[tipo].rotulo;
}

/** Converte filtros e colunas guardados como texto JSON. */
function apresentar(linha) {
  if (!linha) return linha;
  const { conteudo, ...resto } = linha;
  const json = (texto) => {
    try {
      return texto ? JSON.parse(texto) : null;
    } catch {
      return null;
    }
  };
  return { ...resto, filtros: json(resto.filtros), colunas: json(resto.colunas), reimportavel: !ehDashboard(resto.tipo) };
}

/** POST /api/relatorios (RF35): gera, guarda e devolve o registro. */
async function gerar(entrada, usuario) {
  const pedido = lerPedido(entrada, usuario);
  const { linhas, periodo } = await montarLinhas(pedido, usuario);
  const conteudo = gerarCsv(pedido.colunas, linhas);
  const intervalo = periodo.data_inicio || periodo.data_fim
    ? ` (${periodo.data_inicio || '…'} a ${periodo.data_fim || '…'})` : '';
  const nome = pedido.nome || `${rotuloDoTipo(pedido.tipo)}${intervalo}`;

  return comTransacao(async (client) => {
    const id = await repo.inserir(client, {
      usuario_id: usuario.id,
      nome,
      tipo: pedido.tipo,
      periodo_inicio: periodo.data_inicio ?? null,
      periodo_fim: periodo.data_fim ?? null,
      filtros: pedido.filtros,
      colunas: pedido.colunas,
      conteudo,
      linhas: linhas.length,
      tamanho_bytes: Buffer.byteLength(conteudo, 'utf8'),
    });
    await registrarAuditoria(client, {
      usuarioId: usuario.id, acao: 'exportar', entidade: 'relatorio', entidadeId: id,
      detalhes: { tipo: pedido.tipo, filtros: pedido.filtros, linhas: linhas.length },
    });
    return apresentar(await repo.buscarPorId(client, id));
  });
}

/** GET /api/relatorios (RF36): os relatórios gerados, mais recentes primeiro. */
async function listar(query = {}, usuario) {
  const [tipo, paginacao] = juntarValidacoes(() => {
    const v = new Validador(query);
    const lido = v.opcao('tipo', TIPOS) ?? null;
    v.verificar();
    return lido;
  }, () => lerPaginacao(query));
  const tiposPermitidos = TIPOS.filter((t) => perfisDoTipo(t).includes(usuario.perfil));
  const filtros = {
    tipo,
    usuario_id: usuario.perfil === 'admin' ? null : usuario.id,
    tipos_permitidos: usuario.perfil === 'admin' ? null : tiposPermitidos,
  };
  const [linhas, total] = await Promise.all([repo.listar(pool, filtros, paginacao), repo.contar(pool, filtros)]);
  return { dados: linhas.map(apresentar), paginacao: montarPaginacao(paginacao, total) };
}

/** Busca um relatório que o usuário pode ver. De outra pessoa ou incompatível com o perfil atual = 404. */
async function buscarVisivel(idBruto, usuario, opcoes) {
  const id = validarId(idBruto);
  const relatorio = await repo.buscarPorId(pool, id, opcoes);
  if (
    !relatorio
    || (usuario.perfil !== 'admin' && relatorio.usuario_id !== usuario.id)
    || !perfisDoTipo(relatorio.tipo).includes(usuario.perfil)
  ) {
    throw new ErroNaoEncontrado('Relatório não encontrado');
  }
  return relatorio;
}

/** Se um ex-admin teve o perfil reduzido, mascara eventuais CPFs completos gravados em relatórios antigos. */
function sanitizarConteudoPorPerfil(relatorio, usuario) {
  const texto = relatorio.conteudo || '';
  if (!texto || usuario.perfil === 'admin' || ehDashboard(relatorio.tipo)) return texto;
  const definicao = TIPOS_DADOS[relatorio.tipo];
  if (!definicao || !definicao.colunas.some((c) => COLUNAS_CPF.includes(c))) return texto;

  const { cabecalho, linhas } = lerCsv(texto);
  const indicesCpf = cabecalho
    .map((c, idx) => (COLUNAS_CPF.includes(c) ? idx : -1))
    .filter((idx) => idx >= 0);
  if (indicesCpf.length === 0) return texto;

  const temCpfAberto = linhas.some(({ valores }) =>
    indicesCpf.some((idx) => valores[idx] && !String(valores[idx]).includes('*')));
  if (!temCpfAberto) return texto;

  const objetos = linhas.map(({ valores }) => {
    const obj = Object.fromEntries(cabecalho.map((c, i) => [c, valores[i] ?? '']));
    for (const coluna of COLUNAS_CPF) {
      if (obj[coluna] && !String(obj[coluna]).includes('*')) obj[coluna] = mascararCpf(obj[coluna]);
    }
    return obj;
  });
  return gerarCsv(cabecalho, objetos);
}

/** GET /api/relatorios/:id (RF37): o registro + as primeiras linhas do arquivo, para ver na tela. */
async function obter(idBruto, usuario) {
  const relatorio = await buscarVisivel(idBruto, usuario, { comConteudo: true });
  const conteudoSeguro = sanitizarConteudoPorPerfil(relatorio, usuario);
  const { cabecalho, linhas } = lerCsv(conteudoSeguro);
  return {
    ...apresentar(relatorio),
    previa: {
      cabecalho,
      linhas: linhas.slice(0, LINHAS_PREVIA).map(({ valores }) => Object.fromEntries(cabecalho.map((c, i) => [c, valores[i] ?? '']))),
    },
  };
}

/** Nome de arquivo seguro: sem acento, só letras, números e hífen. */
function nomeDoArquivo(nome, id) {
  const base = String(nome).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-|-$/g, '').toLowerCase().slice(0, 80);
  return `${base || 'relatorio'}-${id}.csv`;
}

/** GET /api/relatorios/:id/arquivo: o CSV guardado, igual ao que foi gerado (com proteção LGPD pós-rebaixamento). */
async function arquivo(idBruto, usuario) {
  const relatorio = await buscarVisivel(idBruto, usuario, { comConteudo: true });
  return { nome: nomeDoArquivo(relatorio.nome, relatorio.id), conteudo: sanitizarConteudoPorPerfil(relatorio, usuario) };
}

module.exports = {
  listarTipos, gerar, listar, obter, arquivo, nomeDoArquivo, TIPOS_DADOS, TIPOS_DASHBOARD, COLUNAS_DASHBOARD, LIMITE_LINHAS,
};
