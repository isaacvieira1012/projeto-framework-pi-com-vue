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
import { formatarData, numero, porcento, rotuloMes, valorKpi } from '../../utils/formato';

const TIPOS = {
  cafe_da_manha: { rotulo: 'Café da manhã', cor: '#2f80ed' },
  almoco: { rotulo: 'Almoço', cor: '#14b8a6' },
  lanche: { rotulo: 'Lanche', cor: '#f5b400' },
  jantar: { rotulo: 'Jantar', cor: '#a855f7' },
};
const tipo = (chave) => TIPOS[chave] || { rotulo: chave, cor: '#94a3b8' };

const { dias, consulta } = usePeriodo();
const { resposta, carregando, erro, recarregar } = useConsulta(() => `/dashboard/refeicoes?${consulta.value}`);
const d = computed(() => lerDashboard(resposta.value));

const porTipo = computed(() => d.value.serie('por_tipo'));
const almocos = computed(() => (resposta.value ? (porTipo.value.find((s) => s.rotulo === 'almoco') || { valor: 0 }).valor : null));
const fatias = computed(() => porTipo.value.map((s) => ({ rotulo: tipo(s.rotulo).rotulo, valor: s.valor, cor: tipo(s.rotulo).cor })));
const total = computed(() => fatias.value.reduce((t, s) => t + s.valor, 0));

const colunas = [
  { chave: 'data', rotulo: 'Data', formatar: (r) => formatarData(r.data) },
  { chave: 'tipo_refeicao', rotulo: 'Refeição', formatar: (r) => tipo(r.tipo_refeicao).rotulo },
  { chave: 'quantidade_servida', rotulo: 'Quantidade servida', formatar: (r) => numero(r.quantidade_servida) },
  { chave: 'beneficiarios_atendidos', rotulo: 'Beneficiários', formatar: (r) => numero(r.beneficiarios_atendidos) },
  { chave: 'responsavel', rotulo: 'Responsáveis' },
];
</script>

<template>
  <CabecalhoPainel
    v-model="dias"
    titulo="Dashboard das Refeições"
    descricao="Acompanhe o consumo e a distribuição das refeições servidas."
    :opcoes-periodo="PERIODOS_PADRAO"
  >
    <BotaoImportarCsv titulo="Enviar CSV de refeições" tabela="refeicoes" tabela-api="refeicao" @importado="recarregar" />
  </CabecalhoPainel>

  <section class="kpi-grid four-cols" :class="{ 'carregando-painel': carregando }">
    <KpiCard icone="refeicoes.png" rotulo="Refeições servidas" :valor="valorKpi(d.kpi('refeicoes_servidas'))" />
    <KpiCard icone="beneficiarios.png" rotulo="Almoços" :valor="valorKpi(almocos)" />
    <KpiCard icone="horas.png" rotulo="Média diária" :valor="valorKpi(d.kpi('media_por_dia'), { casas: 0 })" />
    <KpiCard icone="projetos.png" rotulo="Desperdício" :valor="valorKpi(d.kpi('desperdicio_percentual'), { sufixo: '%', casas: 1 })" />
  </section>

  <section class="charts-grid" :class="{ 'carregando-painel': carregando }">
    <div class="chart-card">
      <h2>Refeições por tipo</h2>
      <GraficoRosca
        :itens="fatias" :centro="{ valor: total, rotulo: 'Refeições' }"
        :legenda="(item, f) => `${numero(item.valor)} (${porcento(f)})`" vazio-texto="Nenhuma refeição no período."
      />
    </div>
    <div class="chart-card">
      <h2>Evolução de refeições servidas</h2>
      <GraficoLinha :series="d.serie('evolucao')" :formatar-rotulo="(r) => rotuloMes(r, { comAno: true })" vazio-texto="Nenhuma refeição nos últimos 6 meses." />
    </div>
  </section>

  <TabelaPainel
    titulo="Últimos registros das refeições"
    :colunas="colunas"
    :linhas="d.tabela.linhas"
    :carregando="carregando"
    :erro="erro"
    vazio-texto="Nenhuma refeição no período."
  />
</template>
