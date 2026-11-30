<script setup>
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import LayoutPainel from './layouts/LayoutPainel.vue';

const route = useRoute();
const noPainel = computed(() => route.meta.layout === 'painel');
</script>

<template>
  <LayoutPainel v-if="noPainel">
    <RouterView v-slot="{ Component }">
      <component :is="Component" :key="route.path" />
    </RouterView>
  </LayoutPainel>
  <RouterView v-else />
</template>
