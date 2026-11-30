<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import CabecalhoPainel from '../../components/CabecalhoPainel.vue';
import ModalBase from '../../components/ModalBase.vue';
import PaginacaoLista from '../../components/PaginacaoLista.vue';
import EtiquetaSituacao from '../../components/EtiquetaSituacao.vue';
import { api, descreverErro } from '../../api/cliente';
import { useConsulta } from '../../composables/useConsulta';
import { sessao } from '../../stores/sessao';
import { formatarData, iniciais } from '../../utils/formato';
import { PERFIS } from '../../utils/rotulos';

const POR_PAGINA = 5;
const STATUS = {
  ativo: { rotulo: 'Ativo', classe: 'etiqueta--verde' },
  inativo: { rotulo: 'Inativo', classe: 'etiqueta--vermelho' },
  pendente: { rotulo: 'Pendente', classe: 'etiqueta--cinza' },
};
const ICONES = {
  ver: 'M12 5c-5 0-9 4.5-10 7 1 2.5 5 7 10 7s9-4.5 10-7c-1-2.5-5-7-10-7Zm0 11a4 4 0 1 1 0-8 4 4 0 0 1 0 8Zm0-6a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z',
  editar: 'M4 17.3V20h2.7l8-8-2.7-2.7-8 8ZM17.7 9 15 6.3l1.6-1.6a1 1 0 0 1 1.4 0l1.3 1.3a1 1 0 0 1 0 1.4L17.7 9Z',
  mais: 'M6 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm6 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm6 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z',
};
const ROTULOS_ERRO = { nome: 'Nome', email: 'E-mail', perfil: 'Perfil', status: 'Status' };

const ehAdmin = computed(() => sessao.usuario && sessao.usuario.perfil === 'admin');

const filtros = reactive({ busca: '', perfil: '', status: '' });
const buscaAplicada = ref('');
const pagina = ref(1);
let espera;
watch(() => filtros.busca, (texto) => {
  clearTimeout(espera);
  espera = setTimeout(() => { buscaAplicada.value = texto.trim(); pagina.value = 1; }, 300);
});
watch(() => [filtros.perfil, filtros.status], () => { pagina.value = 1; });
onBeforeUnmount(() => clearTimeout(espera));

function limparFiltros() {
  Object.assign(filtros, { busca: '', perfil: '', status: '' });
  buscaAplicada.value = '';
  pagina.value = 1;
}

const lista = useConsulta(() => {
  if (!ehAdmin.value) return null;
  const p = new URLSearchParams({ pagina: pagina.value, por_pagina: POR_PAGINA, ordenar: 'nome' });
  if (buscaAplicada.value) p.set('busca', buscaAplicada.value);
  if (filtros.perfil) p.set('perfil', filtros.perfil);
  if (filtros.status) p.set('status', filtros.status);
  return `/usuarios?${p}`;
});
const usuarios = computed(() => (lista.resposta.value && lista.resposta.value.dados) || []);
const total = computed(() => (lista.resposta.value && lista.resposta.value.paginacao.total) || 0);
const mensagemLista = computed(() => {
  if (lista.erro.value) return `Não foi possível carregar os usuários: ${lista.erro.value.mensagem}`;
  if (lista.carregando.value && !usuarios.value.length) return 'Carregando...';
  if (!usuarios.value.length) return 'Nenhum usuário encontrado com esses filtros.';
  return '';
});

const perfis = ref(Object.entries(PERFIS).map(([valor, rotulo]) => ({ valor, rotulo })));
onMounted(async () => {
  if (!ehAdmin.value) return;
  try {
    const { dados } = await api('/perfis');
    perfis.value = dados.map((p) => ({ valor: p.nome, rotulo: PERFIS[p.nome] || p.nome }));
  } catch {}
});

const menuAberto = ref(null);
const alternarMenu = (id) => { menuAberto.value = menuAberto.value === id ? null : id; };
const fecharMenuFora = (e) => { if (!e.target.closest('.acoes')) menuAberto.value = null; };
onMounted(() => document.addEventListener('click', fecharMenuFora));
onBeforeUnmount(() => document.removeEventListener('click', fecharMenuFora));

function acoesDe(u) {
  const acoes = [];
  if (u.status === 'pendente') acoes.push({ texto: 'Aprovar cadastro', fazer: () => abrir('aprovar', u) });
  if (u.status === 'ativo' && u.id !== sessao.usuario.id) acoes.push({ texto: 'Inativar', fazer: () => abrir('inativo', u) });
  if (u.status === 'inativo') acoes.push({ texto: 'Reativar', fazer: () => abrir('ativo', u) });
  return acoes;
}

const modal = ref(null);
const form = reactive({ nome: '', email: '', perfil: 'operador' });
const erroModal = ref('');
const salvando = ref(false);

async function abrir(tipo, u) {
  menuAberto.value = null;
  erroModal.value = '';
  salvando.value = false;
  if (tipo === 'ver') {
    try {
      const { dados } = await api(`/usuarios/${u.id}`);
      modal.value = { tipo, usuario: u, detalhes: dados };
    } catch (e) {
      lista.erro.value = e;
    }
    return;
  }
  Object.assign(form, { nome: u.nome, email: u.email, perfil: tipo === 'aprovar' ? 'operador' : u.perfil });
  modal.value = { tipo, usuario: u };
}
const fechar = () => { modal.value = null; };

const TITULOS = { ver: 'Detalhes do usuário', editar: 'Editar usuário', aprovar: 'Aprovar cadastro', inativo: 'Inativar usuário', ativo: 'Reativar usuário' };
const BOTOES = { editar: 'Salvar', aprovar: 'Aprovar', inativo: 'Inativar', ativo: 'Reativar' };

async function confirmar() {
  const { tipo, usuario: u } = modal.value;
  salvando.value = true;
  erroModal.value = '';
  try {
    if (tipo === 'editar') await api(`/usuarios/${u.id}`, { metodo: 'PUT', corpo: { nome: form.nome, email: form.email, perfil: form.perfil } });
    if (tipo === 'aprovar') await api(`/usuarios/${u.id}/aprovar`, { metodo: 'POST', corpo: { perfil: form.perfil } });
    if (tipo === 'inativo' || tipo === 'ativo') await api(`/usuarios/${u.id}/status`, { metodo: 'PATCH', corpo: { status: tipo } });
    fechar();
    lista.recarregar();
  } catch (e) {
    erroModal.value = descreverErro(e, ROTULOS_ERRO);
    salvando.value = false;
  }
}

const detalhes = computed(() => {
  const d = modal.value && modal.value.detalhes;
  if (!d) return [];
  return [
    ['Nome', d.nome], ['E-mail', d.email], ['Perfil', PERFIS[d.perfil] || d.perfil],
    ['Status', (STATUS[d.status] || {}).rotulo || d.status], ['Criado em', formatarData(d.criado_em)],
    ['Último acesso', formatarData(d.ultimo_acesso)],
  ];
});
</script>

<template>
  <CabecalhoPainel titulo="Usuários" descricao="Gerencie todos os usuários da plataforma" />

  <div v-if="!ehAdmin" class="cartao aviso-acesso">Só administradores gerenciam usuários.</div>

  <template v-else>
    <section class="cartao filtros">
      <input v-model="filtros.busca" type="search" placeholder="Buscar por nome ou e-mail..." aria-label="Buscar por nome ou e-mail">
      <select v-model="filtros.perfil" aria-label="Filtrar por perfil">
        <option value="">Todos os perfis</option>
        <option v-for="p in perfis" :key="p.valor" :value="p.valor">{{ p.rotulo }}</option>
      </select>
      <select v-model="filtros.status" aria-label="Filtrar por status">
        <option value="">Todos os status</option>
        <option value="ativo">Ativo</option>
        <option value="inativo">Inativo</option>
        <option value="pendente">Pendente</option>
      </select>
      <button type="button" class="botao-link" @click="limparFiltros">Limpar filtros</button>
    </section>

    <section class="cartao">
      <div class="tabela-rolagem">
        <table class="tabela-lista">
          <thead>
            <tr><th>Usuário</th><th>Perfil</th><th>Status</th><th>Criado em</th><th>Último acesso</th><th>Ações</th></tr>
          </thead>
          <tbody>
            <tr v-if="mensagemLista" class="empty-row"><td colspan="6">{{ mensagemLista }}</td></tr>
            <tr v-for="u in usuarios" v-else :key="u.id">
              <td>
                <div class="pessoa">
                  <span class="avatar">{{ iniciais(u.nome) }}</span>
                  <div><strong>{{ u.nome }}</strong><small>{{ u.email }}</small></div>
                </div>
              </td>
              <td>{{ PERFIS[u.perfil] || u.perfil }}</td>
              <td><EtiquetaSituacao :situacao="u.status" :mapa="STATUS" /></td>
              <td>{{ formatarData(u.criado_em) }}</td>
              <td>{{ formatarData(u.ultimo_acesso) }}</td>
              <td>
                <div class="acoes">
                  <button type="button" class="botao-icone" title="Ver detalhes" aria-label="Ver detalhes" @click="abrir('ver', u)">
                    <svg viewBox="0 0 24 24" fill="currentColor"><path :d="ICONES.ver" /></svg>
                  </button>
                  <button type="button" class="botao-icone" title="Editar" aria-label="Editar" @click="abrir('editar', u)">
                    <svg viewBox="0 0 24 24" fill="currentColor"><path :d="ICONES.editar" /></svg>
                  </button>
                  <button
                    type="button" class="botao-icone" title="Mais ações" aria-label="Mais ações"
                    :aria-expanded="String(menuAberto === u.id)" @click="alternarMenu(u.id)"
                  >
                    <svg viewBox="0 0 24 24" fill="currentColor"><path :d="ICONES.mais" /></svg>
                  </button>
                  <div v-if="menuAberto === u.id" class="menu-acoes">
                    <button v-for="a in acoesDe(u)" :key="a.texto" type="button" @click="a.fazer">{{ a.texto }}</button>
                    <button v-if="!acoesDe(u).length" type="button" disabled>Nenhuma ação disponível</button>
                  </div>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <PaginacaoLista v-model:pagina="pagina" :por-pagina="POR_PAGINA" :total="total" nome="usuário(s)" />
    </section>
  </template>

  <ModalBase v-if="modal" :titulo="TITULOS[modal.tipo]" pequeno foco-inicial="input, select, .btn-import" @fechar="fechar">
    <div>
      <div v-if="erroModal" class="mensagem-modal">{{ erroModal }}</div>

      <dl v-if="modal.tipo === 'ver'" class="detalhes-usuario">
        <template v-for="[rotulo, valor] in detalhes" :key="rotulo"><dt>{{ rotulo }}</dt><dd>{{ valor }}</dd></template>
      </dl>

      <template v-else-if="modal.tipo === 'editar'">
        <div class="campo-modal"><label for="editarNome">Nome</label><input id="editarNome" v-model="form.nome" type="text" maxlength="120"></div>
        <div class="campo-modal"><label for="editarEmail">E-mail</label><input id="editarEmail" v-model="form.email" type="email"></div>
        <div class="campo-modal">
          <label for="editarPerfil">Perfil</label>
          <select id="editarPerfil" v-model="form.perfil"><option v-for="(r, v) in PERFIS" :key="v" :value="v">{{ r }}</option></select>
        </div>
      </template>

      <template v-else-if="modal.tipo === 'aprovar'">
        <p style="margin-bottom: 14px">Escolha o perfil de {{ modal.usuario.nome }}. A conta passa a ativa e já pode entrar.</p>
        <div class="campo-modal">
          <label for="aprovarPerfil">Perfil</label>
          <select id="aprovarPerfil" v-model="form.perfil"><option v-for="(r, v) in PERFIS" :key="v" :value="v">{{ r }}</option></select>
        </div>
      </template>

      <p v-else-if="modal.tipo === 'inativo'">{{ modal.usuario.nome }} não vai mais conseguir entrar, e as sessões abertas dessa pessoa são encerradas.</p>
      <p v-else>{{ modal.usuario.nome }} volta a conseguir entrar no sistema.</p>
    </div>

    <template #rodape>
      <div class="modal-buttons" style="justify-content: flex-end; margin-top: 18px">
        <button type="button" class="btn-cancel" @click="fechar">{{ modal.tipo === 'ver' ? 'Fechar' : 'Cancelar' }}</button>
        <button v-if="modal.tipo !== 'ver'" type="button" class="btn-import" :disabled="salvando" @click="confirmar">{{ BOTOES[modal.tipo] }}</button>
      </div>
    </template>
  </ModalBase>
</template>
