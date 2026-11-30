<script setup>
import { computed } from 'vue';
import { SITUACOES } from '../utils/rotulos';

const props = defineProps({
  situacao: { type: String, default: '' },
  mapa: { type: Object, default: null },
});

const info = computed(() => {
  if (props.mapa && props.mapa[props.situacao]) return props.mapa[props.situacao];
  const [rotulo, classe] = SITUACOES[props.situacao] || [props.situacao || '—', 'etiqueta--cinza'];
  return { rotulo, classe };
});
</script>

<template>
  <span class="etiqueta" :class="info.classe">{{ info.rotulo }}</span>
</template>
