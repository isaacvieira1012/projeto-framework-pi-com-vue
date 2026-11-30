import { reactive, readonly } from 'vue';
import { api } from '../api/cliente';

const estado = reactive({
  usuario: null,
  verificada: false,
});

let pedidoEmAndamento = null;

export const sessao = readonly(estado);

export async function carregarSessao({ forcar = false } = {}) {
  if (estado.verificada && !forcar) return estado.usuario;
  if (!pedidoEmAndamento) {
    pedidoEmAndamento = api('/auth/sessao')
      .then(({ dados }) => { estado.usuario = dados; })
      .catch(() => { estado.usuario = null; })
      .finally(() => {
        estado.verificada = true;
        pedidoEmAndamento = null;
      });
  }
  await pedidoEmAndamento;
  return estado.usuario;
}

export async function entrar(email, senha) {
  const { dados } = await api('/auth/login', { metodo: 'POST', corpo: { email, senha } });
  estado.usuario = dados;
  estado.verificada = true;
  return dados;
}

export async function sair() {
  try {
    await api('/auth/logout', { metodo: 'POST' });
  } catch {}
  limparSessao();
}

export function limparSessao() {
  estado.usuario = null;
  estado.verificada = true;
}

export const temPerfil = (...perfis) => Boolean(estado.usuario && perfis.includes(estado.usuario.perfil));
