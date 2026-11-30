<script setup>
import { computed } from 'vue';
import CabecalhoPainel from '../../components/CabecalhoPainel.vue';
import KpiCard from '../../components/KpiCard.vue';
import TabelaPainel from '../../components/TabelaPainel.vue';
import EtiquetaSituacao from '../../components/EtiquetaSituacao.vue';
import GraficoBarras from '../../components/graficos/GraficoBarras.vue';
import GraficoRosca from '../../components/graficos/GraficoRosca.vue';
import { useConsulta, lerDashboard } from '../../composables/useConsulta';
import { usePeriodo, PERIODOS_PADRAO } from '../../composables/usePeriodo';
import { formatarData, rotuloMes, valorKpi } from '../../utils/formato';
import { corDaVez } from '../../utils/rotulos';

const { dias, consulta } = usePeriodo();
const { resposta, carregando, erro } = useConsulta(() => `/dashboard/inicio?${consulta.value}`);
const d = computed(() => lerDashboard(resposta.value));

const categorias = computed(() => d.value.serie('projetos_por_categoria').map((s, i) => ({ rotulo: s.rotulo, valor: s.valor, cor: corDaVez(i) })));
const totalCategorias = computed(() => categorias.value.reduce((t, s) => t + s.valor, 0));

const colunas = [
  { chave: 'nome', rotulo: 'Projeto' },
  { chave: 'responsavel', rotulo: 'Responsável' },
  { chave: 'periodo', rotulo: 'Período', formatar: (p) => `${formatarData(p.data_inicio)} – ${p.data_fim ? formatarData(p.data_fim) : 'sem fim'}` },
  { chave: 'status', rotulo: 'Status' },
];
</script>

<template>
  <CabecalhoPainel
    v-model="dias"
    titulo="Dashboard"
    descricao="Bem-vindo(a) de volta! Confira os principais indicadores da instituição."
    :opcoes-periodo="PERIODOS_PADRAO"
  />

  <section class="kpi-grid four-cols" :class="{ 'carregando-painel': carregando }">
    <KpiCard icone="projetos.png" rotulo="Projetos ativos" :valor="valorKpi(d.kpi('projetos_ativos'))" />
    <KpiCard icone="atendimentos.png" rotulo="Atendimentos" :valor="valorKpi(d.kpi('atendimentos'))" />
    <KpiCard icone="beneficiarios.png" rotulo="Beneficiários atendidos" :valor="valorKpi(d.kpi('beneficiarios_atendidos'))" />
    <KpiCard icone="horas.png" rotulo="Horas de atendimento" valor="—" />
  </section>

  <section class="charts-grid" :class="{ 'carregando-painel': carregando }">
    <div class="chart-card">
      <h2>Atendimentos por rede</h2>
      <GraficoBarras :series="d.serie('atendimentos_por_mes')" :formatar-rotulo="(r) => rotuloMes(r)" vazio-texto="Nenhum atendimento no período." />
    </div>
    <div class="chart-card">
      <h2>Distribuição por categoria</h2>
      <GraficoRosca :itens="categorias" :centro="{ valor: totalCategorias, rotulo: 'Projetos' }" vazio-texto="Nenhum projeto em andamento." />
    </div>
  </section>

  <TabelaPainel
    titulo="Projetos em andamento"
    :colunas="colunas"
    :linhas="d.tabela.linhas"
    :carregando="carregando"
    :erro="erro"
    vazio-texto="Nenhum projeto em andamento."
  >
    <template #status="{ linha }"><EtiquetaSituacao :situacao="linha.status" /></template>
  </TabelaPainel>
</template>
