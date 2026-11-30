// Rotas da importação de CSV (SPEC-importacao-csv.md). Só admin e supervisor.
//   POST /api/importar-csv       → o envio do pop-up "Enviar CSV" do front (multipart/form-data com `arquivo` e
//                                  `tabela`). Com `previa=true` só valida; sem ele importa tudo ou nada.
//   GET  /api/importacao/tabelas → tabelas aceitas e as colunas de cada uma
//   GET  /api/importacao         → histórico de importações
//   GET  /api/importacao/:id/arquivo → baixa o arquivo original enviado (migration 019)
const express = require('express');
const multer = require('multer');
const { autenticar, permitir } = require('../middlewares/autenticacao');
const { limitarPorIp } = require('../utils/limitador');
const { ErroAplicacao, ErroValidacao } = require('../utils/erros');
const controller = require('../controllers/importacao');

const LIMITE_BYTES = 10 * 1024 * 1024; // 10 MB, o mesmo das telas
const GESTAO = ['admin', 'supervisor'];
const limiteImportacaoIp = limitarPorIp({
  max: 30,
  janelaMs: 15 * 60 * 1000,
  mensagem: 'Muitas importações seguidas deste endereço. Aguarde alguns minutos',
});

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: LIMITE_BYTES, files: 1, fields: 10 } });

/** Multer → erros no formato da API (413 para arquivo grande, 400 para o resto). */
function receberArquivo(req, res, next) {
  upload.single('arquivo')(req, res, (erro) => {
    if (!erro) return next();
    if (erro.code === 'LIMIT_FILE_SIZE') {
      return next(new ErroAplicacao(413, 'CORPO_MUITO_GRANDE', 'O arquivo passa do limite de 10 MB'));
    }
    if (erro instanceof multer.MulterError) {
      return next(new ErroValidacao('Envio de arquivo inválido', { arquivo: 'envie um único arquivo no campo "arquivo"' }));
    }
    return next(erro);
  });
}

const importacao = express.Router();
importacao.use(autenticar, permitir(...GESTAO));
importacao.get('/tabelas', controller.tabelas);
importacao.get('/', controller.listar);
importacao.get('/:id/arquivo', controller.arquivo);

const formulario = express.Router();
formulario.post('/', autenticar, permitir(...GESTAO), limiteImportacaoIp, receberArquivo, controller.formulario);

module.exports = { importacao, formulario };
