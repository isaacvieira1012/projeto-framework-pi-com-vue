// Tela "Histórico" (SPEC-auditoria.md, D12, RNF13): só leitura do log_auditoria, para admin e supervisor.
const { pool } = require('../config/database');
const { Validador, validarId, juntarValidacoes, dataDeHoje } = require('../utils/validacao');
const { lerPaginacao, montarPaginacao } = require('../utils/paginacao');
const { lerPeriodo } = require('../utils/periodo');
const { ACOES } = require('../utils/auditoria');
const { ErroNaoEncontrado } = require('../utils/erros');
const repo = require('../repositories/auditoria');

// Entidades que os módulos gravam (nomes das tabelas).
const ENTIDADES = Object.freeze([
  'usuario', 'unidade', 'projeto', 'atividade', 'categoria', 'beneficiario', 'beneficiario_projeto', 'atendimento',
  'frequencia', 'patrimonio', 'espaco', 'utilizacao_espaco', 'voluntario', 'participacao_voluntario', 'visita',
  'refeicao', 'importacao_csv', 'relatorio',
]);
const DIAS_PADRAO = 30;

function diasAtras(dias) {
  const data = new Date();
  data.setDate(data.getDate() - dias);
  return dataDeHoje(data);
}

/** a***@dominio.com — para o supervisor não ver e-mails tentados no login (regra 4). */
function mascararEmail(email) {
  if (typeof email !== 'string' || !email.includes('@')) return email;
  const [usuario, dominio] = email.split('@');
  return `${usuario.slice(0, 1)}***@${dominio}`;
}

/** Converte `detalhes` (texto) em objeto; linha antiga que não é JSON volta em `detalhes_texto` (regra 3). */
function apresentar(linha, usuario) {
  const { detalhes, ...resto } = linha;
  let objeto = null;
  let texto;
  if (detalhes !== null) {
    try {
      objeto = JSON.parse(detalhes);
    } catch {
      texto = detalhes;
    }
  }
  if (objeto && linha.acao === 'login_falhou' && usuario.perfil !== 'admin') {
    objeto = { ...objeto, email: mascararEmail(objeto.email) };
  }
  return texto === undefined ? { ...resto, detalhes: objeto } : { ...resto, detalhes: null, detalhes_texto: texto };
}

/** Lista, mais recentes primeiro. Sem período, mostra os últimos 30 dias (regra 5). */
async function listar(query = {}, usuario) {
  const [filtros, periodo, paginacao] = juntarValidacoes(() => {
    const v = new Validador(query);
    const lido = {
      usuario_id: v.id('usuario_id'),
      acao: v.opcao('acao', ACOES),
      entidade: v.opcao('entidade', ENTIDADES),
      entidade_id: v.id('entidade_id'),
    };
    v.verificar();
    return lido;
  }, () => lerPeriodo(query), () => lerPaginacao(query));

  const semPeriodo = periodo.data_inicio === null && periodo.data_fim === null;
  const criterios = {
    ...filtros,
    data_inicio: semPeriodo ? diasAtras(DIAS_PADRAO) : periodo.data_inicio,
    data_fim: periodo.data_fim,
  };
  const [linhas, total] = await Promise.all([repo.listar(pool, criterios, paginacao), repo.contar(pool, criterios)]);
  return { dados: linhas.map((linha) => apresentar(linha, usuario)), paginacao: montarPaginacao(paginacao, total) };
}

async function obter(idBruto, usuario) {
  const id = validarId(idBruto);
  const linha = await repo.buscarPorId(pool, id);
  if (!linha) throw new ErroNaoEncontrado('Registro de auditoria não encontrado');
  return apresentar(linha, usuario);
}

module.exports = { listar, obter, ENTIDADES, mascararEmail };
