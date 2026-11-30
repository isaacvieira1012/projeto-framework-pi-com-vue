<script setup>
import { computed } from 'vue';
import { escala, marcas, arredondar2 } from './escala';
import { numero } from '../../utils/formato';

const props = defineProps({
  series: { type: Array, default: () => [] },
  formatarRotulo: { type: Function, default: (r) => r },
  sufixo: { type: String, default: '' },
  vazioTexto: { type: String, default: 'Sem dados no período.' },
});

const L = 560;
const A = 240;
const m = { esq: 44, dir: 8, topo: 12, base: 28 };
const largura = L - m.esq - m.dir;
const altura = A - m.topo - m.base;

const desenho = computed(() => {
  const series = props.series;
  if (!series.length) return null;
  const maior = Math.max(...series.map((s) => s.valor));
  const { teto, passo } = escala(maior);
  const grade = marcas(0, teto, passo).map((v) => ({
    y: m.topo + altura - (v / teto) * altura,
    texto: `${numero(arredondar2(v))}${props.sufixo}`,
  }));
  const faixa = largura / series.length;
  const larguraBarra = Math.min(48, faixa * 0.6);
  const barras = series.map((s, i) => {
    const h = Math.max((s.valor / teto) * altura, 0);
    const x = m.esq + i * faixa + (faixa - larguraBarra) / 2;
    const rotulo = props.formatarRotulo(s.rotulo);
    return {
      x, y: m.topo + altura - h, h, rotulo,
      destaque: s.valor === maior,
      titulo: `${s.detalhe || rotulo}: ${numero(s.valor)}${props.sufixo}`,
    };
  });
  return { grade, barras, larguraBarra };
});
</script>

<template>
  <div class="grafico">
    <div v-if="!desenho" class="estado-vazio">{{ vazioTexto }}</div>
    <svg v-else :viewBox="`0 0 ${L} ${A}`" role="img" aria-label="Gráfico de barras">
      <g v-for="(g, i) in desenho.grade" :key="`g${i}`">
        <line :x1="m.esq" :x2="L - m.dir" :y1="g.y" :y2="g.y" stroke="#e5e9ef" />
        <text :x="m.esq - 8" :y="g.y + 4" text-anchor="end">{{ g.texto }}</text>
      </g>
      <g v-for="(b, i) in desenho.barras" :key="`b${i}`">
        <rect
          :x="b.x" :y="b.y" :width="desenho.larguraBarra" :height="b.h" rx="3"
          :fill="b.destaque ? 'var(--azul-grafico)' : 'var(--azul-medio)'"
        >
          <title>{{ b.titulo }}</title>
        </rect>
        <text :x="b.x + desenho.larguraBarra / 2" :y="A - 8" text-anchor="middle">{{ b.rotulo }}</text>
      </g>
    </svg>
  </div>
</template>
