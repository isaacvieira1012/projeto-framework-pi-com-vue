<script setup>
import { computed } from 'vue';
import { escala, marcas, arredondar2 } from './escala';
import { numero } from '../../utils/formato';

const props = defineProps({
  series: { type: Array, default: () => [] },
  formatarRotulo: { type: Function, default: (r) => r },
  vazioTexto: { type: String, default: 'Sem dados.' },
});

const L = 560;
const A = 240;
const m = { esq: 40, dir: 16, topo: 14, base: 28 };
const largura = L - m.esq - m.dir;
const altura = A - m.topo - m.base;

const desenho = computed(() => {
  const series = props.series;
  if (!series.length) return null;
  const valores = series.map((s) => s.valor);
  const minimo = Math.max(0, Math.floor(Math.min(...valores)) - 1);
  const amplitude = escala(Math.max(...valores) - minimo || 1);
  const topo = minimo + amplitude.teto;
  const x = (i) => m.esq + (series.length === 1 ? largura / 2 : (i / (series.length - 1)) * largura);
  const y = (v) => m.topo + altura - ((v - minimo) / (topo - minimo)) * altura;

  const grade = marcas(minimo, topo, amplitude.passo).map((v) => ({ y: y(v), texto: numero(arredondar2(v)) }));
  const pontos = series.map((s, i) => `${x(i)},${y(s.valor)}`).join(' ');
  return {
    grade,
    pontos,
    area: `${x(0)},${y(minimo)} ${pontos} ${x(series.length - 1)},${y(minimo)}`,
    marcadores: series.map((s, i) => {
      const rotulo = props.formatarRotulo(s.rotulo);
      return { cx: x(i), cy: y(s.valor), rotulo, titulo: `${rotulo}: ${numero(s.valor)}` };
    }),
  };
});
</script>

<template>
  <div class="grafico">
    <div v-if="!desenho" class="estado-vazio">{{ vazioTexto }}</div>
    <svg v-else :viewBox="`0 0 ${L} ${A}`" role="img" aria-label="Gráfico de linha">
      <g v-for="(g, i) in desenho.grade" :key="`g${i}`">
        <line :x1="m.esq" :x2="L - m.dir" :y1="g.y" :y2="g.y" stroke="#e5e9ef" />
        <text :x="m.esq - 8" :y="g.y + 4" text-anchor="end">{{ g.texto }}</text>
      </g>
      <polygon :points="desenho.area" fill="rgba(47, 128, 237, 0.12)" />
      <polyline :points="desenho.pontos" fill="none" stroke="var(--azul-grafico)" stroke-width="2.5" />
      <g v-for="(p, i) in desenho.marcadores" :key="`p${i}`">
        <circle :cx="p.cx" :cy="p.cy" r="4.5" fill="var(--azul-grafico)" stroke="#fff" stroke-width="2">
          <title>{{ p.titulo }}</title>
        </circle>
        <text :x="p.cx" :y="A - 8" text-anchor="middle">{{ p.rotulo }}</text>
      </g>
    </svg>
  </div>
</template>
