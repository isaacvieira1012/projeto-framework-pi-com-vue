const { nodeEnv } = require('../config/env');
const { ErroNaoEncontrado, converterErro } = require('../utils/erros');

/**
 * Último middleware do app. Nunca devolve stack, SQL ou mensagem crua do banco.
 * Precisa ter 4 parâmetros: é assim que o Express reconhece um tratador de erros.
 */
function tratarErros(erro, req, res, next) {
  if (res.headersSent) {
    return next(erro);
  }

  const convertido = converterErro(erro);
  if (convertido.status >= 500) {
    console.error(`[${req.method} ${req.originalUrl}]`, erro);
  } else if (nodeEnv !== 'test' && erro && ['23502', '23514', '22P02'].includes(erro.code)) {
    // Registra violação de constraint do banco que escapou da validação em JS sem vazar detalhes ao cliente.
    console.warn(`[${req.method} ${req.originalUrl}] Violação SQL (${erro.code}): ${erro.constraint || erro.message}`);
  }

  const corpo = { codigo: convertido.codigo, mensagem: convertido.mensagem };
  if (convertido.campos) {
    corpo.campos = convertido.campos;
  }
  return res.status(convertido.status).json({ erro: corpo });
}

/** Qualquer caminho em /api que nenhuma rota atendeu. */
function rotaNaoEncontrada(req, res, next) {
  next(new ErroNaoEncontrado('Rota não encontrada'));
}

module.exports = { tratarErros, rotaNaoEncontrada, converterErro };
