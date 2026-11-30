import { computed, ref } from 'vue';
import { periodoDias } from '../utils/formato';

export const PERIODOS_PADRAO = [
  { valor: 30, rotulo: 'Últimos 30 dias' },
  { valor: 60, rotulo: 'Últimos 60 dias' },
  { valor: 90, rotulo: 'Últimos 90 dias' },
];

export const PERIODOS_LONGOS = [
  { valor: 30, rotulo: 'Últimos 30 dias' },
  { valor: 90, rotulo: 'Últimos 90 dias' },
  { valor: 180, rotulo: 'Últimos 6 meses' },
  { valor: 365, rotulo: 'Últimos 12 meses' },
];

export function usePeriodo(inicial = 30) {
  const dias = ref(inicial);
  const periodo = computed(() => periodoDias(Number(dias.value)));
  const consulta = computed(() => new URLSearchParams(periodo.value).toString());
  return { dias, periodo, consulta };
}
