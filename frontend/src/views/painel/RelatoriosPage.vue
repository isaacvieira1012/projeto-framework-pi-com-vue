<script setup>
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue';
import CabecalhoPainel from '../../components/CabecalhoPainel.vue';
import PaginacaoLista from '../../components/PaginacaoLista.vue';
import MensagemFormulario from '../../components/MensagemFormulario.vue';
import { api, descreverErro } from '../../api/cliente';
import { useConsulta } from '../../composables/useConsulta';
import { sessao } from '../../stores/sessao';
import { formatarData, formatarDataHora, numero } from '../../utils/formato';

const POR_PAGINA = 10;
const ROTULOS = {
  nome: 'Nome', data_nascimento: 'Data de nascimento', cpf: 'CPF', contato: 'Contato', ativo: 'Ativo',
  data_cadastro: 'Data de cadastro', unidade: 'Unidade', data: 'Data', tipo: 'Tipo', visitado: 'Visitado',
  finalidade: 'Finalidade', observacoes: 'Observações', resultado: 'Resultado', status: 'Status',
  responsavel: 'Responsável', tipo_refeicao: 'Refeição', quantidade_servida: 'Quantidade servida',
  beneficiarios_atendidos: 'Beneficiários atendidos', desperdicio_kg: 'Desperdício (kg)', producao_kg: 'Produção (kg)',
  beneficiario_id: 'Id do beneficiário', beneficiario_cpf: 'CPF do beneficiário', projeto_codigo: 'Código do projeto',
  situacao: 'Situação', beneficiario_nome: 'Nome do beneficiário', projeto_nome: 'Nome do projeto',
  atividade_id: 'Id da atividade', justificativa: 'Justificativa', projeto: 'Projeto', atividade: 'Atividade',
  codigo: 'Código', descricao: 'Descrição', objetivos: 'Objetivos', responsavel_email: 'E-mail do responsável',
  data_inicio: 'Início', data_fim: 'Fim', telefone: 'Telefone', email: 'E-mail', area_atuacao: 'Área de atuação',
  disponibilidade: 'Disponibilidade', categoria: 'Categoria', estado_conservacao: 'Estado de conservação',
  espaco_id: 'Id do espaço', data_aquisicao: 'Data de aquisição', espaco: 'Espaço', endereco: 'Endereço',
  secao: 'Seção', chave: 'Chave', rotulo: 'Rótulo', valor: 'Valor', unidade_medida: 'Unidade de medida',
};
const FILTROS = ['data_inicio', 'data_fim', 'unidade_id', 'projeto_id'];
const GRUPOS = [['dados', 'Dados (podem ser importados de volta)'], ['dashboard', 'Indicadores dos dashboards']];

const ehAdmin = computed(() => sessao.usuario && sessao.usuario.perfil === 'admin');

const tipos = ref([]);
const unidades = ref([]);
const projetos = ref([]);
const mensagem = ref(null);

const form = reactive({ tipo: '', data_inicio: '', data_fim: '', unidade_id: '', projeto_id: '', nome: '', colunas: [] });
const tipoAtual = computed(() => tipos.value.find((t) => t.tipo === form.tipo));
const aceita = (filtro) => Boolean(tipoAtual.value && tipoAtual.value.filtros.includes(filtro));
const grupos = computed(() => GRUPOS.map(([categoria, rotulo]) => ({ rotulo, tipos: tipos.value.filter((t) => t.categoria === categoria) })).filter((g) => g.tipos.length));
const todasColunas = computed(() => (tipoAtual.value ? [...tipoAtual.value.colunas, ...tipoAtual.value.colunas_extras] : []));

watch(tipoAtual, (tipo) => {
  if (!tipo) return;
  FILTROS.forEach((f) => { if (!tipo.filtros.includes(f)) form[f] = ''; });
  form.colunas = [...tipo.colunas];
});

onMounted(async () => {
  try {
    const [{ dados: listaTipos }, u, p] = await Promise.all([
      api('/relatorios/tipos'),
      api('/unidades?por_pagina=100').catch(() => ({ dados: [] })),
      api('/projetos?por_pagina=100').catch(() => ({ dados: [] })),
    ]);
    tipos.value = listaTipos;
    unidades.value = u.dados;
    projetos.value = p.dados;
    const primeiro = grupos.value[0] && grupos.value[0].tipos[0];
    if (primeiro) form.tipo = primeiro.tipo;
  } catch (erro) {
    mensagem.value = { texto: erro.mensagem || 'Não foi possível carregar os tipos de relatório.', tipo: 'erro' };
  }
});

function montarPedido() {
  const tipo = tipoAtual.value;
  const pedido = { tipo: tipo.tipo };
  FILTROS.forEach((f) => {
    if (aceita(f) && form[f]) pedido[f] = f.endsWith('_id') ? Number(form[f]) : form[f];
  });
  if (form.nome.trim()) pedido.nome = form.nome.trim();
  if (tipo.categoria === 'dados') {
    const padrao = tipo.colunas;
    const igualAoPadrao = form.colunas.length === padrao.length && padrao.every((c) => form.colunas.includes(c));
    if (!igualAoPadrao) pedido.colunas = todasColunas.value.filter((c) => form.colunas.includes(c));
  }
  return pedido;
}

function baixar(id) {
  const link = document.createElement('a');
  link.href = `/api/relatorios/${id}/arquivo`;
  link.download = '';
  document.body.append(link);
  link.click();
  link.remove();
}

const gerando = ref(false);
async function gerar() {
  mensagem.value = null;
  if (!tipoAtual.value) return;
  const pedido = montarPedido();
  if (pedido.colunas && pedido.colunas.length === 0) {
    mensagem.value = { texto: 'Escolha pelo menos uma coluna.', tipo: 'erro' };
    return;
  }
  gerando.value = true;
  try {
    const { dados } = await api('/relatorios', { metodo: 'POST', corpo: pedido });
    mensagem.value = { texto: `"${dados.nome}" gerado com ${dados.linhas} linha(s). O download começou.`, tipo: 'sucesso' };
    baixar(dados.id);
    if (pagina.value === 1) lista.recarregar();
    else pagina.value = 1;
  } catch (erro) {
    mensagem.value = {
      texto: descreverErro(erro, { ...ROTULOS, data_inicio: 'De', data_fim: 'Até', unidade_id: 'Unidade', projeto_id: 'Projeto', colunas: 'Colunas', linhas: 'Linhas' }),
      tipo: 'erro',
    };
  } finally {
    gerando.value = false;
  }
}

const pagina = ref(1);
const lista = useConsulta(() => `/relatorios?pagina=${pagina.value}&por_pagina=${POR_PAGINA}`);
const relatorios = computed(() => (lista.resposta.value && lista.resposta.value.dados) || []);
const total = computed(() => (lista.resposta.value && lista.resposta.value.paginacao.total) || 0);
const colunasTabela = computed(() => (ehAdmin.value ? 7 : 6));
const mensagemLista = computed(() => {
  if (lista.erro.value) return lista.erro.value.mensagem || 'Não foi possível carregar os relatórios.';
  if (lista.carregando.value && !relatorios.value.length) return 'Carregando...';
  if (!relatorios.value.length) return 'Nenhum relatório gerado ainda.';
  return '';
});
const rotuloTipo = (tipo) => (tipos.value.find((t) => t.tipo === tipo) || {}).rotulo || tipo;
const periodo = (r) => (!r.periodo_inicio && !r.periodo_fim ? 'Tudo' : `${formatarData(r.periodo_inicio)} a ${formatarData(r.periodo_fim)}`);

const previa = ref(null);
const secaoPrevia = ref(null);
async function verPrevia(id) {
  try {
    const { dados } = await api(`/relatorios/${id}`);
    previa.value = dados;
    await nextTick();
    secaoPrevia.value.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (erro) {
    lista.erro.value = { mensagem: erro.mensagem || 'Não foi possível abrir o relatório.' };
  }
}
</script>

<template>
  <CabecalhoPainel
    titulo="Relatórios"
    descricao="Gere arquivos CSV com os dados e os indicadores do sistema. Cada arquivo fica guardado para baixar de novo."
  />

  <section class="cartao relatorio-form" aria-labelledby="tituloNovo">
    <h2 id="tituloNovo" class="tabela-titulo">Novo relatório</h2>
    <form novalidate @submit.prevent="gerar">
      <div class="relatorio-campos">
        <label class="relatorio-campo relatorio-campo--largo">
          <span>O que exportar</span>
          <select v-model="form.tipo" name="tipo" required>
            <optgroup v-for="g in grupos" :key="g.rotulo" :label="g.rotulo">
              <option v-for="t in g.tipos" :key="t.tipo" :value="t.tipo">{{ t.rotulo }}</option>
            </optgroup>
          </select>
        </label>
        <label v-if="aceita('data_inicio')" class="relatorio-campo">
          <span>De</span>
          <input v-model="form.data_inicio" type="date" name="data_inicio">
        </label>
        <label v-if="aceita('data_fim')" class="relatorio-campo">
          <span>Até</span>
          <input v-model="form.data_fim" type="date" name="data_fim">
        </label>
        <label v-if="aceita('unidade_id')" class="relatorio-campo">
          <span>Unidade</span>
          <select v-model="form.unidade_id" name="unidade_id">
            <option value="">Todas as unidades</option>
            <option v-for="u in unidades" :key="u.id" :value="u.id">{{ u.nome }}</option>
          </select>
        </label>
        <label v-if="aceita('projeto_id')" class="relatorio-campo">
          <span>Projeto</span>
          <select v-model="form.projeto_id" name="projeto_id">
            <option value="">Todos os projetos</option>
            <option v-for="p in projetos" :key="p.id" :value="p.id">{{ p.codigo }} — {{ p.nome }}</option>
          </select>
        </label>
        <label class="relatorio-campo relatorio-campo--largo">
          <span>Nome do relatório (opcional)</span>
          <input v-model="form.nome" type="text" name="nome" maxlength="150" placeholder="Ex.: Refeições de outubro">
        </label>
      </div>

      <fieldset v-if="tipoAtual && tipoAtual.categoria !== 'dashboard'" class="relatorio-colunas">
        <legend>Colunas</legend>
        <div class="relatorio-colunas-lista">
          <label
            v-for="coluna in todasColunas" :key="coluna"
            class="relatorio-coluna" :class="{ 'relatorio-coluna--extra': tipoAtual.colunas_extras.includes(coluna) }"
          >
            <input v-model="form.colunas" type="checkbox" :value="coluna">
            <span>{{ ROTULOS[coluna] || coluna }}</span>
          </label>
        </div>
        <p class="relatorio-dica">
          {{ tipoAtual.colunas_extras.length
            ? 'Com só as colunas padrão, o arquivo pode ser importado de volta pelo "Enviar CSV". As colunas em itálico são só para leitura.'
            : 'Com as colunas padrão, o arquivo pode ser importado de volta pelo "Enviar CSV".' }}
        </p>
      </fieldset>

      <MensagemFormulario :mensagem="mensagem" />

      <div class="relatorio-acoes">
        <button type="submit" class="btn-primary" :disabled="gerando || !tipoAtual">{{ gerando ? 'Gerando...' : 'Gerar e baixar CSV' }}</button>
      </div>
    </form>
  </section>

  <section class="cartao">
    <h2 class="tabela-titulo relatorio-lista-titulo">Relatórios gerados</h2>
    <div class="tabela-rolagem">
      <table class="tabela-lista">
        <thead>
          <tr>
            <th>Relatório</th><th>Período</th><th>Linhas</th><th>Gerado em</th>
            <th v-if="ehAdmin">Gerado por</th>
            <th>Ações</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="mensagemLista" class="empty-row"><td :colspan="colunasTabela">{{ mensagemLista }}</td></tr>
          <tr v-for="r in relatorios" v-else :key="r.id">
            <td><div class="pessoa"><div><strong>{{ r.nome }}</strong><small>{{ rotuloTipo(r.tipo) }}</small></div></div></td>
            <td>{{ periodo(r) }}</td>
            <td>{{ numero(r.linhas) }}</td>
            <td>{{ formatarDataHora(r.gerado_em) }}</td>
            <td v-if="ehAdmin">{{ r.usuario_nome }}</td>
            <td>
              <div class="acoes">
                <button type="button" class="botao-link relatorio-botao" @click="verPrevia(r.id)">Ver</button>
                <button type="button" class="botao-link relatorio-botao" @click="baixar(r.id)">Baixar</button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <PaginacaoLista v-model:pagina="pagina" :por-pagina="POR_PAGINA" :total="total" nome="relatório(s)" />
  </section>

  <section v-if="previa" ref="secaoPrevia" class="cartao relatorio-previa" aria-labelledby="tituloPrevia">
    <div class="relatorio-previa-topo">
      <h2 id="tituloPrevia" class="tabela-titulo">{{ previa.nome }}</h2>
      <button type="button" class="botao-link" @click="previa = null">Fechar</button>
    </div>
    <div class="tabela-rolagem">
      <table class="tabela-lista">
        <thead><tr><th v-for="c in previa.previa.cabecalho" :key="c">{{ ROTULOS[c] || c }}</th></tr></thead>
        <tbody>
          <tr v-if="!previa.previa.linhas.length" class="empty-row">
            <td :colspan="Math.max(1, previa.previa.cabecalho.length)">O arquivo não tem linhas para os filtros escolhidos.</td>
          </tr>
          <tr v-for="(linha, i) in previa.previa.linhas" v-else :key="i">
            <td v-for="c in previa.previa.cabecalho" :key="c">{{ linha[c] || '' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="relatorio-dica">
      {{ previa.linhas > previa.previa.linhas.length
        ? `Mostrando as primeiras ${previa.previa.linhas.length} de ${previa.linhas} linhas. Baixe o arquivo para ver tudo.`
        : `${previa.linhas} linha(s).` }}
    </p>
  </section>
</template>
