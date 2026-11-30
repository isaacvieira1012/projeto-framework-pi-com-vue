<script setup>
import { computed } from 'vue';
import CabecalhoPainel from '../../components/CabecalhoPainel.vue';
import KpiCard from '../../components/KpiCard.vue';
import TabelaPainel from '../../components/TabelaPainel.vue';
import EtiquetaSituacao from '../../components/EtiquetaSituacao.vue';
import GraficoLinha from '../../components/graficos/GraficoLinha.vue';
import GraficoRosca from '../../components/graficos/GraficoRosca.vue';
import { useConsulta, lerDashboard } from '../../composables/useConsulta';
import { usePeriodo, PERIODOS_PADRAO } from '../../composables/usePeriodo';
import { formatarData, rotuloMes, valorKpi } from '../../utils/formato';
import { corDaVez } from '../../utils/rotulos';

const TIPOS = { sala: 'Sala', auditorio: 'Auditório', refeitorio: 'Refeitório', quadra: 'Quadra', laboratorio: 'Laboratório', outro: 'Outro' };
const capitalizar = (texto) => texto.charAt(0).toUpperCase() + texto.slice(1);

const { dias, consulta } = usePeriodo();
const { resposta, carregando, erro } = useConsulta(() => `/dashboard/espacos?${consulta.value}`);
const reservas = useConsulta(() => '/espacos/utilizacoes?por_pagina=10');
const d = computed(() => lerDashboard(resposta.value));

const porTipo = computed(() => d.value.serie('espacos_por_tipo').map((s, i) => ({
  rotulo: TIPOS[s.rotulo] || capitalizar(s.rotulo), valor: s.valor, cor: corDaVez(i),
})));
const totalTipos = computed(() => porTipo.value.reduce((t, s) => t + s.valor, 0));
const ocupacao = computed(() => d.value.serie('taxa_ocupacao_por_mes').map((s) => ({ rotulo: s.rotulo, valor: Math.round(s.valor * 1000) / 10 })));

const linhasReservas = computed(() => (reservas.resposta.value && reservas.resposta.value.dados) || []);
const colunas = [
  { chave: 'data', rotulo: 'Data', formatar: (r) => formatarData(r.data) },
  { chave: 'horarios', rotulo: 'Horários', formatar: (r) => `${r.hora_inicio} – ${r.hora_fim}` },
  { chave: 'espaco_nome', rotulo: 'Espaço' },
  { chave: 'finalidade', rotulo: 'Finalidade', formatar: (r) => r.atividade || r.projeto_nome },
  { chave: 'responsavel_nome', rotulo: 'Responsáveis' },
  { chave: 'status', rotulo: 'Status' },
];
</script>

<template>
  <CabecalhoPainel
    v-model="dias"
    titulo="Dashboard Espaços"
    descricao="Acompanhe a disponibilidade, a utilização e as reservas dos espaços"
    :opcoes-periodo="PERIODOS_PADRAO"
  />

  <div v-if="erro" class="aviso-painel" role="alert">Não foi possível carregar o dashboard: {{ erro.mensagem }}</div>

  <section class="kpi-grid four-cols" :class="{ 'carregando-painel': carregando }">
    <KpiCard icone="espacos.png" rotulo="Total de Espaços" :valor="valorKpi(d.kpi('total_espacos'))" />
    <KpiCard icone="disponiveis.png" rotulo="Disponíveis" :valor="valorKpi(d.kpi('livres_hoje'))" />
    <KpiCard icone="reservados.png" rotulo="Reservados" :valor="valorKpi(d.kpi('reservados_hoje'))" />
    <KpiCard icone="manutencao.png" rotulo="Em Manutenção" :valor="valorKpi(d.kpi('em_manutencao'))" />
  </section>

  <section class="charts-grid" :class="{ 'carregando-painel': carregando }">
    <div class="chart-card">
      <h2>Espaços por tipo</h2>
      <GraficoRosca
        :itens="porTipo" :centro="{ valor: totalTipos, rotulo: 'Espaços' }"
        :legenda="(item) => `${item.valor}`" vazio-texto="Nenhum espaço cadastrado."
      />
    </div>
    <div class="chart-card">
      <h2>Taxa de ocupação dos espaços (%)</h2>
      <GraficoLinha :series="ocupacao" :formatar-rotulo="(r) => rotuloMes(r)" vazio-texto="Nenhuma reserva no período." />
    </div>
  </section>

  <TabelaPainel
    titulo="Últimas reservas dos espaços"
    :colunas="colunas"
    :linhas="linhasReservas"
    :carregando="reservas.carregando.value"
    :erro="reservas.erro.value"
    prefixo-erro="Não foi possível carregar as reservas"
    vazio-texto="Nenhuma reserva encontrada."
  >
    <template #status="{ linha }"><EtiquetaSituacao :situacao="linha.status" /></template>
  </TabelaPainel>
</template>
