import { createRouter, createWebHistory } from 'vue-router';
import { carregarSessao } from '../stores/sessao';
import { aplicarEstilo } from '../styles/estilos';

function rota(caminho, nomeArquivo, componente, meta) {
  return {
    path: caminho,
    name: nomeArquivo,
    component: componente,
    alias: [`/${nomeArquivo}.html`, `/pages/${nomeArquivo}.html`],
    meta,
  };
}

const publica = (titulo, extra = {}) => ({ layout: 'publico', titulo, ...extra });
const painel = (titulo, extra = {}) => ({ layout: 'painel', requerSessao: true, titulo, ...extra });

const routes = [
  rota('/', 'index', () => import('../views/publico/LandingPage.vue'), publica('Gestão e Indicadores | Módulo 17', { classeBody: 'pagina-inicial' })),
  rota('/login', 'login', () => import('../views/publico/LoginPage.vue'), publica('Entrar | Gestão e Indicadores')),
  rota('/cadastro', 'cadastro', () => import('../views/publico/CadastroPage.vue'), publica('Criar conta | Gestão e Indicadores')),
  rota('/recuperar-senha', 'recuperar-senha', () => import('../views/publico/RecuperarSenhaPage.vue'), publica('Recuperar senha | Gestão e Indicadores')),

  rota('/inicio', 'inicio', () => import('../views/painel/InicioPage.vue'), painel('Dashboard', { menu: 'Início' })),
  rota('/usuarios', 'usuarios', () => import('../views/painel/UsuariosPage.vue'), painel('Usuários', { trilha: ['Usuários', 'Lista de usuários'], fundoCinza: true })),
  rota('/visitas', 'visitas', () => import('../views/painel/VisitasPage.vue'), painel('Dashboard Visitas', { menu: 'Visitas' })),
  rota('/institucional', 'institucional', () => import('../views/painel/InstitucionalPage.vue'), painel('Dashboard Institucional', { menu: 'Institucional' })),
  rota('/frequencia', 'frequencia', () => import('../views/painel/FrequenciaPage.vue'), painel('Dashboard Frequência', { menu: 'Frequência' })),
  rota('/atendimentos', 'atendimentos', () => import('../views/painel/AtendimentosPage.vue'), painel('Dashboard Atendimentos', { menu: 'Atendimentos' })),
  rota('/beneficiarios', 'beneficiarios', () => import('../views/painel/BeneficiariosPage.vue'), painel('Dashboard Beneficiários', { menu: 'Beneficiários' })),
  rota('/refeicoes', 'refeicoes', () => import('../views/painel/RefeicoesPage.vue'), painel('Dashboard Refeições', { menu: 'Refeições' })),
  rota('/patrimonio', 'patrimonio', () => import('../views/painel/PatrimonioPage.vue'), painel('Dashboard Patrimônio', { menu: 'Patrimônio' })),
  rota('/espacos', 'espacos', () => import('../views/painel/EspacosPage.vue'), painel('Dashboard Espaços', { menu: 'Espaços' })),
  rota('/voluntarios', 'voluntarios', () => import('../views/painel/VoluntariosPage.vue'), painel('Dashboard Voluntários', { menu: 'Voluntários' })),
  rota('/unidades', 'unidades', () => import('../views/painel/UnidadesPage.vue'), painel('Dashboard Unidades', { menu: 'Unidades' })),
  rota('/historico', 'historico', () => import('../views/painel/HistoricoPage.vue'), painel('Histórico', { menu: 'Histórico' })),
  rota('/relatorios', 'relatorios', () => import('../views/painel/RelatoriosPage.vue'), painel('Relatórios', { trilha: ['Relatórios', 'Exportar CSV'], fundoCinza: true })),

  { path: '/:caminho(.*)*', redirect: '/' },
];

export const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior(to, from, salvo) {
    if (salvo) return salvo;
    if (to.hash) return { el: to.hash, behavior: 'smooth' };
    return { top: 0 };
  },
});

router.beforeEach(async (to) => {
  if (!to.meta.requerSessao) return true;
  const usuario = await carregarSessao();
  if (!usuario) return { path: '/login', query: { voltar: to.path } };
  return true;
});

router.beforeResolve((to) => {
  aplicarEstilo(to.meta.layout, to.meta.classeBody || '');
});

router.afterEach((to) => {
  if (to.meta.titulo) document.title = `${to.meta.titulo}${to.meta.layout === 'painel' ? ' - Sistemas de Gestão e Indicadores' : ''}`;
});
