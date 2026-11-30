<script setup>
import { computed } from 'vue';
import CabecalhoPainel from '../../components/CabecalhoPainel.vue';
import KpiCard from '../../components/KpiCard.vue';
import TabelaPainel from '../../components/TabelaPainel.vue';
import BotaoImportarCsv from '../../components/BotaoImportarCsv.vue';
import GraficoLinha from '../../components/graficos/GraficoLinha.vue';
import GraficoRosca from '../../components/graficos/GraficoRosca.vue';
import { useConsulta, lerDashboard } from '../../composables/useConsulta';
import { usePeriodo, PERIODOS_PADRAO } from '../../composables/usePeriodo';
import { formatarData, porcento, rotuloMes, valorKpi } from '../../utils/formato';

const TURNOS = {
  manha: { rotulo: 'Manhã', cor: '#2f80ed' },
  tarde: { rotulo: 'Tarde', cor: '#5aa2f2' },
  noite: { rotulo: 'Noite', cor: '#a9cdf7' },
};

const { dias, consulta } = usePeriodo();
const { resposta, carregando, erro, recarregar } = useConsulta(() => `/dashboard/frequencia?${consulta.value}`);
const d = computed(() => lerDashboard(resposta.value));

const taxa = computed(() => d.value.kpi('taxa_frequencia'));
const presencas = computed(() => valorKpi(taxa.value === null ? null : taxa.value * 100, { sufixo: '%', casas: 1 }));
const ausencias = computed(() => valorKpi(taxa.value === null ? null : 100 - taxa.value * 100, { sufixo: '%', casas: 1 }));

const evolucao = computed(() => d.value.serie('taxa_por_mes').map((s) => ({ rotulo: s.rotulo, valor: Math.round(s.valor * 1000) / 10 })));
const porTurno = computed(() => d.value.serie('por_turno').map((s) => {
  const info = TURNOS[s.rotulo] || { rotulo: 'Sem turno', cor: '#94a3b8' };
  return { rotulo: info.rotulo, valor: s.valor, cor: info.cor };
}));

const colunas = [
  { chave: 'data', rotulo: 'Data', formatar: (f) => formatarData(f.data) },
  { chave: 'projeto', rotulo: 'Projeto', formatar: (f) => `${f.projeto} · ${f.atividade}` },
  { chave: 'presencas', rotulo: 'Presenças', formatar: (f) => porcento(f.percentual_presenca) },
  { chave: 'faltas', rotulo: 'Faltas', formatar: (f) => porcento(f.percentual_falta) },
];
</script>

<template>
  <CabecalhoPainel
    v-model="dias"
    titulo="Dashboard Frequência"
    descricao="Acompanhe a frequência dos atendimentos."
    :opcoes-periodo="PERIODOS_PADRAO"
  >
    <BotaoImportarCsv titulo="Enviar CSV de frequência" tabela="frequencia" tabela-api="frequencia" @importado="recarregar" />
  </CabecalhoPainel>

  <section class="kpi-grid two-cols" :class="{ 'carregando-painel': carregando }">
    <KpiCard icone="presencas.png" rotulo="Presenças" :valor="presencas" />
    <KpiCard icone="ausencias.png" rotulo="Ausências" :valor="ausencias" />
  </section>

  <section class="charts-grid" :class="{ 'carregando-painel': carregando }">
    <div class="chart-card">
      <h2>Evolução da frequência (% de presença)</h2>
      <GraficoLinha :series="evolucao" :formatar-rotulo="(r) => rotuloMes(r)" vazio-texto="Nenhuma chamada no período." />
    </div>
    <div class="chart-card">
      <h2>Distribuição por Período</h2>
      <GraficoRosca :itens="porTurno" vazio-texto="Nenhuma chamada no período." />
    </div>
  </section>

  <TabelaPainel
    :colunas="colunas"
    :linhas="d.tabela.linhas"
    :carregando="carregando"
    :erro="erro"
    vazio-texto="Nenhum registro de frequência no período."
  />
</template>
