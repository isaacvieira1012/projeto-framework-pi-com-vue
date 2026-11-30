<script setup>
import { computed, ref } from 'vue';
import ModalImportarCsv from './ModalImportarCsv.vue';
import { sessao } from '../stores/sessao';
import { PERFIS_IMPORTACAO } from '../utils/rotulos';

const props = defineProps({
  titulo: { type: String, required: true },
  tabela: { type: String, default: '' },
  tabelaApi: { type: String, default: '' },
  destinos: { type: Array, default: () => [] },
  perfis: { type: Array, default: () => PERFIS_IMPORTACAO },
  texto: { type: String, default: 'Enviar CSV' },
});
const emit = defineEmits(['importado']);

const aberto = ref(false);
const pode = computed(() => Boolean(sessao.usuario && props.perfis.includes(sessao.usuario.perfil)));
</script>

<template>
  <template v-if="pode">
    <button type="button" class="btn-primary" @click="aberto = true">{{ texto }}</button>
    <ModalImportarCsv
      v-if="aberto"
      :titulo="titulo"
      :tabela="tabela"
      :tabela-api="tabelaApi"
      :destinos="destinos"
      @fechar="aberto = false"
      @importado="emit('importado', $event)"
    />
  </template>
</template>
