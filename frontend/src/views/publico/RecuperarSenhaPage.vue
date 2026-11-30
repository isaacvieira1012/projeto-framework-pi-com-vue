<script setup>
import { onBeforeUnmount, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api, descreverErro } from '../../api/cliente';
import MensagemFormulario from '../../components/MensagemFormulario.vue';

const route = useRoute();
const router = useRouter();

const token = String(route.query.token || '').trim();
if (token) router.replace({ path: '/recuperar-senha', query: {} });

const email = ref('');
const novaSenha = reactive({ senha: '', confirmacao: '' });
const enviando = ref(false);
const mensagem = ref(null);
let temporizador = null;

async function pedirLink() {
  mensagem.value = null;
  enviando.value = true;
  try {
    await api('/auth/recuperar-senha', { metodo: 'POST', corpo: { email: email.value } });
    mensagem.value = { texto: 'Se o e-mail estiver cadastrado, enviamos um link para redefinir a senha.', tipo: 'sucesso' };
  } catch (erro) {
    mensagem.value = { texto: descreverErro(erro, { email: 'E-mail' }), tipo: 'erro' };
  } finally {
    enviando.value = false;
  }
}

async function redefinir() {
  mensagem.value = null;
  if (novaSenha.senha !== novaSenha.confirmacao) {
    mensagem.value = { texto: 'As senhas digitadas não conferem.', tipo: 'erro' };
    return;
  }
  enviando.value = true;
  try {
    await api('/auth/redefinir-senha', { metodo: 'POST', corpo: { token, nova_senha: novaSenha.senha } });
    mensagem.value = { texto: 'Senha redefinida com sucesso! Redirecionando para o login...', tipo: 'sucesso' };
    Object.assign(novaSenha, { senha: '', confirmacao: '' });
    temporizador = setTimeout(() => router.push('/login'), 1500);
  } catch (erro) {
    mensagem.value = { texto: descreverErro(erro, { token: 'Link de recuperação', nova_senha: 'Nova senha' }), tipo: 'erro' };
    enviando.value = false;
  }
}

onBeforeUnmount(() => clearTimeout(temporizador));
</script>

<template>
  <main class="pagina pagina-recuperacao">
    <form v-if="token" class="cartao-recuperacao" @submit.prevent="redefinir">
      <h1 class="formulario__titulo">Redefinir senha</h1>
      <p class="formulario__subtitulo">Escolha uma nova senha com pelo menos 8 caracteres, letras e números.</p>

      <div class="campo">
        <label for="nova-senha">Nova senha</label>
        <input id="nova-senha" v-model="novaSenha.senha" type="password" autocomplete="new-password" minlength="8" maxlength="200" required>
      </div>

      <div class="campo">
        <label for="confirmar-nova-senha">Confirmar nova senha</label>
        <input id="confirmar-nova-senha" v-model="novaSenha.confirmacao" type="password" autocomplete="new-password" minlength="8" maxlength="200" required>
      </div>

      <MensagemFormulario :mensagem="mensagem" />

      <button class="botao" type="submit" :disabled="enviando">Salvar nova senha</button>
      <RouterLink class="voltar-login" to="/login">Voltar para o login</RouterLink>
    </form>

    <form v-else class="cartao-recuperacao" @submit.prevent="pedirLink">
      <h1 class="formulario__titulo">Esqueceu sua senha?</h1>
      <p class="formulario__subtitulo">Sem problema! Informe seu e-mail e enviaremos um link de recuperação.</p>

      <div class="campo">
        <label for="email-recuperacao">E-mail</label>
        <input id="email-recuperacao" v-model.trim="email" type="email" name="email" autocomplete="email" required>
      </div>

      <MensagemFormulario :mensagem="mensagem" />

      <button class="botao" type="submit" :disabled="enviando">Enviar</button>
      <RouterLink class="voltar-login" to="/login">Voltar para o login</RouterLink>
    </form>
  </main>
</template>
