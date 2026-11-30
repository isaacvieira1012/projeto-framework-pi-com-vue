<script setup>
defineProps({
  titulo: { type: String, required: true },
  descricao: { type: String, default: '' },
  opcoesPeriodo: { type: Array, default: () => [] },
  rotuloPeriodo: { type: String, default: 'Selecionar período' },
  empilhar: { type: Boolean, default: false },
});
const periodo = defineModel({ type: [String, Number] });
</script>

<template>
  <header class="top-header">
    <div class="header-titles">
      <h1>{{ titulo }}</h1>
      <p v-if="descricao">{{ descricao }}</p>
    </div>
    <div class="header-actions" :class="{ 'header-actions--empilhar': empilhar }">
      <div v-if="opcoesPeriodo.length" class="date-filter">
        <img src="/images/icons/ultimos30Dias.png" alt="Calendário">
        <select v-model="periodo" :aria-label="rotuloPeriodo">
          <option v-for="o in opcoesPeriodo" :key="o.valor" :value="o.valor">{{ o.rotulo }}</option>
        </select>
      </div>
      <slot />
    </div>
  </header>
</template>
