<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue';

const props = defineProps({
  titulo: { type: String, required: true },
  pequeno: { type: Boolean, default: false },
  focoInicial: { type: String, default: '' },
});
const emit = defineEmits(['fechar']);

const caixa = ref(null);
const tituloId = `modal_${Math.random().toString(36).slice(2, 9)}`;
const anterior = document.activeElement;

const aoTeclar = (e) => { if (e.key === 'Escape') emit('fechar'); };

onMounted(async () => {
  document.addEventListener('keydown', aoTeclar);
  await nextTick();
  const alvo = (props.focoInicial && caixa.value.querySelector(props.focoInicial)) || caixa.value;
  alvo.focus();
});
onBeforeUnmount(() => {
  document.removeEventListener('keydown', aoTeclar);
  if (anterior && typeof anterior.focus === 'function') anterior.focus();
});
</script>

<template>
  <Teleport to="body">
    <div class="modal-overlay active" @click.self="emit('fechar')">
      <div
        ref="caixa"
        class="modal-container"
        :class="{ 'modal-container--pequeno': pequeno }"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="tituloId"
        tabindex="-1"
      >
        <div class="modal-header">
          <h2 :id="tituloId">{{ titulo }}</h2>
          <button type="button" class="modal-close" aria-label="Fechar" @click="emit('fechar')">×</button>
        </div>
        <slot />
        <slot name="rodape" />
      </div>
    </div>
  </Teleport>
</template>
