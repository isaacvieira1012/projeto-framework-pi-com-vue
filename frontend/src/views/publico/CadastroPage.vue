<script setup>
import { onBeforeUnmount, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { api, descreverErro } from '../../api/cliente';
import MensagemFormulario from '../../components/MensagemFormulario.vue';

const router = useRouter();
const form = reactive({ nome: '', email: '', senha: '' });
const enviando = ref(false);
const mensagem = ref(null);
let temporizador = null;

async function enviar() {
  mensagem.value = null;
  enviando.value = true;
  try {
    await api('/auth/cadastro', { metodo: 'POST', corpo: { ...form } });
    Object.assign(form, { nome: '', email: '', senha: '' });
    mensagem.value = {
      texto: 'Conta criada! Ela fica aguardando a aprovação de um administrador. Redirecionando para o login...',
      tipo: 'sucesso',
    };
    temporizador = setTimeout(() => router.push('/login'), 3000);
  } catch (erro) {
    mensagem.value = { texto: descreverErro(erro, { nome: 'Nome', email: 'E-mail', senha: 'Senha' }), tipo: 'erro' };
    enviando.value = false;
  }
}

onBeforeUnmount(() => clearTimeout(temporizador));
</script>

<template>
  <main class="pagina">
    <section class="painel-formulario">
      <form class="formulario" @submit.prevent="enviar">
        <h1 class="formulario__titulo">Faça seu cadastro</h1>
        <p class="formulario__subtitulo">Crie sua conta aqui!</p>

        <div class="campo">
          <label for="nome-cadastro">Nome</label>
          <input id="nome-cadastro" v-model.trim="form.nome" type="text" name="nome" autocomplete="name" maxlength="120" required>
        </div>

        <div class="campo">
          <label for="email-cadastro">E-mail</label>
          <input id="email-cadastro" v-model.trim="form.email" type="email" name="email" autocomplete="email" required>
        </div>

        <div class="campo">
          <label for="senha-cadastro">Senha</label>
          <input id="senha-cadastro" v-model="form.senha" type="password" name="senha" autocomplete="new-password" minlength="8" required>
          <small class="dica">Mínimo de 8 caracteres, com letras e números.</small>
        </div>

        <MensagemFormulario :mensagem="mensagem" />

        <button class="botao" type="submit" :disabled="enviando">Cadastrar</button>

        <div class="alternativa">ou</div>

        <RouterLink class="botao botao--secundario" to="/login">Fazer login</RouterLink>
      </form>
    </section>

    <section class="painel-imagem painel-imagem--cadastro" aria-label="Imagem ilustrativa" />
  </main>
</template>
