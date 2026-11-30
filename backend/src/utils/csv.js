// Leitura de CSV sem biblioteca (SPEC-importacao-csv regra 2): UTF-8, BOM removido, delimitador detectado
// na 1ª linha (; , ou tab), aspas duplas RFC 4180 (aspas escapadas e quebra de linha dentro de aspas),
// CRLF ou LF, linhas vazias ignoradas.

const DELIMITADORES = [';', ',', '\t'];

/** Escolhe o delimitador que mais aparece fora de aspas na primeira linha. Empate ou nenhum → ';'. */
function detectarDelimitador(texto) {
  let dentroDeAspas = false;
  const contagem = { ';': 0, ',': 0, '\t': 0 };
  for (const caractere of texto) {
    if (caractere === '"') dentroDeAspas = !dentroDeAspas;
    else if (!dentroDeAspas && (caractere === '\n' || caractere === '\r')) break;
    else if (!dentroDeAspas && caractere in contagem) contagem[caractere] += 1;
  }
  return DELIMITADORES.reduce((melhor, d) => (contagem[d] > contagem[melhor] ? d : melhor), ';');
}

/**
 * Quebra o texto em registros (listas de campos). Cada registro guarda o número da linha física
 * em que começa, para as mensagens de erro apontarem a linha certa do arquivo.
 */
function quebrarRegistros(texto, delimitador) {
  const registros = [];
  let campos = [];
  let campo = '';
  let dentroDeAspas = false;
  let linhaAtual = 1;
  let linhaInicio = 1;
  let campoTeveAspas = false;

  const fecharCampo = () => {
    campos.push(campoTeveAspas ? campo : campo.trim());
    campo = '';
    campoTeveAspas = false;
  };
  const fecharRegistro = () => {
    fecharCampo();
    const vazio = campos.length === 1 && campos[0] === '';
    if (!vazio) registros.push({ linha: linhaInicio, campos });
    campos = [];
  };

  for (let i = 0; i < texto.length; i += 1) {
    const c = texto[i];
    if (dentroDeAspas) {
      if (c === '"') {
        if (texto[i + 1] === '"') {
          campo += '"';
          i += 1;
        } else {
          dentroDeAspas = false;
        }
      } else {
        if (c === '\n') linhaAtual += 1;
        campo += c;
      }
    } else if (c === '"' && campo.trim() === '') {
      dentroDeAspas = true;
      campoTeveAspas = true;
      campo = '';
    } else if (c === delimitador) {
      fecharCampo();
    } else if (c === '\r' || c === '\n') {
      if (c === '\r' && texto[i + 1] === '\n') i += 1;
      fecharRegistro();
      linhaAtual += 1;
      linhaInicio = linhaAtual;
    } else {
      campo += c;
    }
  }
  if (campo !== '' || campos.length > 0 || campoTeveAspas) fecharRegistro();
  return registros;
}

/**
 * Lê o CSV. Devolve { delimitador, cabecalho: [..], linhas: [{ linha, valores: [..] }] }.
 * `linha` é o número da linha no arquivo (o cabeçalho é a linha 1).
 */
function lerCsv(texto) {
  const limpo = String(texto ?? '').replace(/^﻿/, '');
  const delimitador = detectarDelimitador(limpo);
  const registros = quebrarRegistros(limpo, delimitador);
  if (registros.length === 0) return { delimitador, cabecalho: [], linhas: [] };
  const [primeiro, ...resto] = registros;
  return {
    delimitador,
    cabecalho: primeiro.campos,
    linhas: resto.map((r) => ({ linha: r.linha, valores: r.campos })),
  };
}

/** Normaliza o nome de uma coluna: sem acento, minúsculo, espaços e hífens viram "_". "Data Nascimento" → "data_nascimento". */
function normalizarColuna(nome) {
  return String(nome ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

// ---------------------------------------------------------------------------------------------
// Escrita (módulo relatorios). O arquivo gerado volta pela importação sem ajuste: mesmo separador, datas
// DD/MM/AAAA e decimais com vírgula, que a importação aceita, e que o Excel em português abre como números e datas.

const SEPARADOR = ';';
const BOM = '﻿'; // faz o Excel ler os acentos como UTF-8

/**
 * Texto que planilhas (Excel/LibreOffice) executariam como fórmula/DDE ganha apóstrofo inicial (anti-CSV injection).
 * Cobre início da célula, quebras de linha seguidas de `=`, `@` ou `|`, pipe DDE e expressões aritméticas (`+10-5`),
 * preservando números com sinal (`-3,5`) e telefones internacionais (`+55 (88) 99999-0000`).
 */
function protegerFormula(texto) {
  if (/^[=@\t\r|]/.test(texto)) return `'${texto}`;
  if (/[\r\n]\s*[=@|+-]/.test(texto)) return `'${texto}`;
  if (/^[+-]/.test(texto)) {
    const ehNumeroComSinal = /^[+-]\d+([.,]\d+)?$/.test(texto);
    const ehTelefoneInternacional = /^\+\d{1,3}[\s()-]*\d[\d\s()-]{5,20}$/.test(texto);
    if (!ehNumeroComSinal && !ehTelefoneInternacional) return `'${texto}`;
  }
  return texto;
}

/** Um valor → célula: null vazio, data AAAA-MM-DD → DD/MM/AAAA, decimal com vírgula, aspas quando precisa. */
function celula(valor) {
  if (valor === null || valor === undefined) return '';
  let texto;
  if (valor instanceof Date) {
    texto = valor.toISOString().slice(0, 10).split('-').reverse().join('/');
  } else if (typeof valor === 'number') {
    texto = Number.isInteger(valor) ? String(valor) : String(valor).replace('.', ',');
  } else if (typeof valor === 'boolean') {
    texto = valor ? 'sim' : 'não';
  } else {
    texto = String(valor);
    const data = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
    texto = data ? `${data[3]}/${data[2]}/${data[1]}` : protegerFormula(texto);
  }
  return /[";\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

/** Monta o CSV: cabeçalho + uma linha por objeto, nas colunas dadas. Quebra de linha CRLF (padrão do RFC 4180). */
function gerarCsv(colunas, linhas) {
  const corpo = [colunas.join(SEPARADOR), ...linhas.map((linha) => colunas.map((c) => celula(linha[c])).join(SEPARADOR))];
  return `${BOM}${corpo.join('\r\n')}\r\n`;
}

module.exports = { lerCsv, normalizarColuna, detectarDelimitador, gerarCsv, celula };
