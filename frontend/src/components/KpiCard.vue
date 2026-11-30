<script setup>
defineProps({
  rotulo: { type: String, required: true },
  valor: { type: [String, Number], default: '—' },
  icone: { type: String, default: '' },
});
</script>

<template>
  <div class="kpi-card">
    <div class="kpi-header">
      <img v-if="icone" :src="`/images/icons/${icone}`" alt="" class="kpi-icon">
      <slot name="icone" />
      <span>{{ rotulo }}</span>
    </div>
    <div class="kpi-value">{{ valor }}</div>
    <slot />
  </div>
</template>
