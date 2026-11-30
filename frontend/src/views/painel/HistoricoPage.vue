<script setup>
import { computed, onMounted, ref } from 'vue';
import CabecalhoPainel from '../../components/CabecalhoPainel.vue';
import KpiCard from '../../components/KpiCard.vue';
import TabelaPainel from '../../components/TabelaPainel.vue';
import GraficoBarrasAgrupadas from '../../components/graficos/GraficoBarrasAgrupadas.vue';
import { api } from '../../api/cliente';
import { useConsulta } from '../../composables/useConsulta';
import { marcarAtualizado, useAtualizacaoAutomatica } from '../../composables/useAtualizacaoAutomatica';
import { sessao } from '../../stores/sessao';
import { MESES, formatarDataHora, mesAnterior, mesAtual, nomeMes, numero } from '../../utils/formato';

const COR_A = '#2f80ed';
const COR_B = '#57a773';
const CARDS = [
  { chave: 'atendimentos', rotulo: 'Total de atendimentos', icone: 'atendimentos.png' },
  { chave: 'beneficiarios_atendidos', rotulo: 'Beneficiários atendidos', icone: 'beneficiarios.png' },
  { chave: 'horas_atendimento', rotulo: 'Horas de atendimento', icone: 'horas.png' },
  { chave: 'projetos_ativos', rotulo: 'Projetos ativos', icone: 'projetos.png' },
];
const MODULOS = {
  usuario: 'Usuários', unidade: 'Unidades', projeto: 'Projetos', atividade: 'Atividades', categoria: 'Categorias',
  beneficiario: 'Beneficiários', beneficiario_projeto: 'Beneficiários', atendimento: 'Atendimentos', frequencia: 'Frequência',
  patrimonio: 'Patrimônio', espaco: 'Espaços', utilizacao_espaco: 'Reservas', voluntario: 'Voluntários',
  participacao_voluntario: 'Voluntários', visita: 'Visitas', refeicao: 'Refeições', importacao_csv: 'Importação CSV', relatorio: 'Relatórios',
};
const ACOES = {
  criar: 'Cadastro', editar: 'Edição', corrigir: 'Correção', alterar_status: 'Mudança de situação', movimentar: 'Movimentação',
  importar: 'Importação de CSV', aprovar: 'Aprovação', login: 'Entrada no sistema', login_falhou: 'Tentativa de entrada',
  logout: 'Saída do sistema', redefinir_senha: 'Redefinição de senha', exportar: 'Exportação de relatório',
};

const atual = mesAtual();
const anoAtual = new Date().getFullYear();
const anos = [anoAtual, anoAtual - 1, anoAtual - 2];

const opcoesMes = [];
for (let i = 0, m = atual; i < 24; i += 1, m = mesAnterior(m)) opcoesMes.push(m);

const ano = ref(anoAtual);
const mesesDoAno = useConsulta(() => `/historico/meses?ano=${ano.value}`);
const situacoes = computed(() => Object.fromEntries(((mesesDoAno.resposta.value && mesesDoAno.resposta.value.dados.meses) || []).map((m) => [m.mes, m.situacao])));

const mesA = ref(mesAnterior(atual));
const mesB = ref(atual);
const escolhendo = ref('A');

const grade = computed(() => MESES.map((nome, i) => {
  const valor = `${ano.value}-${String(i + 1).padStart(2, '0')}`;
  const situacao = situacoes.value[valor] || 'pendente';
  return {
    valor, nome, situacao,
    titulo: situacao === 'enviado' ? 'Mês com registros' : situacao === 'futuro' ? 'Mês ainda não chegou' : 'Mês sem registros',
  };
}));

function clicarMes(valor) {
  if (escolhendo.value === 'A') {
    mesA.value = valor;
    escolhendo.value = 'B';
  } else {
    mesB.value = valor;
    escolhendo.value = 'A';
    comparar();
  }
}

const comparativo = ref(null);
const comparados = ref({ a: mesA.value, b: mesB.value });
const erroComparacao = ref(null);
const comparando = ref(false);

async function comparar() {
  if (!mesA.value || !mesB.value) return;
  comparados.value = { a: mesA.value, b: mesB.value };
  comparando.value = true;
  erroComparacao.value = null;
  try {
    const { dados } = await api(`/historico/comparativo?mes_a=${mesA.value}&mes_b=${mesB.value}`);
    comparativo.value = dados;
    marcarAtualizado();
  } catch (e) {
    erroComparacao.value = e;
  } finally {
    comparando.value = false;
  }
}

useAtualizacaoAutomatica(async () => {
  if (comparando.value) return;
  const { a, b } = comparados.value;
  try {
    const { dados } = await api(`/historico/comparativo?mes_a=${a}&mes_b=${b}`);
    if (comparados.value.a === a && comparados.value.b === b) {
      comparativo.value = dados;
      erroComparacao.value = null;
      marcarAtualizado();
    }
  } catch {}
});

function limpar() {
  mesA.value = mesAnterior(atual);
  mesB.value = atual;
  escolhendo.value = 'A';
  comparar();
}

function formatar(valor, unidade) {
  if (valor === null || valor === undefined) return '—';
  if (unidade === '%') return `${String(valor).replace('.', ',')}%`;
  return numero(valor);
}
function textoVariacao(ind) {
  if (ind.variacao === null || ind.variacao === undefined) return '—';
  const sinal = ind.variacao > 0 ? '+' : '';
  const n = String(ind.variacao).replace('.', ',');
  return ind.tipo_variacao === 'pontos' ? `${sinal}${n} p.p.` : `${sinal}${n}%`;
}
const classeVariacao = (ind) => (ind.variacao > 0 ? 'etiqueta--verde' : ind.variacao < 0 ? 'etiqueta--vermelho' : 'etiqueta--cinza');

const indicadores = computed(() => (comparativo.value && comparativo.value.indicadores) || []);
const indicador = (chave) => indicadores.value.find((i) => i.chave === chave);
const valorCard = (chave) => {
  const ind = indicador(chave);
  if (!ind) return '—';
  const sufixo = chave === 'horas_atendimento' && ind.valor_b !== null ? 'h' : '';
  return `${formatar(ind.valor_b, ind.unidade_medida)}${sufixo}`;
};
const nomeCurto = (valor) => nomeMes(valor).split(' /')[0];
const seriesGrafico = computed(() => [{ rotulo: nomeMes(comparados.value.a), cor: COR_A }, { rotulo: nomeMes(comparados.value.b), cor: COR_B }]);

const veRegistros = computed(() => sessao.usuario && ['admin', 'supervisor'].includes(sessao.usuario.perfil));
const registros = useConsulta(() => (veRegistros.value ? '/auditoria?por_pagina=10' : null));
const colunasRegistros = [
  { chave: 'data_hora', rotulo: 'Data', formatar: (r) => formatarDataHora(r.data_hora) },
  { chave: 'entidade', rotulo: 'Módulo', formatar: (r) => MODULOS[r.entidade] || r.entidade },
  { chave: 'acao', rotulo: 'Ação', formatar: (r) => ACOES[r.acao] || r.acao },
  { chave: 'usuario_nome', rotulo: 'Responsável' },
  { chave: 'entidade_id', rotulo: 'Registro', formatar: (r) => (r.entidade_id ? `#${r.entidade_id}` : '—') },
];

onMounted(comparar);
</script>

<template>
  <CabecalhoPainel titulo="Histórico" descricao="Consulte os dados mês a mês e compare períodos diferentes." />

  <section class="cartao historico-meses">
    <div class="historico-meses-topo">
      <h2 class="tabela-titulo">
        Meses enviados —
        <select v-model.number="ano" aria-label="Ano">
          <option v-for="a in anos" :key="a" :value="a">{{ a }}</option>
        </select>
      </h2>
      <ul class="historico-legenda">
        <li><span class="ponto ponto--enviado" /> Enviado</li>
        <li><span class="ponto ponto--pendente" /> Pendente</li>
      </ul>
    </div>
    <div class="historico-grade-meses">
      <button
        v-for="m in grade" :key="m.valor" type="button"
        class="historico-mes" :class="[`historico-mes--${m.situacao}`, { 'historico-mes--a': m.valor === mesA, 'historico-mes--b': m.valor === mesB }]"
        :title="m.titulo" :disabled="m.situacao === 'futuro'"
        @click="clicarMes(m.valor)"
      >
        {{ m.nome }}
        <span v-if="m.valor === mesA" class="historico-marca">A</span>
        <span v-if="m.valor === mesB" class="historico-marca historico-marca--b">B</span>
      </button>
    </div>
    <p class="relatorio-dica">Clique em dois meses para comparar: o primeiro vira A, o segundo vira B.</p>
  </section>

  <section class="cartao filtros historico-comparar">
    <strong>Comparar</strong>
    <select v-model="mesA" aria-label="Mês A">
      <option v-for="o in opcoesMes" :key="o" :value="o">{{ nomeMes(o) }}</option>
    </select>
    <span>com</span>
    <select v-model="mesB" aria-label="Mês B">
      <option v-for="o in opcoesMes" :key="o" :value="o">{{ nomeMes(o) }}</option>
    </select>
    <button type="button" class="btn-primary" :disabled="comparando" @click="comparar">Comparar</button>
    <button type="button" class="botao-link" @click="limpar">Limpar</button>
  </section>

  <section class="kpi-grid four-cols" :class="{ 'carregando-painel': comparando }">
    <KpiCard v-for="c in CARDS" :key="c.chave" :icone="c.icone" :rotulo="c.rotulo" :valor="valorCard(c.chave)">
      <div class="historico-kpi-rodape">
        <template v-if="indicador(c.chave)">
          <span>{{ nomeCurto(comparados.a) }}: {{ formatar(indicador(c.chave).valor_a, indicador(c.chave).unidade_medida) }}</span>
          <span class="etiqueta" :class="classeVariacao(indicador(c.chave))">{{ textoVariacao(indicador(c.chave)) }}</span>
        </template>
      </div>
    </KpiCard>
  </section>

  <section class="charts-grid" :class="{ 'carregando-painel': comparando }">
    <div class="chart-card">
      <h2>Comparativo por categoria</h2>
      <GraficoBarrasAgrupadas
        :itens="(comparativo && comparativo.por_categoria) || []" :series="seriesGrafico"
        vazio-texto="Nenhum atendimento nos dois meses."
      />
    </div>
    <div class="chart-card">
      <h2>Resumo da comparação</h2>
      <div class="tabela-rolagem">
        <table class="tabela-lista historico-resumo">
          <thead>
            <tr><th>Indicador</th><th>{{ nomeMes(comparados.a) }}</th><th>{{ nomeMes(comparados.b) }}</th><th>Variação</th></tr>
          </thead>
          <tbody>
            <tr v-if="erroComparacao" class="empty-row"><td colspan="4">Não foi possível comparar: {{ erroComparacao.mensagem }}</td></tr>
            <tr v-for="ind in indicadores" v-else :key="ind.chave">
              <td>{{ ind.rotulo.replace(' (sem dado no banco)', '') }}</td>
              <td>{{ formatar(ind.valor_a, ind.unidade_medida) }}</td>
              <td>{{ formatar(ind.valor_b, ind.unidade_medida) }}</td>
              <td><span class="etiqueta" :class="classeVariacao(ind)">{{ textoVariacao(ind) }}</span></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </section>

  <TabelaPainel
    v-if="veRegistros"
    titulo="Registros históricos"
    :colunas="colunasRegistros"
    :linhas="(registros.resposta.value && registros.resposta.value.dados) || []"
    :carregando="registros.carregando.value"
    :erro="registros.erro.value"
    prefixo-erro="Não foi possível carregar os registros"
    vazio-texto="Nenhum registro nos últimos 30 dias."
  />
</template>
