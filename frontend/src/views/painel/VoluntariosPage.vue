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
import { corDaVez } from '../../utils/rotulos';
import { sessao } from '../../stores/sessao';

const veLista = computed(() => sessao.usuario && sessao.usuario.perfil !== 'visualizador');

const { dias, consulta } = usePeriodo();
const { resposta, carregando, erro, recarregar } = useConsulta(() => `/dashboard/voluntarios?${consulta.value}`);
const lista = useConsulta(() => (veLista.value ? '/voluntarios?ordenar=recentes&por_pagina=5' : null));
const d = computed(() => lerDashboard(resposta.value));

const areas = computed(() => d.value.serie('por_area_atuacao').map((s, i) => ({ rotulo: s.rotulo, valor: s.valor, cor: corDaVez(i) })));
const totalAreas = computed(() => areas.value.reduce((t, s) => t + s.valor, 0));
const linhas = computed(() => (lista.resposta.value && lista.resposta.value.dados) || []);

function aposImportar() {
  recarregar();
  lista.recarregar();
}

const colunas = [
  { chave: 'data_cadastro', rotulo: 'Data', formatar: (v) => formatarData(v.data_cadastro) },
  { chave: 'nome', rotulo: 'Nomes' },
  { chave: 'area_atuacao', rotulo: 'Área de atuação' },
  { chave: 'unidades', rotulo: 'Unidades', formatar: () => '—' },
  { chave: 'situacao', rotulo: 'Status' },
];
</script>

<template>
  <CabecalhoPainel
    v-model="dias"
    titulo="Dashboard Voluntários"
    descricao="Acompanhe os cadastros, a atuação e a participação dos voluntários"
    :opcoes-periodo="PERIODOS_PADRAO"
  >
    <BotaoImportarCsv titulo="Enviar CSV de voluntários" tabela="voluntarios" tabela-api="voluntario" @importado="aposImportar" />
  </CabecalhoPainel>

  <div v-if="erro" class="aviso-painel" role="alert">Não foi possível carregar o dashboard: {{ erro.mensagem }}</div>

  <section class="kpi-grid four-cols" :class="{ 'carregando-painel': carregando }">
    <KpiCard icone="voluntarios.png" rotulo="Voluntários" :valor="valorKpi(d.kpi('total_voluntarios'))" />
    <KpiCard icone="ativos.png" rotulo="Ativos" :valor="valorKpi(d.kpi('voluntarios_ativos'))" />
    <KpiCard icone="atividades.png" rotulo="Em Atividades" :valor="valorKpi(d.kpi('participantes_no_periodo'))" />
    <KpiCard icone="inativos.png" rotulo="Inativos" :valor="valorKpi(d.kpi('inativos'))" />
  </section>

  <section class="charts-grid" :class="{ 'carregando-painel': carregando }">
    <div class="chart-card">
      <h2>Voluntários por área de atuação</h2>
      <GraficoRosca
        :itens="areas" :centro="{ valor: totalAreas, rotulo: 'Voluntários' }"
        :legenda="(item) => `${item.valor}`" vazio-texto="Nenhum voluntário cadastrado."
      />
    </div>
    <div class="chart-card">
      <h2>Evolução de voluntários ativos</h2>
      <GraficoLinha :series="d.serie('ativos_por_mes')" :formatar-rotulo="(r) => rotuloMes(r)" vazio-texto="Nenhum voluntário ativo no período." />
    </div>
  </section>

  <TabelaPainel
    titulo="Últimos voluntários cadastrados"
    :colunas="colunas"
    :linhas="linhas"
    :carregando="lista.carregando.value"
    :erro="lista.erro.value"
    prefixo-erro="Não foi possível carregar os voluntários"
    :aviso="veLista ? '' : 'A lista de voluntários é visível para administradores, supervisores e operadores.'"
    vazio-texto="Nenhum voluntário cadastrado."
  >
    <template #situacao="{ linha }"><EtiquetaSituacao :situacao="linha.situacao" /></template>
  </TabelaPainel>
</template>
