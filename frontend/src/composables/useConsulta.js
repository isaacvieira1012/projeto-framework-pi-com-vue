import { onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { api } from '../api/cliente';
import { marcarAtualizado, useAtualizacaoAutomatica } from './useAtualizacaoAutomatica';

export function useConsulta(caminho, { imediato = true, automatico = true } = {}) {
  const resposta = shallowRef(null);
  const carregando = ref(false);
  const erro = ref(null);
  let controlador = null;

  async function recarregar({ silencioso = false } = {}) {
    const url = caminho();
    if (!url) return;
    if (silencioso && controlador) return;
    if (controlador) controlador.abort();
    const atual = new AbortController();
    controlador = atual;
    if (!silencioso) {
      carregando.value = true;
      erro.value = null;
    }
    try {
      resposta.value = await api(url, { sinal: atual.signal });
      erro.value = null;
      marcarAtualizado();
    } catch (e) {
      if (e && e.cancelada) return;
      if (!silencioso || !resposta.value) erro.value = e;
    } finally {
      if (controlador === atual) {
        carregando.value = false;
        controlador = null;
      }
    }
  }

  watch(caminho, () => recarregar(), { immediate: imediato });
  if (automatico) {
    useAtualizacaoAutomatica(() => {
      if (erro.value && erro.value.codigo === 'SEM_PERMISSAO') return;
      recarregar({ silencioso: true });
    });
  }
  onBeforeUnmount(() => controlador && controlador.abort());

  return { resposta, carregando, erro, recarregar };
}

export function lerDashboard(resposta) {
  const r = resposta || {};
  return {
    kpi: (chave) => ((r.kpis || []).find((k) => k.chave === chave) || {}).valor ?? null,
    rotuloKpi: (chave, padrao) => ((r.kpis || []).find((k) => k.chave === chave) || {}).rotulo || padrao,
    serie: (chave) => ((r.graficos || []).find((g) => g.chave === chave) || {}).series || [],
    tabela: r.tabela || { colunas: [], linhas: [] },
  };
}
