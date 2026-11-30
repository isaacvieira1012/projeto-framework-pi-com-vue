<script setup>
defineProps({ mensagem: { type: Object, default: null } });
</script>

<template>
  <p v-if="mensagem && mensagem.texto" class="mensagem" :class="`mensagem--${mensagem.tipo || 'erro'}`" role="alert">
    {{ mensagem.texto }}
  </p>
</template>
