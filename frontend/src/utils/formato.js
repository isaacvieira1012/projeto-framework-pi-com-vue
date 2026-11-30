export const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
export const MESES_LONGOS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro',
  'Outubro', 'Novembro', 'Dezembro'];

const doisDigitos = (n) => String(n).padStart(2, '0');
export const isoLocal = (d) => `${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}-${doisDigitos(d.getDate())}`;

export function formatarData(valor) {
  if (!valor) return '—';
  const [ano, mes, dia] = String(valor).slice(0, 10).split('-');
  return `${dia}/${mes}/${ano}`;
}

export function formatarDataHora(valor) {
  if (!valor) return '—';
  return new Date(valor).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

export function rotuloMes(valor, { comAno = false } = {}) {
  const [ano, mes] = String(valor).split('-');
  const nome = MESES[Number(mes) - 1] || valor;
  return comAno && ano ? `${nome}/${ano.slice(2)}` : nome;
}

export function nomeMes(valor) {
  const [ano, mes] = String(valor).split('-');
  return `${MESES_LONGOS[Number(mes) - 1]} / ${ano}`;
}

export function mesAnterior(valor) {
  const [ano, mes] = valor.split('-').map(Number);
  return mes === 1 ? `${ano - 1}-12` : `${ano}-${doisDigitos(mes - 1)}`;
}

export function mesAtual() {
  const hoje = new Date();
  return `${hoje.getFullYear()}-${doisDigitos(hoje.getMonth() + 1)}`;
}

export function periodoDias(dias) {
  const fim = new Date();
  const inicio = new Date();
  inicio.setDate(inicio.getDate() - (dias - 1));
  return { data_inicio: isoLocal(inicio), data_fim: isoLocal(fim) };
}

export function periodoMes(valor) {
  const [ano, mes] = valor.split('-').map(Number);
  return { data_inicio: `${ano}-${doisDigitos(mes)}-01`, data_fim: isoLocal(new Date(ano, mes, 0)) };
}

export function ultimosMeses(quantidade = 12) {
  const hoje = new Date();
  return Array.from({ length: quantidade }, (_, i) => {
    const d = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1);
    return { valor: `${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}`, rotulo: `${MESES_LONGOS[d.getMonth()]} de ${d.getFullYear()}` };
  });
}

export function iniciais(nome) {
  const partes = String(nome || '?').trim().split(/\s+/);
  return ((partes[0] || '')[0] + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase();
}

export const numero = (valor) => (valor === null || valor === undefined ? '—' : Number(valor).toLocaleString('pt-BR'));

export function valorKpi(valor, { sufixo = '', casas } = {}) {
  if (valor === null || valor === undefined) return '—';
  const arredondado = casas === undefined ? valor : Math.round(valor * 10 ** casas) / 10 ** casas;
  return `${numero(arredondado)}${sufixo}`;
}

export function porcento(fracao) {
  if (fracao === null || fracao === undefined) return '—';
  return `${String(Math.round(fracao * 1000) / 10).replace('.', ',')}%`;
}

export const ouTraco = (valor) => (valor === null || valor === undefined || valor === '' ? '—' : valor);
