<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import ModalBase from './ModalBase.vue';
import { api, descreverErro } from '../api/cliente';

const props = defineProps({
  titulo: { type: String, required: true },
  tabela: { type: String, default: '' },
  tabelaApi: { type: String, default: '' },
  destinos: { type: Array, default: () => [] },
});
const emit = defineEmits(['fechar', 'importado']);

const escolhaDestino = ref('');
const destino = computed(() => {
  if (!props.destinos.length) return { tabela: props.tabela, tabelaApi: props.tabelaApi };
  return props.destinos.find((d) => d.tabela === escolhaDestino.value) || null;
});

const entrada = ref(null);
const arquivo = ref(null);
const arrastando = ref(false);
const status = ref({ texto: 'Nenhum arquivo selecionado', tipo: 'neutro' });
const previa = ref(null);
const importando = ref(false);
let temporizador = null;

const definirStatus = (texto, tipo = 'neutro') => { status.value = { texto, tipo }; };

const tabelasPermitidas = ref([]);
api('/importacao/tabelas').then(({ dados }) => { tabelasPermitidas.value = dados; }).catch(() => {});
const colunasAceitas = computed(() => {
  const info = destino.value && tabelasPermitidas.value.find((t) => t.tabela === destino.value.tabelaApi);
  return info ? `Colunas aceitas: ${info.colunas.join(', ')} · obrigatórias: ${info.obrigatorias.join(', ')}` : '';
});

const grade = computed(() => (previa.value ? `repeat(${previa.value.cabecalho.length}, minmax(90px, 1fr))` : ''));

function formulario(soPrevia) {
  const dados = new FormData();
  dados.append('arquivo', arquivo.value);
  dados.append('tabela', destino.value.tabela);
  if (soPrevia) dados.append('previa', 'true');
  return dados;
}

async function mostrarPrevia() {
  if (!destino.value) return definirStatus('Selecione a tabela de destino', 'erro');
  definirStatus('Validando o arquivo...');
  try {
    const { dados } = await api('/importar-csv', { metodo: 'POST', formulario: formulario(true) });
    previa.value = dados;
    if (dados.valido) {
      definirStatus(`Arquivo válido: ${dados.total_linhas} linha(s)`, 'ok');
    } else {
      const primeiros = dados.erros.slice(0, 3).map(({ linha, campos }) =>
        `linha ${linha}: ${Object.entries(campos).map(([c, msg]) => `${c}: ${msg}`).join(', ')}`);
      definirStatus(`${dados.total_erros} linha(s) com erro: ${primeiros.join('; ')}`, 'erro');
    }
  } catch (erro) {
    previa.value = null;
    definirStatus(descreverErro(erro), 'erro');
  }
}

function selecionar(escolhido) {
  if (!escolhido) return;
  arquivo.value = escolhido;
  mostrarPrevia();
}

watch(escolhaDestino, () => { if (arquivo.value) mostrarPrevia(); });

function aoSoltar(e) {
  arrastando.value = false;
  selecionar(e.dataTransfer.files[0]);
}

async function importar() {
  if (!destino.value) return definirStatus('Selecione a tabela de destino', 'erro');
  if (!arquivo.value) return definirStatus('Selecione um arquivo .csv', 'erro');
  importando.value = true;
  definirStatus('Importando...');
  try {
    const { dados } = await api('/importar-csv', { metodo: 'POST', formulario: formulario(false) });
    definirStatus(`${dados.linhas_importadas} linha(s) importada(s) com sucesso`, 'ok');
    emit('importado', dados);
    temporizador = setTimeout(() => emit('fechar'), 1500);
  } catch (erro) {
    const campos = Object.entries(erro.campos || {}).slice(0, 3)
      .map(([chave, msg]) => `${chave.replace(/^linha_(\d+)\./, 'linha $1: ')}: ${msg}`);
    definirStatus(`${erro.mensagem}${campos.length ? ` — ${campos.join('; ')}` : ''}`, 'erro');
    importando.value = false;
  }
}

onBeforeUnmount(() => clearTimeout(temporizador));
</script>

<template>
  <ModalBase :titulo="titulo" :foco-inicial="destinos.length ? 'select' : '.dropzone'" @fechar="emit('fechar')">
    <div v-if="destinos.length" class="form-group">
      <label for="modalCsvDestino">Tabela de destino</label>
      <select id="modalCsvDestino" v-model="escolhaDestino">
        <option value="" disabled>Selecione a tabela</option>
        <option v-for="d in destinos" :key="d.tabela" :value="d.tabela">{{ d.rotulo }}</option>
      </select>
    </div>

    <div
      class="dropzone"
      :class="{ 'dropzone--ativa': arrastando }"
      tabindex="0"
      role="button"
      aria-label="Selecionar arquivo CSV para importação"
      @click="entrada.click()"
      @keydown.enter.prevent="entrada.click()"
      @keydown.space.prevent="entrada.click()"
      @dragover.prevent="arrastando = true"
      @dragleave="arrastando = false"
      @drop.prevent="aoSoltar"
    >
      <input ref="entrada" type="file" accept=".csv" hidden @change="selecionar($event.target.files[0])">
      <p class="dropzone-main">
        <template v-if="arquivo">Arquivo selecionado:<br><strong>{{ arquivo.name }}</strong></template>
        <template v-else>Arraste o arquivo .csv aqui ou clique para selecionar</template>
      </p>
      <p class="dropzone-info">Tamanho máximo: 10 MB · separador ; , ou tab · até 5000 linhas</p>
    </div>

    <div class="form-group">
      <label>Pré-visualização (5 primeiras linhas)</label>
      <div class="preview-box">
        <template v-if="previa">
          <div class="preview-header-row" :style="{ gridTemplateColumns: grade }">
            <span v-for="c in previa.cabecalho" :key="c">{{ c }}</span>
          </div>
          <div v-for="(linha, i) in previa.linhas_previa" :key="i" class="preview-data-row" :style="{ gridTemplateColumns: grade }">
            <span v-for="c in previa.cabecalho" :key="c">{{ linha.valores[c] ?? '' }}</span>
          </div>
        </template>
        <div v-else class="preview-vazia">{{ arquivo ? 'Não foi possível ler o arquivo.' : 'Selecione o arquivo para ver a prévia.' }}</div>
      </div>
      <p class="colunas-aceitas">{{ colunasAceitas }}</p>
    </div>

    <template #rodape>
      <div class="modal-footer">
        <div class="validation-status" :class="`validation-status--${status.tipo}`" role="status">{{ status.texto }}</div>
        <div class="modal-buttons">
          <button type="button" class="btn-cancel" @click="emit('fechar')">Cancelar</button>
          <button type="button" class="btn-import" :disabled="importando" @click="importar">Importar</button>
        </div>
      </div>
    </template>
  </ModalBase>
</template>
