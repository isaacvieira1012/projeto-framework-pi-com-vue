<script setup>
import { reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { entrar } from '../../stores/sessao';
import { descreverErro } from '../../api/cliente';
import MensagemFormulario from '../../components/MensagemFormulario.vue';

const route = useRoute();
const router = useRouter();

const form = reactive({ email: '', senha: '' });
const enviando = ref(false);
const mensagem = ref(null);

const destino = () => {
  const voltar = String(route.query.voltar || '');
  return voltar.startsWith('/') && !voltar.startsWith('//') ? voltar : '/inicio';
};

async function enviar() {
  mensagem.value = null;
  enviando.value = true;
  try {
    await entrar(form.email, form.senha);
    router.push(destino());
  } catch (erro) {
    mensagem.value = { texto: descreverErro(erro, { email: 'E-mail', senha: 'Senha' }), tipo: 'erro' };
    enviando.value = false;
  }
}
</script>

<template>
  <main class="pagina">
    <section class="painel-imagem painel-imagem--login" aria-label="Imagem ilustrativa" />

    <section class="painel-formulario">
      <form class="formulario" @submit.prevent="enviar">
        <h1 class="formulario__titulo">Faça seu login</h1>
        <p class="formulario__subtitulo">Acesse sua conta por aqui!</p>

        <div class="campo">
          <label for="email-login">E-mail</label>
          <input id="email-login" v-model.trim="form.email" type="email" name="email" autocomplete="email" required>
        </div>

        <div class="campo">
          <label for="senha-login">Senha</label>
          <input id="senha-login" v-model="form.senha" type="password" name="senha" autocomplete="current-password" required>
        </div>

        <RouterLink class="link-auxiliar" to="/recuperar-senha">Esqueceu a senha?</RouterLink>

        <MensagemFormulario :mensagem="mensagem" />

        <button class="botao" type="submit" :disabled="enviando">{{ enviando ? 'Entrando...' : 'Entrar' }}</button>

        <div class="alternativa">ou</div>

        <RouterLink class="botao botao--secundario" to="/cadastro">Criar Conta</RouterLink>
      </form>
    </section>
  </main>
</template>
