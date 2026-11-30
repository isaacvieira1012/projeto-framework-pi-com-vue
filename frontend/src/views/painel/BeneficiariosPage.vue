<script setup>
import { computed } from 'vue';
import CabecalhoPainel from '../../components/CabecalhoPainel.vue';
import KpiCard from '../../components/KpiCard.vue';
import TabelaPainel from '../../components/TabelaPainel.vue';
import EtiquetaSituacao from '../../components/EtiquetaSituacao.vue';
import BotaoImportarCsv from '../../components/BotaoImportarCsv.vue';
import GraficoBarras from '../../components/graficos/GraficoBarras.vue';
import GraficoRosca from '../../components/graficos/GraficoRosca.vue';
import { useConsulta } from '../../composables/useConsulta';
import { usePeriodo, PERIODOS_PADRAO } from '../../composables/usePeriodo';
import { numero, valorKpi } from '../../utils/formato';

const { dias } = usePeriodo();
const { resposta, carregando, erro, recarregar } = useConsulta(() => `/beneficiarios/dashboard?dias=${encodeURIComponent(dias.value)}`);

const dados = computed(() => (erro.value ? {} : (resposta.value && resposta.value.dados) || {}));
const kpis = computed(() => dados.value.kpis || {});

const semPermissao = computed(() => erro.value && erro.value.codigo === 'SEM_PERMISSAO');
const mensagemErro = computed(() => {
  if (!erro.value) return '';
  return semPermissao.value
    ? 'Seu perfil (visualizador) não tem acesso aos dados individuais de beneficiários.'
    : `Não foi possível carregar os dados: ${erro.value.mensagem}`;
});

const cortarRotulo = (texto) => (texto && texto.length > 16 ? `${texto.slice(0, 15)}…` : (texto || '—'));
const projetos = computed(() => (dados.value.projetos || []).map((p) => ({
  rotulo: p.nome, valor: p.percentual, detalhe: `${p.nome} (${numero(p.total)} beneficiário(s))`,
})));
const perfilEtario = computed(() => {
  const p = dados.value.perfil || {};
  return [
    { rotulo: 'Crianças (0–11)', valor: p.criancas || 0, cor: '#1a8cff' },
    { rotulo: 'Jovens (12–29)', valor: p.jovens || 0, cor: '#52a8ff' },
    { rotulo: 'Adultos (30+)', valor: p.adultos || 0, cor: '#99ccff' },
  ];
});
const lista = computed(() => (dados.value.lista || []).map((b) => ({
  ...b, situacao: String(b.status || '').toLowerCase() === 'ativo' ? 'ativo' : 'inativo',
})));

const colunas = [
  { chave: 'nome', rotulo: 'Nome' },
  { chave: 'cpf', rotulo: 'CPF' },
  { chave: 'projeto', rotulo: 'Projeto' },
  { chave: 'situacao', rotulo: 'Status' },
];
</script>

<template>
  <CabecalhoPainel
    v-model="dias"
    titulo="Dashboard Beneficiário"
    descricao="Consulte e gerencie as informações dos beneficiários"
    :opcoes-periodo="PERIODOS_PADRAO"
  >
    <BotaoImportarCsv titulo="Enviar CSV de beneficiários" tabela="beneficiarios" tabela-api="beneficiario" @importado="recarregar" />
  </CabecalhoPainel>

  <div v-if="erro && !semPermissao" class="aviso-painel" role="alert">{{ mensagemErro }}</div>

  <section class="kpi-grid" :class="{ 'carregando-painel': carregando }">
    <KpiCard icone="totalBeneficiarios.png" rotulo="Total de Beneficiários" :valor="valorKpi(kpis.total)" />
    <KpiCard icone="ativos.png" rotulo="Ativos" :valor="valorKpi(kpis.ativos)" />
    <KpiCard icone="inativos.png" rotulo="Inativos" :valor="valorKpi(kpis.inativos)" />
  </section>

  <section class="charts-grid" :class="{ 'carregando-painel': carregando }">
    <div class="chart-card">
      <h2>Beneficiários por projeto</h2>
      <GraficoBarras
        :series="projetos" :formatar-rotulo="cortarRotulo" sufixo="%"
        :vazio-texto="mensagemErro || 'Nenhum beneficiário vinculado a projetos no período.'"
      />
    </div>
    <div class="chart-card">
      <h2>Perfil dos Beneficiários</h2>
      <GraficoRosca
        :itens="perfilEtario" :legenda="(item) => `${numero(item.valor)}%`"
        :vazio-texto="mensagemErro || 'Sem dados etários cadastrados.'"
      />
    </div>
  </section>

  <TabelaPainel
    titulo="Lista dos Beneficiários"
    class-container="tabela-rolagem"
    :colunas="colunas"
    :linhas="lista"
    :carregando="carregando"
    :aviso="mensagemErro"
    vazio-texto="Nenhum beneficiário encontrado."
  >
    <template #situacao="{ linha }"><EtiquetaSituacao :situacao="linha.situacao" /></template>
  </TabelaPainel>
</template>
