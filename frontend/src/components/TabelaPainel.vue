<script setup>
import { computed } from 'vue';
import { ouTraco } from '../utils/formato';

const props = defineProps({
  titulo: { type: String, default: '' },
  colunas: { type: Array, required: true },
  linhas: { type: Array, default: () => [] },
  carregando: { type: Boolean, default: false },
  erro: { type: Object, default: null },
  prefixoErro: { type: String, default: 'Não foi possível carregar o dashboard' },
  vazioTexto: { type: String, default: 'Nenhum registro encontrado.' },
  aviso: { type: String, default: '' },
  classeContainer: { type: String, default: '' },
  chave: { type: Function, default: (linha, i) => linha.id ?? i },
});

const mensagem = computed(() => {
  if (props.aviso) return props.aviso;
  if (props.erro) return `${props.prefixoErro}: ${props.erro.mensagem}`;
  if (props.carregando && !props.linhas.length) return 'Carregando...';
  if (!props.linhas.length) return props.vazioTexto;
  return '';
});
</script>

<template>
  <section class="table-section">
    <h2 v-if="titulo">{{ titulo }}</h2>
    <div class="table-container" :class="classeContainer">
      <table>
        <thead>
          <tr>
            <th v-for="c in colunas" :key="c.chave">{{ c.rotulo }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="mensagem" class="empty-row">
            <td :colspan="colunas.length">{{ mensagem }}</td>
          </tr>
          <template v-else>
            <tr v-for="(linha, i) in linhas" :key="chave(linha, i)">
              <td v-for="c in colunas" :key="c.chave">
                <slot :name="c.chave" :linha="linha">{{ ouTraco(c.formatar ? c.formatar(linha) : linha[c.chave]) }}</slot>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>
  </section>
</template>
