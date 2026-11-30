<script setup>
import { computed } from 'vue';
import CabecalhoPainel from '../../components/CabecalhoPainel.vue';
import KpiCard from '../../components/KpiCard.vue';
import TabelaPainel from '../../components/TabelaPainel.vue';
import EtiquetaSituacao from '../../components/EtiquetaSituacao.vue';
import BotaoImportarCsv from '../../components/BotaoImportarCsv.vue';
import GraficoBarras from '../../components/graficos/GraficoBarras.vue';
import GraficoRosca from '../../components/graficos/GraficoRosca.vue';
import { useConsulta, lerDashboard } from '../../composables/useConsulta';
import { usePeriodo, PERIODOS_LONGOS } from '../../composables/usePeriodo';
import { formatarData, numero, rotuloMes } from '../../utils/formato';

const TIPOS = {
  domiciliar: { rotulo: 'Domiciliar', cor: 'var(--azul-grafico)' },
  institucional: { rotulo: 'Institucional', cor: 'var(--azul-medio)' },
  tecnica: { rotulo: 'Técnica', cor: 'var(--azul-claro)' },
};
const ICONES = {
  documento: 'M6 2h8l6 6v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm7 1.5V9h5.5',
  ok: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-1.2 14.2-4-4 1.4-1.4 2.6 2.6 5.6-5.6 1.4 1.4-7 7Z',
  relogio: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm1 10.4 3.6 2.1-.9 1.6L11 13.3V6h2v6.4Z',
  x: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm3.5 12.1-1.4 1.4L12 13.4l-2.1 2.1-1.4-1.4 2.1-2.1-2.1-2.1 1.4-1.4 2.1 2.1 2.1-2.1 1.4 1.4-2.1 2.1 2.1 2.1Z',
};
const CARDS = [
  { chave: 'total_visitas', rotulo: 'Total de visitas', icone: ICONES.documento },
  { chave: 'realizadas', rotulo: 'Visitas realizadas', icone: ICONES.ok },
  { chave: 'agendadas', rotulo: 'Visitas agendadas', icone: ICONES.relogio },
  { chave: 'canceladas', rotulo: 'Visitas canceladas', icone: ICONES.x },
];
const TODAS_COLUNAS = [
  { chave: 'visitado', rotulo: 'Visitante / Local' },
  { chave: 'responsavel', rotulo: 'Responsável' },
  { chave: 'data', rotulo: 'Data', formatar: (v) => formatarData(v.data) },
  { chave: 'status', rotulo: 'Status' },
];

const { dias, consulta } = usePeriodo();
const { resposta, carregando, erro, recarregar } = useConsulta(() => `/dashboard/visitas?${consulta.value}`);
const d = computed(() => lerDashboard(resposta.value));

const colunas = computed(() => {
  const daApi = d.value.tabela.colunas;
  return daApi && daApi.length ? TODAS_COLUNAS.filter((c) => daApi.includes(c.chave)) : TODAS_COLUNAS;
});
const porTipo = computed(() => d.value.serie('por_tipo').map((s) => ({
  rotulo: (TIPOS[s.rotulo] || {}).rotulo || s.rotulo, valor: s.valor, cor: (TIPOS[s.rotulo] || {}).cor || '#94a3b8',
})));
</script>

<template>
  <CabecalhoPainel
    v-model="dias"
    titulo="Dashboard Visitas"
    descricao="Bem-vindo(a) de volta! Acompanhe as visitas realizadas e agendadas da instituição."
    :opcoes-periodo="PERIODOS_LONGOS"
  >
    <BotaoImportarCsv titulo="Enviar CSV de visitas" tabela="visitas" tabela-api="visita" @importado="recarregar" />
  </CabecalhoPainel>

  <section class="kpi-grid kpi-grid--4" :class="{ 'carregando-painel': carregando }">
    <KpiCard v-for="c in CARDS" :key="c.chave" :rotulo="d.rotuloKpi(c.chave, c.rotulo)" :valor="numero(d.kpi(c.chave))">
      <template #icone>
        <svg class="kpi-icone" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path :d="c.icone" /></svg>
      </template>
    </KpiCard>
  </section>

  <section class="charts-grid" :class="{ 'carregando-painel': carregando }">
    <div class="chart-card">
      <h2>Visitas por mês</h2>
      <GraficoBarras :series="d.serie('por_mes')" :formatar-rotulo="(r) => rotuloMes(r)" vazio-texto="Nenhuma visita no período." />
    </div>
    <div class="chart-card">
      <h2>Visitas por tipo</h2>
      <GraficoRosca :itens="porTipo" vazio-texto="Nenhuma visita no período." />
    </div>
  </section>

  <TabelaPainel
    titulo="Visitas mais recentes"
    :colunas="colunas"
    :linhas="d.tabela.linhas"
    :carregando="carregando"
    :erro="erro"
    vazio-texto="Nenhuma visita no período."
  >
    <template #status="{ linha }"><EtiquetaSituacao :situacao="linha.status" /></template>
  </TabelaPainel>
</template>
