<script setup>
import { computed, ref } from 'vue';
import CabecalhoPainel from '../../components/CabecalhoPainel.vue';
import KpiCard from '../../components/KpiCard.vue';
import TabelaPainel from '../../components/TabelaPainel.vue';
import EtiquetaSituacao from '../../components/EtiquetaSituacao.vue';
import BotaoImportarCsv from '../../components/BotaoImportarCsv.vue';
import GraficoLinha from '../../components/graficos/GraficoLinha.vue';
import GraficoRosca from '../../components/graficos/GraficoRosca.vue';
import { useConsulta, lerDashboard } from '../../composables/useConsulta';
import { formatarData, numero, periodoMes, rotuloMes, ultimosMeses } from '../../utils/formato';

const STATUS = {
  ativa: { rotulo: 'Ativa', legenda: 'Ativas', cor: 'var(--azul-grafico)', classe: 'etiqueta--verde' },
  em_manutencao: { rotulo: 'Em manutenção', legenda: 'Em manutenção', cor: 'var(--amarelo-status)', classe: 'etiqueta--amarelo' },
  inativa: { rotulo: 'Inativa', legenda: 'Inativas', cor: 'var(--vermelho-status)', classe: 'etiqueta--vermelho' },
};
const TIPOS = {
  cadastro: 'Cadastro', atualizacao: 'Atualização', manutencao: 'Manutenção', inativacao: 'Inativação', reativacao: 'Reativação', status: 'Status',
};
const ICONES = {
  total_unidades: 'M6 2h8l6 6v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm7 1.5V9h5.5',
  ativas: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-1.2 14.2-4-4 1.4-1.4 2.6 2.6 5.6-5.6 1.4 1.4-7 7Z',
  em_manutencao: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm1 10.4 3.6 2.1-.9 1.6L11 13.3V6h2v6.4Z',
  inativas: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm3.5 12.1-1.4 1.4L12 13.4l-2.1 2.1-1.4-1.4 2.1-2.1-2.1-2.1 1.4-1.4 2.1 2.1 2.1-2.1 1.4 1.4-2.1 2.1 2.1 2.1Z',
};
const CARDS = [
  { chave: 'total_unidades', rotulo: 'Unidades' },
  { chave: 'ativas', rotulo: 'Ativas' },
  { chave: 'em_manutencao', rotulo: 'Em manutenção' },
  { chave: 'inativas', rotulo: 'Inativas' },
];

const meses = ultimosMeses(12);
const mes = ref(meses[0].valor);
const { resposta, carregando, erro, recarregar } = useConsulta(() => `/dashboard/unidades?${new URLSearchParams(periodoMes(mes.value))}`);
const d = computed(() => lerDashboard(resposta.value));

const porStatus = computed(() => d.value.serie('por_status').map((s) => ({
  rotulo: (STATUS[s.rotulo] || {}).legenda || s.rotulo, valor: s.valor, cor: (STATUS[s.rotulo] || {}).cor || '#94a3b8',
})));
const legendaStatus = (item, fracao) => `${numero(item.valor)} (${(fracao * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%)`;

const colunas = [
  { chave: 'data', rotulo: 'Data', formatar: (m) => formatarData(m.data) },
  { chave: 'unidade', rotulo: 'Unidade' },
  { chave: 'tipo', rotulo: 'Tipo', formatar: (m) => TIPOS[m.tipo] || m.tipo },
  { chave: 'descricao', rotulo: 'Descrição' },
  { chave: 'responsavel', rotulo: 'Responsável' },
  { chave: 'status', rotulo: 'Status' },
];
</script>

<template>
  <CabecalhoPainel
    v-model="mes"
    titulo="Dashboard Unidades"
    descricao="Acompanhe a distribuição e o desempenho das unidades."
    :opcoes-periodo="meses"
    rotulo-periodo="Selecionar mês"
  >
    <BotaoImportarCsv titulo="Enviar CSV de unidades" tabela="unidades" tabela-api="unidade" :perfis="['admin']" @importado="recarregar" />
  </CabecalhoPainel>

  <section class="kpi-grid kpi-grid--4" :class="{ 'carregando-painel': carregando }">
    <KpiCard v-for="c in CARDS" :key="c.chave" :rotulo="c.rotulo" :valor="numero(d.kpi(c.chave))">
      <template #icone>
        <svg class="kpi-icone" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path :d="ICONES[c.chave]" /></svg>
      </template>
    </KpiCard>
  </section>

  <section class="charts-grid" :class="{ 'carregando-painel': carregando }">
    <div class="chart-card">
      <h2>Unidades por status</h2>
      <GraficoRosca
        :itens="porStatus" :centro="{ valor: d.kpi('total_unidades'), rotulo: 'Unidades' }"
        :legenda="legendaStatus" vazio-texto="Nenhuma unidade cadastrada."
      />
    </div>
    <div class="chart-card">
      <h2>Evolução de unidades</h2>
      <GraficoLinha :series="d.serie('evolucao')" :formatar-rotulo="(r) => rotuloMes(r, { comAno: true })" vazio-texto="Nenhuma unidade cadastrada." />
    </div>
  </section>

  <TabelaPainel
    titulo="Últimas movimentações"
    :colunas="colunas"
    :linhas="d.tabela.linhas"
    :carregando="carregando"
    :erro="erro"
    vazio-texto="Nenhuma movimentação de unidade neste mês."
  >
    <template #status="{ linha }"><EtiquetaSituacao :situacao="linha.status" :mapa="STATUS" /></template>
  </TabelaPainel>
</template>
