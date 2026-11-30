// Validadores próprios (SPEC.md §7.4, decisão Q3). Uso típico em um service:
//
//   const v = new Validador(entrada);
//   const dados = {
//     nome: v.texto('nome', { obrigatorio: true, max: 120 }),
//     data_inicio: v.data('data_inicio', { obrigatorio: true }),
//     data_fim: v.data('data_fim'),
//     status: v.opcao('status', STATUS_PROJETO, { obrigatorio: true }),
//   };
//   v.intervalo('data_inicio', dados.data_inicio, 'data_fim', dados.data_fim);
//   v.verificar(); // lança ErroValidacao com TODOS os campos inválidos de uma vez
//
// Convenção de retorno de cada método:
//   campo ausente no objeto     → undefined (num PUT, "não mexer")
//   null, '' ou só espaços      → null      ("apagar", quando o campo é opcional)
//   valor válido                → o valor normalizado (texto aparado, número, e-mail em minúsculas...)
//   valor inválido              → undefined, e o erro fica registrado
const { ErroValidacao } = require('./erros');

const MAIOR_INTEGER = 2147483647; // limite da coluna INTEGER do Postgres
const REGEX_DATA = /^\d{4}-\d{2}-\d{2}$/;
const REGEX_HORA = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
const REGEX_INTEIRO = /^-?\d+$/;
const REGEX_DECIMAL = /^-?\d+(\.\d+)?$/;
const REGEX_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Data de hoje no fuso do servidor, como 'YYYY-MM-DD'. */
function dataDeHoje(agora = new Date()) {
  const ano = agora.getFullYear();
  const mes = String(agora.getMonth() + 1).padStart(2, '0');
  const dia = String(agora.getDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
}

/** true se o valor (número ou texto só com dígitos) é um id válido: de 1 até o limite do INTEGER. */
function ehId(valor) {
  const formatoOk = Number.isInteger(valor) || (typeof valor === 'string' && /^\d+$/.test(valor.trim()));
  return formatoOk && Number(valor) >= 1 && Number(valor) <= MAIOR_INTEGER;
}

/** true se o texto é uma data que existe no calendário, no formato 'YYYY-MM-DD'. */
function ehDataReal(texto) {
  if (typeof texto !== 'string' || !REGEX_DATA.test(texto)) return false;
  const [ano, mes, dia] = texto.split('-').map(Number);
  const data = new Date(Date.UTC(ano, mes - 1, dia));
  return data.getUTCFullYear() === ano && data.getUTCMonth() === mes - 1 && data.getUTCDate() === dia;
}

class Validador {
  constructor(entrada, opcoes = {}) {
    const ehObjeto = entrada !== null && typeof entrada === 'object' && !Array.isArray(entrada);
    this.entrada = ehObjeto ? entrada : {};
    this.hoje = opcoes.hoje || dataDeHoje();
    this.erros = {};
  }

  /** Registra um erro (o primeiro de cada campo vale) e devolve undefined. */
  erro(campo, mensagem) {
    if (!(campo in this.erros)) {
      this.erros[campo] = mensagem;
    }
    return undefined;
  }

  get temErros() {
    return Object.keys(this.erros).length > 0;
  }

  /** Lança ErroValidacao com todos os campos inválidos, se houver algum. */
  verificar(mensagem = 'Dados inválidos') {
    if (this.temErros) {
      throw new ErroValidacao(mensagem, { ...this.erros });
    }
  }

  bruto(campo) {
    if (!Object.prototype.hasOwnProperty.call(this.entrada, campo)) return undefined;
    const valor = this.entrada[campo];
    if (valor === null) return null;
    if (typeof valor === 'string' && valor.trim() === '') return null;
    return valor;
  }

  // Devolve true quando não há valor para validar (e registra "obrigatório" se for o caso).
  semValor(campo, valor, obrigatorio) {
    if (valor === undefined || valor === null) {
      if (obrigatorio) this.erro(campo, 'obrigatório');
      return true;
    }
    return false;
  }

  texto(campo, { obrigatorio = false, min, max } = {}) {
    const valor = this.bruto(campo);
    if (this.semValor(campo, valor, obrigatorio)) return valor;
    if (typeof valor !== 'string') return this.erro(campo, 'deve ser texto');
    const texto = valor.trim();
    if (max !== undefined && texto.length > max) return this.erro(campo, `máximo de ${max} caracteres`);
    if (min !== undefined && texto.length < min) return this.erro(campo, `mínimo de ${min} caracteres`);
    return texto;
  }

  inteiro(campo, { obrigatorio = false, min, max = MAIOR_INTEGER } = {}) {
    const valor = this.bruto(campo);
    if (this.semValor(campo, valor, obrigatorio)) return valor;
    const ehTextoInteiro = typeof valor === 'string' && REGEX_INTEIRO.test(valor.trim());
    if (!Number.isInteger(valor) && !ehTextoInteiro) return this.erro(campo, 'deve ser um número inteiro');
    const numero = Number(valor);
    if (min !== undefined && numero < min) return this.erro(campo, `deve ser no mínimo ${min}`);
    if (numero > max) return this.erro(campo, `deve ser no máximo ${max}`);
    if (numero < -MAIOR_INTEGER - 1) return this.erro(campo, 'número fora do limite');
    return numero;
  }

  /** Inteiro de 1 até o limite do INTEGER: ids e chaves estrangeiras. */
  id(campo, { obrigatorio = false } = {}) {
    const valor = this.bruto(campo);
    if (this.semValor(campo, valor, obrigatorio)) return valor;
    if (!ehId(valor)) return this.erro(campo, 'deve ser um identificador (inteiro positivo)');
    return Number(valor);
  }

  decimal(campo, { obrigatorio = false, min, max, casas } = {}) {
    const valor = this.bruto(campo);
    if (this.semValor(campo, valor, obrigatorio)) return valor;
    const texto = typeof valor === 'number' ? String(valor) : (typeof valor === 'string' ? valor.trim() : '');
    if (!Number.isFinite(Number(texto)) || !REGEX_DECIMAL.test(texto)) {
      return this.erro(campo, 'deve ser um número (use ponto para decimais)');
    }
    const numero = Number(texto);
    if (casas !== undefined) {
      const decimais = (texto.split('.')[1] || '').length;
      if (decimais > casas) return this.erro(campo, `no máximo ${casas} casas decimais`);
    }
    if (min !== undefined && numero < min) return this.erro(campo, `deve ser no mínimo ${min}`);
    if (max !== undefined && numero > max) return this.erro(campo, `deve ser no máximo ${max}`);
    return numero;
  }

  booleano(campo, { obrigatorio = false } = {}) {
    const valor = this.bruto(campo);
    if (this.semValor(campo, valor, obrigatorio)) return valor;
    if (valor === true || valor === 'true') return true;
    if (valor === false || valor === 'false') return false;
    return this.erro(campo, 'deve ser true ou false');
  }

  data(campo, { obrigatorio = false, naoFutura = false, minima } = {}) {
    const valor = this.bruto(campo);
    if (this.semValor(campo, valor, obrigatorio)) return valor;
    const texto = typeof valor === 'string' ? valor.trim() : valor;
    if (!ehDataReal(texto)) return this.erro(campo, 'data inválida (use AAAA-MM-DD)');
    if (naoFutura && texto > this.hoje) return this.erro(campo, 'não pode ser no futuro');
    if (minima && texto < minima) return this.erro(campo, `não pode ser antes de ${minima}`);
    return texto;
  }

  hora(campo, { obrigatorio = false } = {}) {
    const valor = this.bruto(campo);
    if (this.semValor(campo, valor, obrigatorio)) return valor;
    const texto = typeof valor === 'string' ? valor.trim() : '';
    if (!REGEX_HORA.test(texto)) return this.erro(campo, 'hora inválida (use HH:MM)');
    return texto.slice(0, 5);
  }

  email(campo, { obrigatorio = false, max = 150 } = {}) {
    const valor = this.bruto(campo);
    if (this.semValor(campo, valor, obrigatorio)) return valor;
    if (typeof valor !== 'string') return this.erro(campo, 'deve ser texto');
    const email = valor.trim().toLowerCase();
    if (email.length > max) return this.erro(campo, `máximo de ${max} caracteres`);
    if (!REGEX_EMAIL.test(email)) return this.erro(campo, 'e-mail inválido');
    return email;
  }

  opcao(campo, valoresPermitidos, { obrigatorio = false } = {}) {
    const valor = this.bruto(campo);
    if (this.semValor(campo, valor, obrigatorio)) return valor;
    const texto = typeof valor === 'string' ? valor.trim() : valor;
    if (!valoresPermitidos.includes(texto)) {
      return this.erro(campo, `valor inválido; use: ${valoresPermitidos.join(', ')}`);
    }
    return texto;
  }

  /** Lista de ids sem repetição (por exemplo, categoria_ids). */
  listaDeIds(campo, { obrigatorio = false, maxItens = 100 } = {}) {
    const valor = this.bruto(campo);
    if (this.semValor(campo, valor, obrigatorio)) return valor;
    if (!Array.isArray(valor)) return this.erro(campo, 'deve ser uma lista');
    if (maxItens !== undefined && valor.length > maxItens) {
      return this.erro(campo, `no máximo ${maxItens} itens`);
    }
    if (!valor.every(ehId)) return this.erro(campo, 'deve conter só identificadores (inteiros positivos)');
    return [...new Set(valor.map(Number))];
  }

  /** Registra erro em `campoFim` se as duas datas existem e o fim vem antes do início. */
  intervalo(campoInicio, inicio, campoFim, fim) {
    if (typeof inicio === 'string' && typeof fim === 'string' && fim < inicio) {
      this.erro(campoFim, `não pode ser antes de ${campoInicio}`);
    }
  }
}

/**
 * Roda vários leitores que podem lançar ErroValidacao (ex.: lerPaginacao, lerPeriodo, filtros do módulo)
 * e junta todos os campos inválidos em um único ErroValidacao (SPEC.md §7.4).
 * Devolve a lista de resultados na mesma ordem dos leitores.
 */
function juntarValidacoes(...leitores) {
  const campos = {};
  const resultados = leitores.map((ler) => {
    try {
      return ler();
    } catch (erro) {
      if (!(erro instanceof ErroValidacao)) throw erro;
      Object.assign(campos, erro.campos);
      return undefined;
    }
  });
  if (Object.keys(campos).length > 0) {
    throw new ErroValidacao('Dados inválidos', campos);
  }
  return resultados;
}

/** Valida o `:id` da URL. Lança ErroValidacao (400) se não for um inteiro positivo dentro do limite. */
function validarId(valor, campo = 'id') {
  const v = new Validador({ [campo]: valor });
  const id = v.id(campo, { obrigatorio: true });
  v.verificar('Identificador inválido');
  return id;
}

module.exports = { Validador, validarId, juntarValidacoes, dataDeHoje, ehDataReal, MAIOR_INTEGER };
