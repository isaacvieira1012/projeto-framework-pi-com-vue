<script setup>
import { computed } from 'vue';
import { numero } from '../../utils/formato';

const props = defineProps({
  itens: { type: Array, default: () => [] },
  centro: { type: Object, default: null },
  legenda: { type: Function, default: (item, f) => `${Math.round(f * 100)}%` },
  vazioTexto: { type: String, default: 'Sem dados.' },
});

const RAIO = 60;
const CIRCUNFERENCIA = 2 * Math.PI * RAIO;

const total = computed(() => props.itens.reduce((soma, i) => soma + i.valor, 0));

const arcos = computed(() => {
  let acumulado = 0;
  return props.itens.map((item) => {
    const fatia = total.value ? (item.valor / total.value) * CIRCUNFERENCIA : 0;
    const arco = { ...item, fatia, deslocamento: -acumulado };
    acumulado += fatia;
    return arco;
  }).filter((a) => a.fatia > 0);
});
</script>

<template>
  <div class="grafico">
    <div v-if="total === 0" class="estado-vazio">{{ vazioTexto }}</div>
    <div v-else class="rosca-area">
      <svg viewBox="0 0 170 170" role="img" aria-label="Gráfico de rosca">
        <circle
          v-for="(a, i) in arcos" :key="i"
          cx="85" cy="85" :r="RAIO" fill="none" :stroke="a.cor" stroke-width="30"
          :stroke-dasharray="`${a.fatia} ${CIRCUNFERENCIA - a.fatia}`" :stroke-dashoffset="a.deslocamento"
          transform="rotate(-90 85 85)"
        >
          <title>{{ a.rotulo }}: {{ numero(a.valor) }}</title>
        </circle>
        <template v-if="centro">
          <text x="85" y="85" text-anchor="middle" class="rosca-centro-valor">{{ numero(centro.valor) }}</text>
          <text x="85" y="104" text-anchor="middle" class="rosca-centro-rotulo">{{ centro.rotulo }}</text>
        </template>
      </svg>
      <ul class="legenda">
        <li v-for="(item, i) in itens" :key="i">
          <span class="cor" :style="{ background: item.cor }" />
          <span>{{ item.rotulo }}</span>
          <span class="valor">{{ legenda(item, item.valor / total) }}</span>
        </li>
      </ul>
    </div>
  </div>
</template>
