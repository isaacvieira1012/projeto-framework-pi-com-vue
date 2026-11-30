// Cabeçalhos HTTP de segurança (equivalente enxuto ao Helmet, sem dependências externas)
// e proteção anti-CSRF por verificação de Origin / Sec-Fetch-Site em rotas que alteram estado.
const { nodeEnv, appUrl } = require('../config/env');
const { ErroSemPermissao } = require('../utils/erros');

const CSP_PADRAO = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

const METODOS_MUTACAO = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function hostPermitido(req) {
  const hostReq = (req.get('host') || '').trim().toLowerCase();
  if (hostReq) return hostReq;
  try {
    return new URL(appUrl).host.toLowerCase();
  } catch {
    return '';
  }
}

function cabecalhosSeguranca(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');

  if (nodeEnv === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  // O Swagger UI usa scripts/estilos inline próprios; nas demais rotas aplicamos CSP estrita.
  if (!req.path.startsWith('/api/docs')) {
    res.setHeader('Content-Security-Policy', CSP_PADRAO);
  }

  next();
}

/**
 * Bloqueia mutações cross-site (ex.: formulário multipart/form-data disparado de outro domínio ou subdomínio).
 * Requisições sem Origin/Sec-Fetch-Site (clientes não-navegador / testes Supertest) seguem normalmente.
 */
function verificarOrigem(req, res, next) {
  if (!METODOS_MUTACAO.has(req.method)) return next();

  const secFetchSite = (req.get('sec-fetch-site') || '').trim().toLowerCase();
  if (secFetchSite === 'cross-site') {
    return next(new ErroSemPermissao('Requisição entre sites bloqueada por segurança'));
  }

  const origin = req.get('origin');
  if (origin) {
    let hostOrigem;
    try {
      hostOrigem = new URL(origin).host.toLowerCase();
    } catch {
      return next(new ErroSemPermissao('Origem da requisição inválida'));
    }
    const esperado = hostPermitido(req);
    if (!esperado || hostOrigem !== esperado) {
      return next(new ErroSemPermissao('Origem da requisição não permitida'));
    }
  }

  return next();
}

module.exports = { cabecalhosSeguranca, verificarOrigem, CSP_PADRAO };
