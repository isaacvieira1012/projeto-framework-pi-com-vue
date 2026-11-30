import { createApp } from 'vue';
import App from './App.vue';
import { router } from './router';
import { aoPerderSessao } from './api/cliente';
import { limparSessao } from './stores/sessao';
import './styles/comum.css';

aoPerderSessao(() => {
  limparSessao();
  const atual = router.currentRoute.value;
  if (atual.meta.requerSessao) router.replace({ path: '/login', query: { voltar: atual.path } });
});

const app = createApp(App);
app.use(router);
router.isReady().then(() => app.mount('#app'));
