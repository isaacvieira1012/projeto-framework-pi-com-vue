// Recebe a requisição, chama o service e devolve a resposta. Sem regra de negócio.
const { TextDecoder } = require('util');
const { responder } = require('./responder');
const service = require('../services/importacao');

const decodificadorUtf8Estrito = new TextDecoder('utf-8', { fatal: true });

/** Bytes do upload → texto. Tenta UTF-8 estrito sem dupla alocação; se falhar (CSV salvo em ANSI/Excel), lê Latin-1. */
function decodificar(buffer) {
  try {
    return decodificadorUtf8Estrito.decode(buffer);
  } catch {
    return buffer.toString('latin1');
  }
}

function sanitizarNomeDisposition(nome) {
  return String(nome || 'arquivo.csv').replace(/[^ -~]|["\\]/g, '_');
}

/** multipart/form-data do front estático: campos `arquivo` (o .csv) e `tabela`. */
function entradaFormulario(req) {
  return {
    tabela: (req.body && req.body.tabela) || req.query.tabela,
    texto: req.file ? decodificar(req.file.buffer) : '',
    nomeArquivo: req.file ? req.file.originalname : undefined,
    bytes: req.file ? req.file.buffer : null,
  };
}

function ehPrevia(req) {
  const valor = String((req.body && req.body.previa) || req.query.previa || '').toLowerCase();
  return valor === 'true' || valor === '1';
}

module.exports = {
  tabelas: responder(async (req) => ({ dados: service.listarTabelas(req.usuario) })),
  listar: responder((req) => service.listar(req.query)),
  arquivo: async (req, res, next) => {
    try {
      const { nome, bytes } = await service.arquivo(req.params.id, req.usuario);
      res.set('Content-Type', 'text/csv; charset=utf-8');
      res.set(
        'Content-Disposition',
        `attachment; filename="${sanitizarNomeDisposition(nome)}"; filename*=UTF-8''${encodeURIComponent(nome)}`,
      );
      res.send(bytes);
    } catch (erro) {
      next(erro);
    }
  },
  formulario: async (req, res, next) => {
    try {
      const entrada = entradaFormulario(req);
      if (ehPrevia(req)) return res.status(200).json({ dados: await service.previa(entrada, req.usuario) });
      return res.status(201).json({ dados: await service.importar(entrada, req.usuario) });
    } catch (erro) {
      return next(erro);
    }
  },
};
