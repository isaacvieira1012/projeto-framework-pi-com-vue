<script setup>
import { computed } from 'vue';

const props = defineProps({
  pagina: { type: Number, required: true },
  porPagina: { type: Number, required: true },
  total: { type: Number, default: 0 },
  nome: { type: String, default: 'registro(s)' },
});
const emit = defineEmits(['update:pagina']);

const paginas = computed(() => Math.max(1, Math.ceil(props.total / props.porPagina)));
const resumo = computed(() => {
  const inicio = props.total === 0 ? 0 : (props.pagina - 1) * props.porPagina + 1;
  const fim = Math.min(props.pagina * props.porPagina, props.total);
  return `Mostrando ${inicio}–${fim} de ${props.total} ${props.nome}`;
});
const botoes = computed(() => {
  const primeira = Math.max(1, Math.min(props.pagina - 2, paginas.value - 4));
  const lista = [];
  for (let p = primeira; p <= Math.min(paginas.value, primeira + 4); p += 1) lista.push(p);
  return lista;
});
</script>

<template>
  <div class="rodape-lista">
    <span>{{ resumo }}</span>
    <div class="paginacao">
      <button
        v-for="p in botoes" :key="p" type="button"
        :class="{ atual: p === pagina }" :disabled="p === pagina"
        @click="emit('update:pagina', p)"
      >{{ p }}</button>
    </div>
  </div>
</template>
