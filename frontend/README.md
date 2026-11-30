# Front-end — Gestão e Indicadores (Vue 3)

SPA em **Vue 3 + Vue Router**, compilada com **Vite**. Em produção, a API (`backend/`) serve o build desta
pasta (`dist/`) na mesma origem, então o cookie de sessão funciona sem CORS.

```bash
npm install
npm run dev      # http://localhost:5173 com recarga ao salvar (a API precisa estar rodando na porta 3000)
npm run build    # gera dist/, que a API serve em http://localhost:3000
```

Da pasta `backend/` também dá: `npm run build:front` e `npm run dev:front`.

## Atualização automática

As telas buscam os dados de novo sozinhas a cada **30 segundos**, sem piscar e sem "Carregando...", e a barra do topo
mostra "Atualizado às HH:MM:SS". A atualização pausa quando a aba está em segundo plano e roda na hora ao voltar.
Se uma atualização automática falhar, os dados que já estão na tela ficam. Telas sem permissão (403) não ficam
repetindo a consulta.

Para mudar o intervalo, crie `frontend/.env` com `VITE_ATUALIZACAO_SEGUNDOS=60` (ou `0` para desligar) e gere o build
de novo. Qualquer `useConsulta(...)` já se atualiza sozinha; para não atualizar, use `useConsulta(fn, { automatico: false })`.
A lógica fica em `src/composables/useAtualizacaoAutomatica.js`.

Por que tem build: a API manda uma CSP estrita (`script-src 'self'`, sem `unsafe-eval`). O Vue "sem build" compila
os templates no navegador e precisaria de `unsafe-eval`; com o Vite, os `.vue` já chegam compilados.

## Como uma tela funciona

```vue
<script setup>
import { computed } from 'vue';
import { useConsulta, lerDashboard } from '../../composables/useConsulta';
import { usePeriodo } from '../../composables/usePeriodo';

const { dias, consulta } = usePeriodo();                       // "Últimos 30 dias" → data_inicio/data_fim
const { resposta, carregando, erro, recarregar } =
  useConsulta(() => `/dashboard/visitas?${consulta.value}`);   // refaz sozinho quando o período muda
const d = computed(() => lerDashboard(resposta.value));       // d.kpi('chave'), d.serie('chave'), d.tabela
</script>
```

- `src/api/cliente.js`: `api(caminho, { metodo, corpo, formulario, sinal })` — sempre use esta função. Um `401`
  leva ao login (`/login?voltar=<tela>`).
- `src/stores/sessao.js`: `sessao.usuario` é reativo (nome, perfil). Use para mostrar/esconder ações por perfil.
- Novas telas: crie o arquivo em `src/views/painel/`, registre a rota em `src/router/index.js` e o item do menu em
  `src/layouts/LayoutPainel.vue`.
- Estilos: `src/styles/painel.css` (telas logadas) e `src/styles/publico.css` (landing, login, cadastro).
  As duas usam os mesmos nomes de classe, por isso só a do layout atual fica ativa (`src/styles/estilos.js`).
