<script setup>
import { computed, ref } from 'vue';
import CabecalhoPainel from '../../components/CabecalhoPainel.vue';
import KpiCard from '../../components/KpiCard.vue';
import TabelaPainel from '../../components/TabelaPainel.vue';
import EtiquetaSituacao from '../../components/EtiquetaSituacao.vue';
import BotaoImportarCsv from '../../components/BotaoImportarCsv.vue';
import GraficoBarras from '../../components/graficos/GraficoBarras.vue';
import GraficoRosca from '../../components/graficos/GraficoRosca.vue';
import { useConsulta, lerDashboard } from '../../composables/useConsulta';
import { usePeriodo, PERIODOS_PADRAO } from '../../composables/usePeriodo';
import { formatarData, isoLocal, rotuloMes, valorKpi } from '../../utils/formato';
import { corDaVez } from '../../utils/rotulos';

const { dias, consulta } = usePeriodo();
const { resposta, carregando, erro, recarregar } = useConsulta(() => `/dashboard/institucional?${consulta.value}`);
const d = computed(() => lerDashboard(resposta.value));
const aviso = ref('');

const categorias = computed(() => d.value.serie('projetos_por_categoria').map((s, i) => ({ rotulo: s.rotulo, valor: s.valor, cor: corDaVez(i) })));
const totalCategorias = computed(() => categorias.value.reduce((t, s) => t + s.valor, 0));

const DESTINOS = [
  { tabela: 'atendimentos', tabelaApi: 'atendimento', rotulo: 'Atendimentos' },
  { tabela: 'beneficiarios', tabelaApi: 'beneficiario', rotulo: 'Beneficiários' },
  { tabela: 'projetos', tabelaApi: 'projeto', rotulo: 'Projetos' },
];

const colunas = [
  { chave: 'nome', rotulo: 'Projeto' },
  { chave: 'responsavel', rotulo: 'Responsável' },
  { chave: 'periodo', rotulo: 'Período', formatar: (p) => `${formatarData(p.data_inicio)} – ${p.data_fim ? formatarData(p.data_fim) : 'sem fim'}` },
  { chave: 'status', rotulo: 'Status' },
];

const csvValor = (valor) => `"${(valor === null || valor === undefined ? '' : String(valor)).replace(/"/g, '""')}"`;

function exportarCsv() {
  const dados = resposta.value;
  if (!dados) {
    aviso.value = 'Os dados do dashboard ainda não foram carregados.';
    return;
  }
  aviso.value = '';
  const linhas = [['Seção', 'Indicador', 'Valor']];
  (dados.kpis || []).forEach((item) => linhas.push(['Indicadores', item.rotulo || item.chave, item.valor]));
  (dados.graficos || []).forEach((grafico) => {
    (grafico.series || []).forEach((item) => linhas.push([grafico.titulo || grafico.rotulo || grafico.chave, item.rotulo, item.valor]));
  });
  ((dados.tabela && dados.tabela.linhas) || []).forEach((p) => {
    linhas.push(['Projetos em andamento', 'Projeto', p.nome]);
    linhas.push(['Projetos em andamento', 'Responsável', p.responsavel]);
    linhas.push(['Projetos em andamento', 'Data início', p.data_inicio]);
    linhas.push(['Projetos em andamento', 'Data fim', p.data_fim]);
    linhas.push(['Projetos em andamento', 'Status', p.status]);
  });
  const conteudo = `﻿${linhas.map((l) => l.map(csvValor).join(';')).join('\r\n')}`;
  const url = URL.createObjectURL(new Blob([conteudo], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `dashboard_institucional_${isoLocal(new Date())}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
</script>

<template>
  <CabecalhoPainel
    v-model="dias"
    titulo="Dashboard Institucional"
    descricao="Visão geral dos dados da instituição."
    :opcoes-periodo="PERIODOS_PADRAO"
    empilhar
  >
    <BotaoImportarCsv titulo="Enviar arquivo CSV" texto="Importar CSV" :destinos="DESTINOS" @importado="recarregar" />
    <button type="button" class="btn-exportar-csv" @click="exportarCsv">Exportar CSV</button>
  </CabecalhoPainel>

  <div v-if="aviso" class="aviso-painel" role="alert">{{ aviso }}</div>

  <section class="kpi-grid three-cols" :class="{ 'carregando-painel': carregando }">
    <KpiCard icone="atendimentos.png" rotulo="Total de Atendimentos" :valor="valorKpi(d.kpi('total_atendimentos'))" />
    <KpiCard icone="ativos.png" rotulo="Beneficiários Ativos" :valor="valorKpi(d.kpi('beneficiarios_ativos'))" />
    <KpiCard icone="projetos.png" rotulo="Projetos em Andamento" :valor="valorKpi(d.kpi('projetos_em_andamento'))" />
  </section>

  <section class="charts-grid" :class="{ 'carregando-painel': carregando }">
    <div class="chart-card">
      <h2>Atendimentos Recentes</h2>
      <GraficoBarras :series="d.serie('atendimentos_por_mes')" :formatar-rotulo="(r) => rotuloMes(r)" vazio-texto="Nenhum atendimento no período." />
    </div>
    <div class="chart-card">
      <h2>Distribuição por categoria</h2>
      <GraficoRosca :itens="categorias" :centro="{ valor: totalCategorias, rotulo: 'Projetos' }" vazio-texto="Nenhum projeto em andamento." />
    </div>
  </section>

  <TabelaPainel
    titulo="Projetos em Andamento"
    :colunas="colunas"
    :linhas="d.tabela.linhas"
    :carregando="carregando"
    :erro="erro"
    vazio-texto="Nenhum projeto em andamento."
  >
    <template #status="{ linha }"><EtiquetaSituacao :situacao="linha.status" /></template>
  </TabelaPainel>
</template>
