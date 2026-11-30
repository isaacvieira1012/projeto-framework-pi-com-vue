// Envio de mensagens ao usuário. Por enquanto (Q8) não há serviço de e-mail externo configurado.
// Apenas quando `NODE_ENV === 'development'` (desenvolvimento local) o link é impresso no console;
// em produção, homologação/staging ou testes o token secreto nunca é despejado em texto puro no stdout.
const { nodeEnv } = require('../config/env');

async function enviarLinkDeRecuperacao(email, link) {
  if (nodeEnv === 'development') {
    console.log(`[recuperação de senha — apenas dev] link para ${email}: ${link}`);
    return;
  }
  if (nodeEnv !== 'test') {
    console.warn(`[recuperação de senha] solicitação registrada para ${email}, mas o provedor SMTP ainda não está configurado`);
  }
}

module.exports = { enviarLinkDeRecuperacao };
