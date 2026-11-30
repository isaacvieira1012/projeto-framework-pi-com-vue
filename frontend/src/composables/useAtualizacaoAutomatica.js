import { onBeforeUnmount, onMounted, reactive, readonly } from 'vue';

const segundos = Number(import.meta.env.VITE_ATUALIZACAO_SEGUNDOS ?? 30);
export const INTERVALO_MS = Number.isFinite(segundos) && segundos > 0 ? segundos * 1000 : 0;

const estado = reactive({ ultimaAtualizacao: null });
export const atualizacao = readonly(estado);
export const marcarAtualizado = () => { estado.ultimaAtualizacao = new Date(); };

export function useAtualizacaoAutomatica(atualizar) {
  if (!INTERVALO_MS) return;
  let ultima = Date.now();
  let temporizador = null;

  const rodar = () => {
    ultima = Date.now();
    atualizar();
  };
  const tique = () => {
    if (document.visibilityState === 'hidden') return;
    rodar();
  };
  const aoMudarVisibilidade = () => {
    if (document.visibilityState === 'visible' && Date.now() - ultima >= INTERVALO_MS) rodar();
  };

  onMounted(() => {
    temporizador = setInterval(tique, INTERVALO_MS);
    document.addEventListener('visibilitychange', aoMudarVisibilidade);
  });
  onBeforeUnmount(() => {
    clearInterval(temporizador);
    document.removeEventListener('visibilitychange', aoMudarVisibilidade);
  });
}
