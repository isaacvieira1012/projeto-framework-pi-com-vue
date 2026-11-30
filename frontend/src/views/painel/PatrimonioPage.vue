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
import { formatarData, porcento, rotuloMes, valorKpi } from '../../utils/formato';
import { corDaVez } from '../../utils/rotulos';

const CATEGORIAS = {
  informatica: 'Informática', mobiliario: 'Mobiliário', 'mobiliário': 'Mobiliário', cozinha: 'Cozinha',
  instrumentos: 'Instrumentos musicais', esporte: 'Esporte', 'equipamentos de ti': 'Equipamentos de TI',
  'equip. audiovisual': 'Equipamentos audiovisuais', 'sem categoria': 'Sem categoria',
};
const rotuloCategoria = (texto) => CATEGORIAS[texto] || texto.charAt(0).toUpperCase() + texto.slice(1);

const { dias, consulta } = usePeriodo();
const { resposta, carregando, erro, recarregar } = useConsulta(() => `/dashboard/patrimonio?${consulta.value}`);
const d = computed(() => lerDashboard(resposta.value));

const categorias = computed(() => {
  const soma = new Map();
  for (const s of d.value.serie('patrimonios_por_categoria')) {
    const rotulo = rotuloCategoria(s.rotulo);
    soma.set(rotulo, (soma.get(rotulo) || 0) + s.valor);
  }
  return [...soma].map(([rotulo, valor]) => ({ rotulo, valor })).sort((a, b) => b.valor - a.valor)
    .map((s, i) => ({ ...s, cor: corDaVez(i) }));
});
const total = computed(() => categorias.value.reduce((t, s) => t + s.valor, 0));

const colunas = [
  { chave: 'data', rotulo: 'Data', formatar: (m) => formatarData(m.data) },
  { chave: 'codigo', rotulo: 'Código' },
  { chave: 'bem', rotulo: 'Patrimônio' },
  { chave: 'descricao', rotulo: 'Descrição' },
  { chave: 'responsavel', rotulo: 'Responsáveis' },
  { chave: 'situacao', rotulo: 'Status' },
];
</script>

<template>
  <CabecalhoPainel
    v-model="dias"
    titulo="Dashboard Patrimônio"
    descricao="Acompanhe o controle e a distribuição dos bens patrimoniais."
    :opcoes-periodo="PERIODOS_PADRAO"
  >
    <BotaoImportarCsv titulo="Enviar CSV de patrimônio" tabela="patrimonio" tabela-api="patrimonio" @importado="recarregar" />
  </CabecalhoPainel>

  <section class="kpi-grid four-cols" :class="{ 'carregando-painel': carregando }">
    <KpiCard icone="patrimonio.png" rotulo="Patrimônios" :valor="valorKpi(d.kpi('total_patrimonios'))" />
    <KpiCard icone="ativos.png" rotulo="Em uso" :valor="valorKpi(d.kpi('em_uso'))" />
    <KpiCard icone="manutencao.png" rotulo="Em Manutenção" :valor="valorKpi(d.kpi('em_manutencao'))" />
    <KpiCard icone="inativos.png" rotulo="Inativos" :valor="valorKpi(d.kpi('baixados'))" />
  </section>

  <section class="charts-grid" :class="{ 'carregando-painel': carregando }">
    <div class="chart-card">
      <h2>Patrimônio por categoria</h2>
      <GraficoRosca
        :itens="categorias" :centro="{ valor: total, rotulo: 'Patrimônios' }"
        :legenda="(item, f) => `${item.valor} (${porcento(f)})`" vazio-texto="Nenhum bem cadastrado."
      />
    </div>
    <div class="chart-card">
      <h2>Evolução do total de patrimônio</h2>
      <GraficoLinha :series="d.serie('evolucao_total')" :formatar-rotulo="(r) => rotuloMes(r, { comAno: true })" vazio-texto="Nenhum bem cadastrado." />
    </div>
  </section>

  <TabelaPainel
    titulo="Últimas movimentações dos patrimônios"
    :colunas="colunas"
    :linhas="d.tabela.linhas"
    :carregando="carregando"
    :erro="erro"
    vazio-texto="Nenhuma movimentação no período."
  >
    <template #situacao="{ linha }"><EtiquetaSituacao :situacao="linha.situacao" /></template>
  </TabelaPainel>
</template>
