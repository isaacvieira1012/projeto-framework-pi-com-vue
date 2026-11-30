<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { sessao, sair } from '../stores/sessao';
import { iniciais } from '../utils/formato';
import { atualizacao, INTERVALO_MS } from '../composables/useAtualizacaoAutomatica';

const route = useRoute();
const router = useRouter();

const ITENS = [
  { nome: 'inicio', rotulo: 'Início', icone: 'inicio.png' },
  { nome: 'usuarios', rotulo: 'Usuários', icone: 'usuarios.png', perfis: ['admin'] },
  { nome: 'visitas', rotulo: 'Visitas', icone: 'visitas.png' },
  { nome: 'institucional', rotulo: 'Institucional', icone: 'institucional.png' },
  { nome: 'frequencia', rotulo: 'Frequência', icone: 'frequencia.png' },
  { nome: 'atendimentos', rotulo: 'Atendimentos', icone: 'atendimentos.png' },
  { nome: 'beneficiarios', rotulo: 'Beneficiários', icone: 'beneficiarios.png' },
  { nome: 'refeicoes', rotulo: 'Refeições', icone: 'refeicoes.png' },
  { nome: 'patrimonio', rotulo: 'Patrimônio', icone: 'patrimonio.png' },
  { nome: 'espacos', rotulo: 'Espaços', icone: 'espacos.png' },
  { nome: 'voluntarios', rotulo: 'Voluntários', icone: 'voluntarios.png' },
  { nome: 'unidades', rotulo: 'Unidades', icone: 'unidades.png' },
  { nome: 'historico', rotulo: 'Histórico', icone: 'historico.png' },
  { nome: 'relatorios', rotulo: 'Relatórios', icone: 'relatorios.svg' },
];

const usuario = computed(() => sessao.usuario);
const itensVisiveis = computed(() => ITENS.filter((i) => !i.perfis || (usuario.value && i.perfis.includes(usuario.value.perfil))));

const trilha = computed(() => route.meta.trilha || ['Painel', route.meta.menu || route.meta.titulo || 'Painel']);

const menuAberto = ref(false);
watch(() => route.path, () => { menuAberto.value = false; });
const aoTeclar = (e) => { if (e.key === 'Escape') menuAberto.value = false; };
onMounted(() => document.addEventListener('keydown', aoTeclar));
onBeforeUnmount(() => document.removeEventListener('keydown', aoTeclar));

const horaAtualizacao = computed(() => (atualizacao.ultimaAtualizacao
  ? atualizacao.ultimaAtualizacao.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  : ''));
const dicaAtualizacao = INTERVALO_MS
  ? `Os dados desta tela se atualizam sozinhos a cada ${INTERVALO_MS / 1000} segundos (pausa com a aba em segundo plano).`
  : 'Atualização automática desligada.';

const saindo = ref(false);
async function encerrar() {
  if (saindo.value) return;
  saindo.value = true;
  await sair();
  saindo.value = false;
  router.push('/');
}
</script>

<template>
  <div class="app-container">
    <aside class="sidebar" :class="{ 'sidebar--aberta': menuAberto }">
      <div class="sidebar-header">
        <img src="/images/icons/logo.png" alt="Sistemas de Gestão e Indicadores" class="logo-completa">
        <button
          type="button"
          class="sidebar-toggle"
          aria-label="Abrir ou fechar menu de navegação"
          :aria-expanded="String(menuAberto)"
          aria-controls="sidebarMenu"
          @click="menuAberto = !menuAberto"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <line x1="3" y1="6" x2="21" y2="6" />
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="18" x2="21" y2="18" />
          </svg>
        </button>
      </div>

      <nav id="sidebarMenu" class="sidebar-nav">
        <ul>
          <li v-for="item in itensVisiveis" :key="item.nome" :class="{ active: route.name === item.nome }">
            <RouterLink :to="{ name: item.nome }">
              <img :src="`/images/icons/${item.icone}`" alt=""> {{ item.rotulo }}
            </RouterLink>
          </li>
        </ul>
      </nav>

      <div class="sidebar-footer">
        <a href="/sair.html" @click.prevent="encerrar"><img src="/images/icons/sair.png" alt=""> Sair</a>
      </div>
    </aside>

    <main class="main-content" :class="{ 'main-content--cinza': route.meta.fundoCinza }">
      <div class="barra-topo">
        <span>{{ trilha[0] }} / <strong>{{ trilha[1] }}</strong></span>
        <span v-if="horaAtualizacao" class="atualizado-em" :title="dicaAtualizacao" aria-live="polite">
          <span class="atualizado-em__ponto" :class="{ 'atualizado-em__ponto--ativo': INTERVALO_MS }" />
          Atualizado às {{ horaAtualizacao }}
        </span>
        <div v-if="usuario" class="usuario-logado">
          <span class="avatar avatar--escuro">{{ iniciais(usuario.nome) }}</span>
          <span>{{ usuario.nome }}</span>
          <button type="button" class="botao-sair-global" aria-label="Sair do sistema" :disabled="saindo" @click="encerrar">
            {{ saindo ? 'Saindo...' : 'Sair' }}
          </button>
        </div>
      </div>

      <slot />
    </main>
  </div>
</template>
