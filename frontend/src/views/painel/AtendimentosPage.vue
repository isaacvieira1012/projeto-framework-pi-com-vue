<script setup>
import { computed } from 'vue';
import CabecalhoPainel from '../../components/CabecalhoPainel.vue';
import KpiCard from '../../components/KpiCard.vue';
import TabelaPainel from '../../components/TabelaPainel.vue';
import EtiquetaSituacao from '../../components/EtiquetaSituacao.vue';
import BotaoImportarCsv from '../../components/BotaoImportarCsv.vue';
import GraficoLinha from '../../components/graficos/GraficoLinha.vue';
import GraficoRosca from '../../components/graficos/GraficoRosca.vue';
import { useConsulta, lerDashboard } from '../../composables/useConsulta';
import { usePeriodo, PERIODOS_PADRAO } from '../../composables/usePeriodo';
import { formatarData, rotuloMes, valorKpi } from '../../utils/formato';

const SITUACOES = {
  concluido: { rotulo: 'Concluídos', cor: '#2f80ed' },
  em_andamento: { rotulo: 'Em andamento', cor: '#5aa2f2' },
  pendente: { rotulo: 'Pendentes', cor: '#f5b400' },
  cancelado: { rotulo: 'Cancelados', cor: '#a9cdf7' },
};

const { dias, consulta } = usePeriodo();
const { resposta, carregando, erro, recarregar } = useConsulta(() => `/dashboard/atendimentos?${consulta.value}`);
const d = computed(() => lerDashboard(resposta.value));

const situacoes = computed(() => d.value.serie('por_situacao').map((s) => {
  const info = SITUACOES[s.rotulo] || { rotulo: s.rotulo, cor: '#94a3b8' };
  return { rotulo: info.rotulo, valor: s.valor, cor: info.cor };
}));
const total = computed(() => situacoes.value.reduce((t, s) => t + s.valor, 0));

const comNome = computed(() => !resposta.value || d.value.tabela.colunas.includes('beneficiario'));
const colunas = computed(() => [
  { chave: 'data', rotulo: 'Data', formatar: (a) => formatarData(a.data) },
  ...(comNome.value ? [{ chave: 'beneficiario', rotulo: 'Beneficiário' }] : []),
  { chave: 'projeto', rotulo: 'Projeto', formatar: (a) => a.projeto || 'Serviço avulso' },
  { chave: 'situacao', rotulo: 'Status' },
]);
</script>

<template>
  <CabecalhoPainel
    v-model="dias"
    titulo="Dashboard Atendimentos"
    descricao="Consulte os registros e os indicadores de atendimentos."
    :opcoes-periodo="PERIODOS_PADRAO"
  >
    <BotaoImportarCsv titulo="Enviar CSV de atendimentos" tabela="atendimentos" tabela-api="atendimento" @importado="recarregar" />
  </CabecalhoPainel>

  <section class="kpi-grid four-cols" :class="{ 'carregando-painel': carregando }">
    <KpiCard icone="atendimentos.png" rotulo="Atendimentos" :valor="valorKpi(d.kpi('registrados'))" />
    <KpiCard icone="concluidos.png" rotulo="Concluídos" :valor="valorKpi(d.kpi('concluidos'))" />
    <KpiCard icone="atividades.png" rotulo="Em Andamento" :valor="valorKpi(d.kpi('em_andamento'))" />
    <KpiCard icone="inativos.png" rotulo="Cancelados" :valor="valorKpi(d.kpi('cancelados'))" />
  </section>

  <section class="charts-grid" :class="{ 'carregando-painel': carregando }">
    <div class="chart-card">
      <h2>Atendimentos mensais</h2>
      <GraficoLinha :series="d.serie('por_mes')" :formatar-rotulo="(r) => rotuloMes(r)" vazio-texto="Nenhum atendimento no período." />
    </div>
    <div class="chart-card">
      <h2>Status dos Atendimentos</h2>
      <GraficoRosca :itens="situacoes" :centro="{ valor: total, rotulo: 'Total' }" vazio-texto="Nenhum atendimento no período." />
    </div>
  </section>

  <TabelaPainel
    titulo="Últimos Atendimentos"
    :colunas="colunas"
    :linhas="d.tabela.linhas"
    :carregando="carregando"
    :erro="erro"
    vazio-texto="Nenhum atendimento no período."
  >
    <template #situacao="{ linha }"><EtiquetaSituacao :situacao="linha.situacao" /></template>
  </TabelaPainel>
</template>
