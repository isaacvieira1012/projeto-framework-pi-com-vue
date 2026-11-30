# Gestão e Indicadores

Sistema de gestão e indicadores para uma ONG. Ele registra visitas, refeições, projetos, atendimentos,
frequência, voluntariado, patrimônio e uso de espaços, e mostra esses dados em dashboards
filtráveis por período e unidade.

Projeto Integrador do curso de Análise e Desenvolvimento de Sistemas / Sistemas de Informação
do **UniFAP — Centro Universitário Paraíso** (Juazeiro do Norte - CE, 2026).

- Requisitos (RF01–RF57, RNF01–RNF20): [Docs/REQUISITOS DO SISTEMA 2.pdf](Docs/REQUISITOS%20DO%20SISTEMA%202.pdf)
- Plano de back-end e divisão de tarefas: [Docs/Plano_Backend_Gestao_e_Indicadores.pdf](Docs/Plano_Backend_Gestao_e_Indicadores.pdf)
- Modelo do banco: [Docs/banco_drawdb_v3.sql](Docs/banco_drawdb_v3.sql)
- Como contribuir: [CONTRIBUTING.md](CONTRIBUTING.md)
- **Back-end (infraestrutura, todas as rotas e tutorial para subir):** [backend/BACKEND.md](backend/BACKEND.md)
- **Swagger:** [backend/docs/openapi.yaml](backend/docs/openapi.yaml), interativo em `http://localhost:3000/api/docs`

## Estrutura

```
backend/              API (Node.js + Express + PostgreSQL)
  src/
    config/           leitura do .env e conexão com o banco
    routes/           rotas /api/<modulo>, sem regra de negócio
    controllers/      recebem a requisição e devolvem a resposta
    services/         regras de negócio e validações
    repositories/     SQL parametrizado (o único lugar com SQL)
    middlewares/      autenticação, permissão por perfil, tratamento de erros
    utils/            funções auxiliares (ex.: máscara de CPF)
    app.js            monta o app Express (usado pelos testes)
    server.js         sobe o servidor
  migrations/         mudanças no banco, numeradas (001 = banco v3)
  tests/
    unit/             testes de services e funções
    integration/      testes das rotas com Supertest + banco de teste
  docs/openapi.yaml   Swagger da API (servido em /api/docs)
frontend/             interface em Vue 3 + Vue Router (Vite); o build (frontend/dist) é servido pela API
  src/
    api/              cliente da API (fetch único, sessão vencida → login)
    stores/           estado reativo da sessão (usuário logado)
    router/           rotas, guarda de sessão e endereços antigos (/login.html...)
    layouts/          menu lateral + barra do topo das telas logadas
    composables/      useConsulta (busca reativa com cancelamento), usePeriodo
    components/       gráficos SVG, cards, tabela, pop-ups (CSV, confirmação), paginação
    views/            uma tela por arquivo (publico/ e painel/)
    styles/           CSS das telas públicas e do painel
  public/images/      ícones e imagens
Docs/                 requisitos, plano, modelo do banco e protótipos das telas (Docs/prototipo)
SPEC*.md, tasks/      especificação de cada módulo e o plano de tarefas
```

Cada requisição passa pelas camadas nesta ordem: **rota → controller → service → repository**.
Não escreva SQL dentro da rota nem do controller.

## Stack

| Parte | Escolha |
|---|---|
| Linguagem | JavaScript (Node.js 20 ou mais recente) |
| Servidor | Express |
| Banco | PostgreSQL, acessado com `pg` (node-postgres) e SQL parametrizado |
| Testes | Jest + Supertest, num banco de teste separado |
| Front-end | Vue 3.5 + Vue Router 4 (componentes `.vue`), compilado com Vite e servido pelo Express (mesma origem) |

## Estado atual

Pronto e integrado (API + telas + dashboards + testes): login, sessão e perfis; usuários (cadastro com
aprovação, recuperação de senha); unidades; projetos e atividades; beneficiários (com histórico);
atendimentos; frequência (chamada); visitas; refeições; patrimônio (com movimentações); espaços (com
reservas sem conflito de horário); voluntários (com participações); histórico de alterações (auditoria);
dashboards de todas as telas; Histórico (comparativo de meses); importação de CSV (`/api/importar-csv`, com o arquivo
original guardado); relatórios CSV (`/api/relatorios`: exportar, guardar e baixar de novo); Swagger. Todas as telas estão ligadas à API, inclusive a tela Relatórios.

Especificado e planejado para a próxima etapa: dashboard comparativo de unidades e as
migrations 013–015 (restrições). Veja
[tasks/plan.md](tasks/plan.md).

## Como rodar

Pré-requisitos: [Node.js 20+](https://nodejs.org) e [PostgreSQL 15+](https://www.postgresql.org/download/).
No Windows, use `npm.cmd` no lugar de `npm` se o PowerShell bloquear scripts.

```bash
# 1. Instale as dependências
cd backend
npm install

# 2. Crie o seu .env a partir do exemplo e preencha com os dados do SEU Postgres
#    (DATABASE_URL, DATABASE_URL_TEST e SESSION_SECRET)
cp .env.example .env

# 3. Crie os bancos de desenvolvimento e de teste
createdb gestao_indicadores
createdb gestao_indicadores_test

# 4. Popule o banco: aplica as migrations, cria o admin padrão e carrega os dados de exemplo.
#    Opções: -- --limpar (recarrega os dados), -- --recriar (apaga tudo e recria), -- --so-admin
npm run popular

# 5. Compile o front em Vue (instala as dependências de frontend/ e gera frontend/dist)
npm run build:front

# 6. Suba o sistema (reinicia ao salvar) e abra http://localhost:3000
npm run dev
```

**Mexendo no front?** Deixe a API rodando (`npm run dev`) e, em outro terminal, rode `npm run dev:front`
(na pasta `backend/`, ou `npm run dev` dentro de `frontend/`). Abra **http://localhost:5173**: a tela recarrega a
cada arquivo `.vue` salvo e as chamadas `/api` são repassadas para a API. A porta 3000 só mostra as mudanças depois
de um novo `npm run build:front`.

Detalhes do script de população: [backend/BACKEND.md](backend/BACKEND.md#61-script-de-população-npm-run-popular).

O front é servido pela própria API (mesma origem), então o cookie de sessão funciona sem configurar CORS.
O login é por e-mail e senha; a sessão expira após `SESSION_TIMEOUT_MINUTES` (padrão 30) **sem uso**.

**Contas criadas pelo `npm run popular`** (só desenvolvimento; o script não roda em produção):

| E-mail | Senha | Perfil | O que mostra |
|---|---|---|---|
| **`admin@gestao.local`** | **`Admin@2026`** | Admin (padrão) | tudo, inclusive CPF completo, usuários e histórico |
| `supervisor@demo.local` | `Demo2026x` | Supervisor | cadastros, correções e histórico; CPF mascarado |
| `operador@demo.local` | `Demo2026x` | Operador | registros do dia a dia; só altera o que é seu |
| `visualizador@demo.local` | `Demo2026x` | Visualizador | só os dashboards, sem dados pessoais |
| `pendente@demo.local` | `Demo2026x` | — | cadastro aguardando aprovação do admin (tela Usuários) |

Em produção, crie o admin com `npm run criar-admin` (lê `ADMIN_NOME`, `ADMIN_EMAIL` e `ADMIN_SENHA` do `.env`).

Recuperação de senha em desenvolvimento: o link é impresso no terminal da API (não há envio de e-mail).

Outros comandos:

```bash
npm test                # roda todos os testes
npm run test:coverage   # testes com relatório de cobertura
npm start               # sobe a API sem reinício automático
```

### Testes

- O `npm test` **apaga e recria** o banco de teste (`DATABASE_URL_TEST`) a cada execução, aplicando todas as
  migrations em ordem. Não é preciso rodar o `psql` nele. Por segurança, os testes só rodam se o nome do banco
  terminar em `_test` e for diferente do `DATABASE_URL`.
- Nos testes de integração, use `beforeEach(limparBanco)` e `afterAll(encerrar)`. Para escolher o perfil do
  usuário, use o mock de autenticação:

  ```js
  jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));
  const { comoPerfil } = require('../helpers/autenticacao');
  await comoPerfil(request(app).get('/api/projetos'), 'operador'); // sem comoPerfil → 401
  ```

### Observações

Não rode o `script.sql.sql` da raiz: ele diverge das migrations (perfis, tabela de sessão, valores de status)
e quebra o login. O banco é montado só pelas migrations de `backend/migrations`.

Se você criou antes o "Admin provisorio" (`admin@local`) da época do stub, ele não consegue entrar (não tem
senha válida) e pode ser ignorado ou inativado.

## Publicar no Render

O GitHub Pages só hospeda arquivos estáticos. Este sistema precisa da API em Node e do PostgreSQL, então ele é
publicado no [Render](https://render.com), que tem plano grátis para os dois. O arquivo [render.yaml](render.yaml)
já descreve tudo: o banco, o build do front em Vue e a API.

1. Crie uma conta em https://render.com (dá para entrar com a conta do GitHub).
2. No painel do Render, clique em **New** > **Blueprint** e escolha este repositório e o branch do projeto.
3. Confirme em **Apply**. O Render cria o banco `gestao-indicadores-db` e o serviço `gestao-indicadores`.
4. Espere o deploy terminar (alguns minutos). O link aparece no topo da página do serviço, no formato
   `https://gestao-indicadores-xxxx.onrender.com`.

Na primeira subida, as migrations são aplicadas e as contas de demonstração são criadas (veja a tabela em
"Como rodar"; o admin é `admin@gestao.local` / `Admin@2026`). Essas senhas são públicas: servem só para a
demonstração do projeto.

Limites do plano grátis: o serviço "dorme" depois de 15 minutos sem acesso, e o primeiro acesso depois disso
demora cerca de um minuto. O banco grátis do Render expira 30 dias depois de criado.

## Divisão de módulos

| Membro | Módulos (CRUD e regras) | Dashboards |
|---|---|---|
| **Saulo** | Base do projeto (conexão, padrões), Unidades, Voluntários, Espaços (cadastro e reservas), Importação de CSV | Início, Institucional, Unidades, Voluntários, Espaços |
| **Isaac** | Login, sessão e permissões, Usuários (lista, cadastro, recuperação de senha), Visitas, Refeições | Visitas, Refeições |
| **George** | Beneficiários, Projetos e atividades, Atendimentos, Frequência, Patrimônio (com movimentações) | Beneficiários, Atendimentos, Frequência, Patrimônio |

Esta foi a divisão planejada no início do projeto.

### Etapas

| Etapa | O que entra |
|---|---|
| 0 — Preparação | repositório, banco local, perfis iniciais, `.env` e README |
| 1 — Fundação | conexão, erros, login/sessão/permissões, Unidades, Beneficiários, Projetos e Atividades |
| 2 — Cadastros principais | Voluntários, Usuários, Atendimentos, Frequência |
| 3 — Demais módulos | Espaços, Importação de CSV, Visitas, Refeições, Patrimônio |
| 4 — Dashboards | um por módulo; Início e Institucional por último |
| 5 — Integração e testes | ligar as telas, testar perfis, sessão, filtros e o caso sem dados |

## Padrões da API

- Rotas: `/api/<modulo>` com `GET` (lista), `GET /:id`, `POST`, `PUT /:id` e `PATCH /:id/status`.
- Dashboards: `GET /api/dashboard/<modulo>?data_inicio=AAAA-MM-DD&data_fim=AAAA-MM-DD&unidade_id=N`, que
  devolvem `{ periodo, atualizado_em, sem_dados, kpis, graficos, tabela }`. Sem período, vale o mês corrente.
  Contagens e somas são feitas no banco (`COUNT`, `SUM`, `GROUP BY`).
- Sem dados: devolver listas vazias, **nunca valores inventados**.
- Perfis: Admin, Supervisor, Operador e Visualizador. CPF aparece mascarado para quem não é Admin.
- Registros com vínculos são inativados (mudança de status), não apagados.
- Operações que gravam em mais de uma tabela rodam em uma única transação.
- Os valores de status permitidos estão no [CONTRIBUTING.md](CONTRIBUTING.md#status-padronizados).

## Rotas da API

Todas as rotas abaixo exigem sessão (sem ela → `401`). Perfis: **A** admin, **S** supervisor, **O** operador,
**V** visualizador. Um perfil fora da lista recebe `403`.

**Formato das respostas** (iguais em todos os módulos):

```jsonc
// item (200/201)
{ "dados": { ... } }
// lista (200) — ?pagina=1&por_pagina=20 (máximo 100)
{ "dados": [ ... ], "paginacao": { "pagina": 1, "por_pagina": 20, "total": 57 } }
// erro (4xx/5xx) — todos os campos inválidos voltam juntos
{ "erro": { "codigo": "VALIDACAO", "mensagem": "Dados inválidos", "campos": { "data_fim": "não pode ser antes de data_inicio" } } }
```

Códigos de erro: `VALIDACAO` (400), `NAO_AUTENTICADO` (401), `SEM_PERMISSAO` (403), `NAO_ENCONTRADO` (404),
`CONFLITO` (409), `CORPO_MUITO_GRANDE` (413), `MUITAS_TENTATIVAS` (429), `ERRO_INTERNO` (500).

### Autenticação

| Método | Caminho | Acesso | O que faz |
|---|---|---|---|
| POST | `/api/auth/login` | público | `{ "email", "senha" }` → dados do usuário + cookie de sessão `gi.sid` |
| POST | `/api/auth/logout` | sessão | Encerra a sessão → `204` |
| GET | `/api/auth/sessao` | sessão | Usuário logado. O front chama ao abrir cada tela; `401` = voltar para o login |

```jsonc
// POST /api/auth/login
{ "email": "ana@exemplo.org", "senha": "Segredo123" }
// 200 (o fetch do front precisa de credentials: 'same-origin', que é o padrão)
{ "dados": { "id": 4, "nome": "Ana", "email": "ana@exemplo.org", "perfil": "supervisor" } }
```

Erros do login: e-mail ou senha errados → `401` (a mesma mensagem nos dois casos); cadastro aguardando
aprovação → `403` `CONTA_PENDENTE`; conta inativa → `403` `CONTA_INATIVA`; 5 erros seguidos em 15 minutos →
`429` por 15 minutos. Qualquer rota protegida responde `401` quando a sessão venceu por inatividade.

### Usuários

Senhas: mínimo de 8 caracteres, com letras e números. Nenhuma resposta traz `senha_hash`.

| Método | Caminho | Acesso | O que faz |
|---|---|---|---|
| POST | `/api/auth/cadastro` | público | `{ nome, email, senha }` → conta **pendente**. Perfil e status enviados são ignorados |
| POST | `/api/auth/recuperar-senha` | público | `{ email }` → sempre `202`. Gera um link com validade de `RESET_TOKEN_EXPIRES_MINUTES` |
| POST | `/api/auth/redefinir-senha` | público | `{ token, nova_senha }` → `204`. O link vale uma vez; encerra as sessões abertas |
| PUT | `/api/auth/sessao/usuario` | sessão | Mudar o próprio `nome` (para ver os dados, use `GET /api/auth/sessao`) |
| PUT | `/api/auth/sessao/senha` | sessão | `{ senha_atual, nova_senha }` → `204`. Encerra as outras sessões |
| GET | `/api/perfis` | sessão | Os 4 perfis (para os selects) |
| GET | `/api/usuarios` | A | Lista. Filtros: `nome`, `email`, `perfil`, `status`; `ordenar=nome \| criado_em` |
| GET | `/api/usuarios/:id` | A | Detalhe |
| POST | `/api/usuarios` | A | `{ nome, email, perfil, senha_provisoria }` → conta já ativa |
| PUT | `/api/usuarios/:id` | A | `{ nome, email, perfil }` |
| PATCH | `/api/usuarios/:id/status` | A | `{ "status": "ativo" \| "inativo" }`. Inativar encerra as sessões da pessoa |
| POST | `/api/usuarios/:id/aprovar` | A | `{ "perfil": "operador" }` → aprova um cadastro pendente |

Erros específicos: e-mail já cadastrado → `409`; inativar a própria conta ou deixar o sistema sem nenhum admin
ativo → `409`; aprovar quem não está pendente → `409`; link de recuperação usado, vencido ou inválido → `400`.

### Histórico (auditoria)

| Método | Caminho | Perfis | O que faz |
|---|---|---|---|
| GET | `/api/auditoria` | A S | Quem fez o quê e quando (RNF13), mais recentes primeiro. Sem período: últimos 30 dias. Filtros: `usuario_id`, `acao`, `entidade`, `entidade_id`, `data_inicio`/`data_fim` |
| GET | `/api/auditoria/:id` | A S | Um registro, com `detalhes` (`antes`/`depois`) como objeto |

Só leitura: o log não pode ser alterado pela API. CPF já vem mascarado no log; o e-mail de tentativas de login
erradas aparece completo só para o admin.

**Link de recuperação em desenvolvimento:** ainda não há envio de e-mail. O link aparece no terminal da API
(`[recuperação de senha] link para ...`). Em produção ele não é escrito no log.

### Projetos

| Método | Caminho | Perfis | O que faz |
|---|---|---|---|
| GET | `/api/projetos` | A S O V | Lista. Filtros: `nome` (parcial), `codigo`, `responsavel_id`, `unidade_id`, `status`, `categoria_id`, `data_inicio`/`data_fim` (projetos cujo período se sobrepõe). `ordenar=data_inicio` (padrão) \| `nome` \| `codigo` |
| GET | `/api/projetos/:id` | A S O V | Detalhe com categorias e `resumo` (atividades, atendimentos, taxa de frequência) |
| POST | `/api/projetos` | A S | Cria (status inicial `pendente`) |
| PUT | `/api/projetos/:id` | A S | Edita. Opcional ausente mantém o valor; `null` apaga; `categoria_ids: []` remove todas. Não muda o status |
| PATCH | `/api/projetos/:id/status` | A S | `{ "status", "motivo" }`. Transições: `pendente → em_andamento \| cancelado`, `em_andamento → concluido \| cancelado`. Reabrir `concluido`/`cancelado` → só admin, com `motivo` |
| GET | `/api/projetos/:id/historico` | A S O V | Alterações do projeto, mais recentes primeiro |
| GET | `/api/projetos/:id/atividades` | A S O V | Atividades do projeto. Filtros: `data_inicio`/`data_fim`, `concluida`, `turno` |
| POST | `/api/projetos/:id/atividades` | A S O | Cria atividade |

```jsonc
// POST /api/projetos
{ "codigo": "PRJ-2026-01", "nome": "Reforço escolar", "descricao": "...", "objetivos": "...",
  "unidade_id": 1, "responsavel_id": 4, "data_inicio": "2026-03-01", "data_fim": "2026-12-15",
  "status": "pendente", "categoria_ids": [2, 5] }

// 201 (também o formato de GET /api/projetos/:id, que traz ainda o "resumo")
{ "dados": { "id": 12, "codigo": "PRJ-2026-01", "nome": "Reforço escolar", "descricao": "...", "objetivos": "...",
  "unidade_id": 1, "unidade_nome": "Unidade Centro", "responsavel_id": 4, "responsavel_nome": "Ana",
  "data_inicio": "2026-03-01", "data_fim": "2026-12-15", "status": "pendente",
  "categorias": [{ "id": 2, "nome": "Educação" }, { "id": 5, "nome": "Cultura" }] } }

// "resumo" no GET /api/projetos/:id — taxas sem dados voltam null, nunca 0
{ "total_atividades": 24, "atividades_concluidas": 18, "percentual_concluido": 75,
  "total_atendimentos": 112, "beneficiarios_atendidos": 37, "taxa_frequencia": 0.83 }

// PATCH /api/projetos/12/status
{ "status": "em_andamento", "motivo": "Nova turma aprovada" }

// GET /api/projetos/12/historico
{ "dados": [{ "id": 3, "data_hora": "2026-11-10T14:02:11.000Z", "descricao": "status: pendente → em_andamento",
  "usuario_id": 4, "usuario_nome": "Ana" }], "paginacao": { "pagina": 1, "por_pagina": 20, "total": 3 } }
```

Erros específicos: código repetido → `409`; unidade, responsável ou categoria inexistentes ou inativos → `400`;
transição de status não permitida → `400`; supervisor tentando reabrir → `403`.

### Atividades

| Método | Caminho | Perfis | O que faz |
|---|---|---|---|
| GET | `/api/atividades/:id` | A S O V | Detalhe com o projeto (usado por frequência e voluntários) |
| PUT | `/api/atividades/:id` | A S O | Edita `nome`, `data`, `turno` (ausente mantém; `null` apaga). O projeto não muda |
| PATCH | `/api/atividades/:id/status` | A S O | `{ "concluida": true \| false }` |

```jsonc
// POST /api/projetos/12/atividades — data dentro do período do projeto; turno opcional: manha | tarde | noite
{ "nome": "Aula 1", "data": "2026-03-10", "turno": "tarde" }

// 201 / GET /api/atividades/:id
{ "dados": { "id": 40, "projeto_id": 12, "projeto_nome": "Reforço escolar", "projeto_codigo": "PRJ-2026-01",
  "projeto_status": "em_andamento", "unidade_id": 1, "nome": "Aula 1", "data": "2026-03-10",
  "turno": "tarde", "concluida": false } }
```

Erros específicos: data fora do período do projeto → `400`; projeto `concluido` ou `cancelado` → `409`.

### Categorias

| Método | Caminho | Perfis | O que faz |
|---|---|---|---|
| GET | `/api/categorias` | A S O V | Lista em ordem alfabética |
| POST | `/api/categorias` | A | `{ "nome": "Cultura" }` → `201 { "dados": { "id": 6, "nome": "Cultura" } }`. Nome repetido (sem diferenciar maiúsculas) → `409` |

### Unidades

| Método | Caminho | Perfis | O que faz |
|---|---|---|---|
| GET | `/api/unidades` | A S O V | Lista em ordem alfabética, **sem as inativas** (é a lista dos selects). Filtros: `nome` (parcial), `status` (`ativa` \| `em_manutencao` \| `inativa`) |
| GET | `/api/unidades/:id` | A S O V | Detalhe |
| POST | `/api/unidades` | A | Cria com status `ativa` |
| PUT | `/api/unidades/:id` | A | Edita `nome` e `endereco` (ausente mantém; `null` apaga) |
| PATCH | `/api/unidades/:id/status` | A | `{ "status": "inativa" }`. "Excluir" = inativar; a unidade nunca é apagada |

```jsonc
// POST /api/unidades
{ "nome": "Unidade Centro", "endereco": "Rua A, 10" }
// 201
{ "dados": { "id": 3, "nome": "Unidade Centro", "endereco": "Rua A, 10", "status": "ativa" } }
```

Erros específicos: nome repetido (sem diferenciar maiúsculas) → `409`. Uma unidade `inativa` não recebe novos
registros em nenhum módulo (por exemplo, criar projeto nela → `400`). Toda escrita fica na auditoria.

### Beneficiários

Dados pessoais: o **visualizador não acessa** estas rotas, e o CPF só sai completo para o **admin**. Para os
outros perfis ele sai como `***.456.789-**` em todas as respostas.

| Método | Caminho | Perfis | O que faz |
|---|---|---|---|
| GET | `/api/beneficiarios` | A S O | Lista (padrão: só ativos). Filtros: `nome` (parcial), `status` (`ativo` \| `inativo`), `projeto_id` (vínculo ativo), `cpf` (**só admin**; com ou sem pontuação) |
| GET | `/api/beneficiarios/:id` | A S O | Detalhe com `idade` e `projetos` (todos os períodos de vínculo) |
| GET | `/api/beneficiarios/:id/historico` | A S O | Linha do tempo (RF27): atendimentos e frequências, mais recentes primeiro. Filtros: `data_inicio`/`data_fim`, `projeto_id`. Cada item: `{ tipo, data, id, descricao, situacao \| status, projeto_id, projeto }` |
| POST | `/api/beneficiarios` | A S O | Cadastra. CPF opcional, validado pelos dígitos verificadores |
| PUT | `/api/beneficiarios/:id` | A S | Edita (ausente mantém; `null` apaga). Só o admin pode mandar o campo `cpf` |
| PATCH | `/api/beneficiarios/:id/status` | A S | `{ "status": "ativo" \| "inativo" }` |
| POST | `/api/beneficiarios/:id/projetos` | A S | Vincula a um projeto `pendente` ou `em_andamento`: `{ "projeto_id", "data_entrada" }` |
| PATCH | `/api/beneficiarios/:id/projetos/:projetoId` | A S | Encerra o vínculo ativo: `{ "data_saida" }`. O vínculo nunca é apagado; quem sai e volta tem os dois períodos |

```jsonc
// POST /api/beneficiarios
{ "nome": "Maria Souza", "cpf": "123.456.789-09", "data_nascimento": "2012-04-09", "contato": "(88) 99999-0000" }
// 201 (para o operador; o admin recebe o "cpf" completo)
{ "dados": { "id": 7, "nome": "Maria Souza", "data_nascimento": "2012-04-09", "cpf": "***.456.789-**",
  "contato": "(88) 99999-0000", "criado_em": "2026-11-11T13:00:00.000Z", "idade": 14, "status": "ativo" } }
```

Erros específicos: CPF inválido → `400`; CPF já cadastrado → `409` (sem dizer de quem é); não-admin buscando ou
alterando CPF → `403`; vínculo ativo repetido, projeto encerrado ou beneficiário inativo → `409`.

### Atendimentos

O visualizador não acessa; o CPF do beneficiário só sai completo para o admin.

| Método | Caminho | Perfis | O que faz |
|---|---|---|---|
| GET | `/api/atendimentos` | A S O | Lista (mais recentes primeiro). Filtros: `beneficiario_id`, `projeto_id`, `unidade_id`, `responsavel_id`, `tipo`, `situacao`, `data_inicio`/`data_fim` |
| GET | `/api/atendimentos/:id` | A S O | Detalhe + `correcoes`: quem corrigiu ou mudou a situação, quando, antes e depois (RF29) |
| POST | `/api/atendimentos` | A S O | Registra. O operador registra sempre em nome próprio; supervisor e admin podem informar `responsavel_id` |
| PUT | `/api/atendimentos/:id` | A S | Corrige (vai para `correcoes`). Não muda a situação. Atendimento `cancelado`: só o admin |
| PATCH | `/api/atendimentos/:id/status` | A S | `{ "situacao", "motivo" }`. `pendente → em_andamento \| concluido \| cancelado`, `em_andamento → concluido \| cancelado`. Reabrir: só admin, com `motivo` |

```jsonc
// POST /api/atendimentos — projeto_id opcional (sem projeto = serviço avulso)
{ "beneficiario_id": 7, "projeto_id": 3, "unidade_id": 1, "data": "2026-11-08",
  "tipo": "psicologico", "situacao": "concluido", "observacoes": "..." }
// tipos: social | psicologico | pedagogico | saude | juridico | outro
```

Erros específicos: beneficiário inativo, projeto encerrado ou beneficiário **sem vínculo com o projeto na data**
→ `409`; data futura com situação `em_andamento` ou `concluido` → `400`.

### Frequência

O visualizador não acessa; o CPF do beneficiário só sai completo para o admin.

| Método | Caminho | Perfis | O que faz |
|---|---|---|---|
| POST | `/api/frequencia` | A S O | **Chamada em lote** de uma atividade (1 a 200 registros). Tudo ou nada |
| GET | `/api/frequencia` | A S O | Lista. Filtros: `atividade_id`, `projeto_id`, `beneficiario_id`, `status`, `turno`, `data_inicio`/`data_fim` (pela data da atividade). Com `atividade_id` é a chamada da atividade, em ordem de nome |
| GET | `/api/frequencia/:id` | A S O | Detalhe + `correcoes` (RF29) |
| PUT | `/api/frequencia/:id` | A S | Corrige `status` e `justificativa`. Quem registrou e quando nunca mudam |

```jsonc
// POST /api/frequencia
{ "atividade_id": 12, "registros": [
  { "beneficiario_id": 7,  "status": "presente" },
  { "beneficiario_id": 9,  "status": "falta" },
  { "beneficiario_id": 15, "status": "falta_justificada", "justificativa": "Atestado médico" } ] }

// erro: um item ruim derruba o lote inteiro, com o erro na linha certa
{ "erro": { "codigo": "VALIDACAO", "mensagem": "Dados inválidos",
  "campos": { "registros[2].justificativa": "obrigatória para falta_justificada" } } }
```

Erros específicos: atividade futura → `400`; projeto que não está em andamento (ou concluído há mais de 30 dias)
→ `409`; beneficiário inativo, sem vínculo com o projeto na data ou que já tem marcação nesta atividade → `409`
(para mudar uma marcação existente, use a correção).

### Patrimônio

A **situação** e a **localização** de um bem só mudam por movimentação, para toda mudança ter data, motivo e
responsável. "Excluir" = movimentação de baixa.

| Método | Caminho | Perfis | O que faz |
|---|---|---|---|
| GET | `/api/patrimonio` | A S O V | Lista (padrão: sem os baixados). Filtros: `codigo`, `nome` (parcial), `categoria`, `estado_conservacao`, `unidade_id`, `espaco_id`, `situacao` |
| GET | `/api/patrimonio/:id` | A S O V | Detalhe + as 5 últimas movimentações |
| POST | `/api/patrimonio` | A S | Cadastra (situação `em_uso`). O espaço precisa ser da mesma unidade |
| PUT | `/api/patrimonio/:id` | A S | Edita `nome`, `categoria`, `estado_conservacao`, `data_aquisicao`. Código, situação e local são ignorados |
| GET | `/api/patrimonio/:id/movimentacoes` | A S O V | Todas as movimentações, mais recentes primeiro |
| POST | `/api/patrimonio/:id/movimentacoes` | A S | Registra e aplica no bem, na mesma transação → `{ movimentacao, bem }` |

| `tipo` | Bem precisa estar | Efeito | Exige |
|---|---|---|---|
| `transferencia` | `em_uso` | vai para o `espaco_destino_id` (e para a unidade dele) | `espaco_destino_id` |
| `manutencao` | `em_uso` | `em_manutencao` | `motivo` |
| `retorno_manutencao` | `em_manutencao` | `em_uso` (pode trazer novo `estado_conservacao`) | — |
| `baixa` | `em_uso` ou `em_manutencao` | `inativo` (definitivo) | `motivo` |

```jsonc
// POST /api/patrimonio
{ "codigo": "PAT-000123", "nome": "Notebook Dell", "categoria": "informatica",
  "estado_conservacao": "bom", "unidade_id": 1, "espaco_id": 4, "data_aquisicao": "2025-06-10" }
// POST /api/patrimonio/12/movimentacoes
{ "tipo": "transferencia", "data": "2026-11-08", "motivo": "Mudança de sala", "espaco_destino_id": 6 }
```

Erros específicos: código repetido, bem baixado, situação errada para o tipo ou destino inativo → `409`; data no
futuro, antes da aquisição ou antes da última movimentação → `400`.

### Visitas

`visitado` pode ser uma família: o **visualizador não acessa** a lista nem o detalhe, e a coluna some da tabela
do dashboard para ele.

| Método | Caminho | Perfis | O que faz |
|---|---|---|---|
| GET | `/api/visitas` | A S O | Lista. Filtros: `data_inicio`/`data_fim`, `responsavel_id`, `unidade_id`, `tipo`, `status`, `visitado` (parcial) |
| GET | `/api/visitas/:id` | A S O | Detalhe + `correcoes` |
| POST | `/api/visitas` | A S O | Agenda ou registra (padrão `agendada`). O operador registra em nome próprio |
| PUT | `/api/visitas/:id` | A S | Edição (RF05), com auditoria. Não muda o status |
| PATCH | `/api/visitas/:id/status` | A S O | `{ status, resultado, observacoes, motivo }`. `agendada → realizada \| cancelada`. O operador só altera as **próprias** visitas. Reabrir: só admin, com `motivo` |

```jsonc
// POST /api/visitas — tipo: domiciliar | institucional | tecnica
{ "unidade_id": 1, "data": "2026-11-12", "tipo": "domiciliar", "visitado": "Família Silva",
  "finalidade": "Acompanhamento", "observacoes": "...", "status": "agendada" }
```

Erros específicos: visita futura como `realizada` ou `resultado` fora de visita realizada → `400`; operador
alterando visita de outra pessoa → `403`.

### Refeições

| Método | Caminho | Perfis | O que faz |
|---|---|---|---|
| GET | `/api/refeicoes` | A S O V | Lista. Filtros: `data_inicio`/`data_fim`, `unidade_id`, `tipo_refeicao`, `responsavel_id` |
| GET | `/api/refeicoes/:id` | A S O V | Detalhe + `correcoes` |
| POST | `/api/refeicoes` | A S O | Registra. Um registro por unidade, data e tipo |
| PUT | `/api/refeicoes/:id` | A S | Corrige (RF10), com auditoria. Ausente mantém; `null` apaga |

```jsonc
// POST /api/refeicoes — tipo_refeicao: cafe_da_manha | almoco | lanche | jantar
// beneficiarios_atendidos, desperdicio_kg e producao_kg (kg, até 2 casas) são opcionais: sem valor = "não informado", nunca 0
// (o desperdício não pode passar da produção; os dois juntos dão o "Desperdício %" do dashboard)
{ "unidade_id": 1, "data": "2026-11-10", "tipo_refeicao": "almoco",
  "quantidade_servida": 120, "beneficiarios_atendidos": 95, "desperdicio_kg": 3.5, "producao_kg": 60 }
```

Erros específicos: refeição já registrada para a mesma unidade, data e tipo → `409` (corrija a existente); data
futura ou quantidade menor que 1 → `400`.

### Dashboards

`GET /api/dashboard/<modulo>?data_inicio=&data_fim=&unidade_id=` — todos os perfis. Sem período, vale o mês
corrente. Formato: `{ periodo, atualizado_em, sem_dados, kpis, graficos, tabela }`. Taxas vão de 0 a 1 (a tela
multiplica por 100) e voltam `null` quando não há dados, **nunca 0 inventado**. Para o visualizador, as colunas
com nome e CPF somem da tabela.

| Módulo | Filtros extras | KPIs | Gráficos | Tabela |
|---|---|---|---|---|
| `atendimentos` | `projeto_id` | total (sem cancelados), beneficiários atendidos, concluídos, pendentes | por mês, por tipo, por projeto | últimos 10 |
| `frequencia` | `projeto_id` | presenças, faltas, justificadas, `taxa_frequencia`, atividades com chamada | evolução por mês, distribuição por turno, por projeto | últimas 10 atividades com % de presença e de falta |
| `beneficiarios` | — | ativos hoje, atendidos no período, com frequência, novos cadastros | faixa etária, atendidos por mês, vínculos por projeto | últimos 10 atendidos |
| `patrimonio` | — | bens ativos/em uso/em manutenção hoje, baixados, movimentações no período | por categoria, unidade e estado (hoje); movimentações por mês e por tipo | últimas 10 movimentações (origem → destino) |
| `visitas` | — | total, realizadas, agendadas, canceladas | por mês; por tipo (fração do total) | 10 mais recentes |
| `refeicoes` | — | servidas, média por dia com registro, beneficiários atendidos, desperdício (kg) | por mês, por tipo | 10 mais recentes |

No patrimônio, os números de inventário são o retrato **de hoje**; o período filtra só as movimentações (os
rótulos dos KPIs dizem qual é qual).
