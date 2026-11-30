// Erros da aplicação e conversão padronizada de falhas (inclusive códigos SQLSTATE do PostgreSQL).
// O middleware de erros usa `converterErro` para devolver { erro: { codigo, mensagem, campos? } } (SPEC.md §7.3),
// e os services (ex.: importação CSV) podem chamá-lo sem acoplamento inverso com `middlewares/`.

class ErroAplicacao extends Error {
  constructor(status, codigo, mensagem, campos) {
    super(mensagem);
    this.name = this.constructor.name;
    this.status = status;
    this.codigo = codigo;
    if (campos && Object.keys(campos).length > 0) {
      this.campos = campos;
    }
  }
}

class ErroValidacao extends ErroAplicacao {
  constructor(mensagem = 'Dados inválidos', campos) {
    super(400, 'VALIDACAO', mensagem, campos);
  }
}

class ErroNaoAutenticado extends ErroAplicacao {
  constructor(mensagem = 'É preciso entrar no sistema', codigo = 'NAO_AUTENTICADO') {
    super(401, codigo, mensagem);
  }
}

class ErroSemPermissao extends ErroAplicacao {
  constructor(mensagem = 'Seu perfil não tem permissão para esta ação', codigo = 'SEM_PERMISSAO') {
    super(403, codigo, mensagem);
  }
}

class ErroNaoEncontrado extends ErroAplicacao {
  constructor(mensagem = 'Registro não encontrado') {
    super(404, 'NAO_ENCONTRADO', mensagem);
  }
}

class ErroConflito extends ErroAplicacao {
  constructor(mensagem = 'Conflito com um registro existente', campos) {
    super(409, 'CONFLITO', mensagem, campos);
  }
}

class ErroLimite extends ErroAplicacao {
  constructor(mensagem = 'Muitas tentativas. Tente novamente mais tarde') {
    super(429, 'MUITAS_TENTATIVAS', mensagem);
  }
}

// Códigos de erro do PostgreSQL que viram resposta 4xx em vez de 500.
const ERROS_POSTGRES = Object.freeze({
  23505: { status: 409, codigo: 'CONFLITO', mensagem: 'Já existe um registro com estes dados' },
  23503: { status: 409, codigo: 'CONFLITO', mensagem: 'Registro vinculado ou referência inexistente' },
  23502: { status: 400, codigo: 'VALIDACAO', mensagem: 'Campo obrigatório ausente' },
  23514: { status: 400, codigo: 'VALIDACAO', mensagem: 'Valor fora dos permitidos' },
  '22P02': { status: 400, codigo: 'VALIDACAO', mensagem: 'Valor em formato inválido' },
  22003: { status: 400, codigo: 'VALIDACAO', mensagem: 'Número fora do limite permitido' },
  22007: { status: 400, codigo: 'VALIDACAO', mensagem: 'Data ou hora em formato inválido' },
  22008: { status: 400, codigo: 'VALIDACAO', mensagem: 'Data ou hora fora do intervalo válido' },
});

const ERRO_INTERNO = Object.freeze({
  status: 500,
  codigo: 'ERRO_INTERNO',
  mensagem: 'Erro interno do servidor',
});

/** Converte qualquer erro em { status, codigo, mensagem, campos? } sem expor detalhes internos. */
function converterErro(erro) {
  if (erro instanceof ErroAplicacao) {
    return { status: erro.status, codigo: erro.codigo, mensagem: erro.message, campos: erro.campos };
  }

  // Erros do express.json() / express.text() (body-parser).
  if (erro && erro.type === 'entity.parse.failed') {
    return { status: 400, codigo: 'VALIDACAO', mensagem: 'O corpo da requisição não é um JSON válido' };
  }
  if (erro && erro.type === 'entity.too.large') {
    return { status: 413, codigo: 'CORPO_MUITO_GRANDE', mensagem: 'O corpo da requisição passa do limite permitido' };
  }

  if (erro && erro.code && Object.prototype.hasOwnProperty.call(ERROS_POSTGRES, erro.code)) {
    return { ...ERROS_POSTGRES[erro.code] };
  }

  return { ...ERRO_INTERNO };
}

module.exports = {
  ErroAplicacao,
  ErroValidacao,
  ErroNaoAutenticado,
  ErroSemPermissao,
  ErroNaoEncontrado,
  ErroConflito,
  ErroLimite,
  converterErro,
};
