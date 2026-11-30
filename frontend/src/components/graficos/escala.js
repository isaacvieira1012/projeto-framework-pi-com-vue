export function escala(maximo, divisoes = 4) {
  if (maximo <= 0) return { teto: divisoes, passo: 1 };
  const bruto = maximo / divisoes;
  const potencia = 10 ** Math.floor(Math.log10(bruto));
  const passo = [1, 2, 2.5, 5, 10].map((m) => m * potencia).find((p) => p >= bruto);
  return { teto: passo * divisoes, passo };
}

export function marcas(inicio, fim, passo) {
  const lista = [];
  for (let v = inicio; v <= fim + 1e-9; v += passo) lista.push(v);
  return lista;
}

export const arredondar2 = (v) => Math.round(v * 100) / 100;
