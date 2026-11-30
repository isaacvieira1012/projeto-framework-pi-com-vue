// Limitador em memória por janela deslizante com teto máximo de chaves (evita vazamento de RAM / OOM DoS).
const { nodeEnv } = require('../config/env');
const { ErroLimite } = require('./erros');

const MAX_CHAVES_PADRAO = 10000;

class LimitadorJanela {
  constructor({ maxTentativas, janelaMs, maxChaves = MAX_CHAVES_PADRAO, agora = () => Date.now() }) {
    this.maxTentativas = maxTentativas;
    this.janelaMs = janelaMs;
    this.maxChaves = maxChaves;
    this.agora = agora;
    this.registros = new Map();
    this.ultimaVarredura = 0;
  }

  expurgarExpirados(instante) {
    // Varre chaves vencidas periodicamente ou quando o mapa atinge o teto.
    if (this.registros.size < this.maxChaves && instante - this.ultimaVarredura < this.janelaMs) {
      return;
    }
    this.ultimaVarredura = instante;
    for (const [chave, eventos] of this.registros.entries()) {
      const ativos = eventos.filter((t) => instante - t < this.janelaMs);
      if (ativos.length === 0) this.registros.delete(chave);
      else this.registros.set(chave, ativos);
    }
    while (this.registros.size >= this.maxChaves) {
      const maisAntiga = this.registros.keys().next().value;
      if (maisAntiga === undefined) break;
      this.registros.delete(maisAntiga);
    }
  }

  consumir(chave) {
    const instante = this.agora();
    this.expurgarExpirados(instante);
    const recentes = (this.registros.get(chave) || []).filter((t) => instante - t < this.janelaMs);
    if (recentes.length >= this.maxTentativas) {
      this.registros.delete(chave);
      this.registros.set(chave, recentes);
      return false;
    }
    recentes.push(instante);
    this.registros.delete(chave);
    this.registros.set(chave, recentes);
    return true;
  }

  limpar(chave) {
    if (chave === undefined) this.registros.clear();
    else this.registros.delete(chave);
  }
}

/**
 * Middleware Express de rate limiting por IP (e sufixo opcional).
 * Nos testes automatizados (`NODE_ENV=test`), fica inativo por padrão para não interferir nas suítes
 * que disparam dezenas de requisições do mesmo IP local; passe `ativoEmTeste: true` para testar o middleware.
 */
function limitarPorIp({
  max,
  janelaMs,
  mensagem = 'Muitas requisições deste endereço. Tente novamente em instantes',
  maxChaves = MAX_CHAVES_PADRAO,
  ativoEmTeste = false,
  agora,
}) {
  const limitador = new LimitadorJanela({ maxTentativas: max, janelaMs, maxChaves, agora });
  const middleware = (req, res, next) => {
    if (nodeEnv === 'test' && !ativoEmTeste) return next();
    const ip = req.ip || (req.socket && req.socket.remoteAddress) || 'desconhecido';
    if (!limitador.consumir(ip)) {
      return next(new ErroLimite(mensagem));
    }
    return next();
  };
  middleware.limitador = limitador;
  return middleware;
}

module.exports = { LimitadorJanela, limitarPorIp, MAX_CHAVES_PADRAO };
