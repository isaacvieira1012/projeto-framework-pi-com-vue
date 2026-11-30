<script setup>
import { computed } from 'vue';

const props = defineProps({
  itens: { type: Array, default: () => [] },
  series: { type: Array, required: true },
  vazioTexto: { type: String, default: 'Sem dados.' },
});

const L = 560;
const A = 250;
const m = { esq: 40, dir: 8, topo: 26, base: 30 };
const largura = L - m.esq - m.dir;
const altura = A - m.topo - m.base;

const desenho = computed(() => {
  const itens = props.itens;
  if (!itens.length) return null;
  const maximo = Math.max(1, ...itens.flatMap((i) => [i.valor_a, i.valor_b]));
  const grade = [0, 1, 2, 3, 4].map((i) => ({ y: m.topo + altura - (altura * i) / 4, texto: String(Math.round((maximo / 4) * i)) }));
  const grupo = largura / itens.length;
  const barra = Math.min(34, grupo / 3);
  const grupos = itens.map((item, i) => {
    const centro = m.esq + grupo * i + grupo / 2;
    const barras = [[item.valor_a, props.series[0].cor, -barra - 2], [item.valor_b, props.series[1].cor, 2]].map(([valor, cor, desl]) => {
      const h = (altura * valor) / maximo;
      return { x: centro + desl, y: m.topo + altura - h, h: Math.max(h, 0.5), cor, valor };
    });
    return { centro, barras, rotulo: item.rotulo, rotuloCurto: item.rotulo.length > 18 ? `${item.rotulo.slice(0, 17)}…` : item.rotulo };
  });
  return { grade, grupos, barra };
});
</script>

<template>
  <div class="grafico">
    <div v-if="!desenho" class="estado-vazio">{{ vazioTexto }}</div>
    <template v-else>
      <ul class="legenda historico-legenda-grafico">
        <li v-for="s in series" :key="s.rotulo"><span class="cor" :style="{ background: s.cor }" /><span>{{ s.rotulo }}</span></li>
      </ul>
      <svg :viewBox="`0 0 ${L} ${A}`" role="img" aria-label="Comparativo por categoria">
        <g v-for="(g, i) in desenho.grade" :key="`g${i}`">
          <line :x1="m.esq" :x2="L - m.dir" :y1="g.y" :y2="g.y" stroke="#e5e9ef" />
          <text :x="m.esq - 8" :y="g.y + 4" text-anchor="end">{{ g.texto }}</text>
        </g>
        <g v-for="(grupo, i) in desenho.grupos" :key="`c${i}`">
          <g v-for="(b, j) in grupo.barras" :key="j">
            <rect :x="b.x" :y="b.y" :width="desenho.barra" :height="b.h" rx="3" :fill="b.cor">
              <title>{{ grupo.rotulo }}: {{ b.valor }}</title>
            </rect>
            <text :x="b.x + desenho.barra / 2" :y="b.y - 4" text-anchor="middle">{{ b.valor }}</text>
          </g>
          <text :x="grupo.centro" :y="A - 10" text-anchor="middle">{{ grupo.rotuloCurto }}</text>
        </g>
      </svg>
    </template>
  </div>
</template>
