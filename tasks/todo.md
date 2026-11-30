# Tarefas do back-end

> Plano: [plan.md](plan.md) · Specs: [SPEC.md](../SPEC.md) e `SPEC-<modulo>.md`
>
> | Seção | Dono | IDs | Detalhe |
> |---|---|---|---|
> | [Grupo](#grupo--tarefas-conjuntas) | todos | E1–E6 | completo |
> | [George](#fase-0--ambiente) | George | T0–T28 | completo (specs prontas) |
> | [Saulo](#saulo) | Saulo | S0–S9 | completo (specs escritas pelo George; o Saulo revisa na S0) |
> | [Isaac](#isaac) | Isaac | I0–I9 | completo (specs escritas pelo George; o Isaac revisa na I0) |
>
> As tarefas do Saulo e do Isaac foram tiradas do plano do grupo (PDF), dos requisitos e das telas do front. Cada
> dono pode reescrever as suas: o que vale é a spec dele.
> Todos os comandos rodam em `backend/`. `npm test -- <padrão>` roda só os arquivos de teste cujo caminho contém `<padrão>`.
>
> **Pronto quer dizer**, para toda tarefa: testes novos e antigos passando (`npm test`), nenhum SQL fora de
> `repositories/`, rota com `autenticar` + `permitir` conforme a matriz da SPEC.md §7.6, e a spec atualizada se
> o comportamento mudou.

---

## Fase 0 — Ambiente

### ✅ T0: Preparar o ambiente local
> Feita em 10/11/2026 na máquina do George: PostgreSQL 16.15 (serviço `postgresql-x64-16`, porta 5432), usuário
> `gestao` dono de `gestao_indicadores` e `gestao_indicadores_test`, migration 001 aplicada no banco de
> desenvolvimento (25 tabelas), `.env` criado, `npm install` feito, `/api/health` ok, `npm test` ok.
> O `npm install` gerou o `package-lock.json`, que entra no PR da T1.

**Descrição:** instalar o PostgreSQL, criar os bancos de desenvolvimento e de teste, aplicar a migration 001,
criar o `.env` e instalar as dependências, para que a API suba e os testes possam usar o banco.

**Critérios de aceitação:**
- [x] PostgreSQL ≥ 15 rodando localmente (por exemplo `winget install PostgreSQL.PostgreSQL.16`), com `psql` no PATH.
- [x] Bancos `gestao_indicadores` e `gestao_indicadores_test` criados, e `001_esquema_inicial.sql` aplicado no de desenvolvimento (25 tabelas).
- [x] `backend/.env` criado a partir do `.env.example`, com `DATABASE_URL`, `DATABASE_URL_TEST` e `SESSION_SECRET` aleatório (o `.env` não é versionado).

**Verificação:**
- [x] `psql -d gestao_indicadores -c "\dt"` lista 25 tabelas.
- [x] `npm install && npm run dev` → `curl http://localhost:3000/api/health` devolve `{"status":"ok"}`.
- [x] `npm test` passa (sem testes ainda).

**Dependências:** nenhuma · **Arquivos:** nenhum versionado · **Tamanho:** XS

---

## Fase 1 — Fundação mínima (contrato SPEC.md §7)

> ⚠️ T1, T2 e T4 são as mesmas peças das S1–S3 do Saulo. Só uma pessoa faz, decidido na E1. Quem não fizer, revisa.
> A T3 é provisória: a I2 do Isaac a substitui. Se o dono já estiver fazendo, troque a tarefa por "revisar o PR
> dele e escrever os testes de contrato".

### T1: Pool, transação e banco de teste
**Descrição:** criar o pool único com `DATE` como texto e o `comTransacao`, e montar a infraestrutura de testes
de integração (recria o banco de teste no `globalSetup` e faz `TRUNCATE` entre os testes).

**Critérios de aceitação:**
- [ ] `config/database.js` exporta `pool`, `query` e `comTransacao(fn)`, que faz `COMMIT` quando dá certo e `ROLLBACK` + relança o erro quando falha, sempre com `release()`.
- [ ] Colunas `DATE` chegam como `'YYYY-MM-DD'` (type parser 1082).
- [ ] `tests/helpers/` recria o schema do banco de teste a partir de `migrations/*.sql`, oferece `limparBanco()` e aborta se `NODE_ENV !== 'test'` ou se a URL for igual à `DATABASE_URL`.

**Verificação:**
- [ ] `npm test -- database`: teste de commit, teste de rollback (erro na 2ª escrita desfaz a 1ª) e teste de data sem deslocamento.

**Dependências:** T0
**Arquivos:** `src/config/database.js`, `jest.config.js`, `tests/helpers/globalSetup.js`, `tests/helpers/banco.js`, `tests/integration/database.test.js`
**Tamanho:** M

### T2: Erros e formato de resposta
**Descrição:** criar as classes de erro, o middleware de erros e o 404 de `/api`, no formato da SPEC.md §7.2/§7.3.

**Critérios de aceitação:**
- [ ] `utils/erros.js` com `ErroAplicacao`, `ErroValidacao` (com `campos`), `ErroNaoAutenticado`, `ErroSemPermissao`, `ErroNaoEncontrado`, `ErroConflito`.
- [ ] `middlewares/erros.js` converte códigos do PG (23505/23503 → 409; 22P02/22007/22008/23514 → 400) e JSON malformado → 400. O 500 não vaza stack nem SQL.
- [ ] `app.js` registra o 404 de `/api/*` e o tratador de erros por último.

**Verificação:**
- [ ] `npm test -- erros`: um teste para cada linha da tabela da §7.3, mais JSON malformado e rota inexistente, todos no formato `{ erro: { codigo, mensagem } }`.

**Dependências:** T1 · **Arquivos:** `src/utils/erros.js`, `src/middlewares/erros.js`, `src/app.js`, `tests/unit/erros.test.js`, `tests/integration/erros.test.js` · **Tamanho:** M

### T3: Stub de autenticação e mock de teste
**Descrição:** criar `autenticar` e `permitir(...perfis)` com o contrato da §7.6. Fora de produção, `autenticar`
injeta um admin fixo. Nos testes, um mock escolhe o perfil por header.

**Critérios de aceitação:**
- [ ] `permitir` responde 403 (`SEM_PERMISSAO`) para perfil fora da lista. `autenticar` sem usuário → 401.
- [ ] Com `NODE_ENV=production`, o stub **sempre** responde 401.
- [ ] `tests/helpers/autenticacao.js` oferece `comoPerfil(requisicao, 'operador')` (ou equivalente). O mock só existe em `tests/`.

**Verificação:**
- [ ] `npm test -- autenticacao`: 401 sem usuário, 401 em produção, 403 com perfil errado, 200 com perfil certo (rota de teste montada só no teste).

**Dependências:** T2 · **Arquivos:** `src/middlewares/autenticacao.js`, `tests/helpers/autenticacao.js`, `tests/unit/autenticacao.test.js` · **Tamanho:** S

### T4: Validação, paginação e período
**Descrição:** utilitários puros e reutilizáveis para validar a entrada, ler `pagina`/`por_pagina` e ler `data_inicio`/`data_fim`/`unidade_id`.

**Critérios de aceitação:**
- [ ] `validacao.js` junta **todos** os erros de campo em um só `ErroValidacao` (obrigatório, tamanho máximo, inteiro positivo, data real `YYYY-MM-DD`, data não futura, valor de uma lista, `data_fim ≥ data_inicio`).
- [ ] `paginacao.js`: padrão 1/20, máximo 100, fora da faixa → 400. Devolve `limit`/`offset` e monta o objeto `paginacao`.
- [ ] `periodo.js`: limites inclusivos, cada um opcional, `data_fim < data_inicio` → 400, com opção de "padrão = mês corrente" para os dashboards.

**Verificação:**
- [ ] `npm test -- unit/validacao unit/paginacao unit/periodo`: casos de borda (29/02, `2026-02-30`, `por_pagina=0` e `101`).

**Dependências:** T2 · **Arquivos:** `src/utils/validacao.js`, `src/utils/paginacao.js`, `src/utils/periodo.js`, `tests/unit/` (3 arquivos) · **Tamanho:** M

### ✅ Checkpoint A — Fundação
- [ ] `npm test` verde do zero (com o banco de teste recriado).
- [ ] `/api/health` ok, `/api/inexistente` → 404 no formato padrão.
- [ ] Saulo e Isaac de acordo com o contrato. PR aberto (`feature/base-minima`) ou peças entregues no PR deles.
- [ ] **Revisão humana antes de seguir.**

---

## Fase 2 — `projetos` ([SPEC-projetos.md](../SPEC-projetos.md)) · branch `feature/projetos`

### T5: Cadastrar e ver projeto
**Descrição:** `POST /api/projetos` e `GET /api/projetos/:id` (com categorias), gravando a primeira linha de `historico_projeto` na mesma transação.

**Critérios de aceitação:**
- [ ] As regras 1–6 da spec são validadas (obrigatórios, código único em maiúsculas → 409, datas, status, unidade e responsável existentes, `categoria_ids` existentes).
- [ ] O POST cria o projeto, as categorias e o histórico em uma transação. Só admin e supervisor podem criar (os outros → 403).
- [ ] O GET de um id inexistente → 404. Um id que não é número → 400.

**Verificação:**
- [ ] `npm test -- projetos`: unitários do service + integração (feliz, 401, 403 operador/visualizador, 400 por regra, 409 código).
- [ ] Manual: `POST` pelo Insomnia ou Postman com o stub de admin.

**Dependências:** T1–T4 · **Arquivos:** `src/routes/projetos.js`, `src/controllers/projetos.js`, `src/services/projetos.js`, `src/repositories/projetos.js`, `src/app.js`, `tests/helpers/fabricas.js`, `tests/unit/projetos.service.test.js`, `tests/integration/projetos.routes.test.js` · **Tamanho:** M (camadas novas, cada arquivo pequeno)

### T6: Listar e filtrar projetos (RF23)
**Descrição:** `GET /api/projetos` paginado, com filtros por nome, código, responsável, unidade, status, categoria e período (sobreposição) e ordenação a partir de uma lista permitida.

**Critérios de aceitação:**
- [ ] Cada filtro funciona isolado, e um teste combina os cinco do RF23.
- [ ] O filtro de período pega projetos cujo intervalo se sobrepõe (inclusive projetos sem `data_fim`).
- [ ] `ordenar` fora da lista permitida → 400. A lista vazia devolve `dados: []` e `total: 0`.

**Verificação:** `npm test -- projetos` · **Dependências:** T5 · **Arquivos:** service, repository, testes de projetos · **Tamanho:** S

### T7: Editar projeto, mudar status e consultar histórico (RF22)
**Descrição:** `PUT /api/projetos/:id`, `PATCH /api/projetos/:id/status` e `GET /api/projetos/:id/historico`, com a descrição legível do que mudou.

**Critérios de aceitação:**
- [ ] Toda alteração grava **uma** linha de histórico na mesma transação. Um PUT sem mudança não grava nada. O PUT substitui as categorias.
- [ ] A matriz de transições da regra 7 é aplicada (inválida → 400). Reabrir só pelo admin e com `motivo`. `concluido` sem `data_fim` → recebe a data de hoje.
- [ ] Falha forçada ao gravar o histórico → a alteração é desfeita (teste).

**Verificação:** `npm test -- projetos` · **Dependências:** T6 · **Arquivos:** route, controller, service, repository, testes de projetos · **Tamanho:** M

### T8: Atividades do projeto
**Descrição:** `GET/POST /api/projetos/:id/atividades` e `GET/PUT/PATCH /api/atividades/:id` (concluir ou reabrir).

**Critérios de aceitação:**
- [ ] `data` obrigatória e dentro do intervalo do projeto. `turno` opcional (`manha`/`tarde`/`noite`, P17, migration 008). Criar em projeto `concluido` ou `cancelado` → 409. `projeto_id` não é editável.
- [ ] O operador pode criar, editar e concluir. O visualizador só lê.
- [ ] `GET /api/atividades/:id` devolve a atividade com `projeto_id` e o nome do projeto (contrato para `frequencia` e `voluntarios`).

**Verificação:** `npm test -- atividades` · **Dependências:** T5 · **Arquivos:** `src/routes/atividades.js`, `src/controllers/atividades.js`, `src/services/atividades.js`, `src/repositories/atividades.js`, `tests/integration/atividades.routes.test.js` · **Tamanho:** M

### T9: Categorias
**Descrição:** `GET /api/categorias` (todos os perfis) e `POST /api/categorias` (só admin).

**Critérios de aceitação:**
- [ ] Nome obrigatório (≤ 60) e único → 409. Um não-admin no POST → 403.

**Verificação:** `npm test -- categorias` · **Dependências:** T2–T4 · **Arquivos:** route, controller, service e repository de categorias + 1 teste · **Tamanho:** S

### T10: Resumo do projeto (RF20/RF21)
**Descrição:** acrescentar `resumo` ao `GET /api/projetos/:id`, com totais de atividades, percentual concluído, atendimentos, beneficiários atendidos e taxa de frequência, calculados no banco.

**Critérios de aceitação:**
- [ ] Os valores batem com fixtures conhecidas (atendimentos e frequências inseridos por fábrica).
- [ ] Sem atividades ou sem registros → `percentual_concluido` e `taxa_frequencia` = `null`. Contagens = 0.
- [ ] A taxa usa a fórmula FR1 (falta justificada no denominador).

**Verificação:** `npm test -- projetos` · **Dependências:** T7, T8 · **Arquivos:** service, repository, fábricas, testes de projetos · **Tamanho:** S

### ✅ Checkpoint B — Projetos
- [ ] `npm test` verde. Rotas de projetos, atividades e categorias documentadas no README (método, caminho, exemplo).
- [ ] PR `feature/projetos` aberto e revisado por outro membro.
- [ ] Saulo avisado de que `GET /api/atividades/:id` e `GET /api/projetos` estão disponíveis.
- [ ] **Revisão humana antes de seguir.**

---

## Fase 3 — `beneficiarios` ([SPEC-beneficiarios.md](../SPEC-beneficiarios.md)) · branch `feature/beneficiarios`

### T11: Validação e máscara de CPF
**Descrição:** `utils/cpf.js` com `normalizarCpf`, `validarCpf` (dígitos verificadores, sequências repetidas) e `mascararCpf` (`***.456.789-**`).

**Critérios de aceitação:**
- [ ] Aceita entrada com ou sem pontuação. Rejeita tamanho errado, DV errado e `11111111111`.
- [ ] `mascararCpf(null)` → `null`.

**Verificação:** `npm test -- cpf` · **Dependências:** T0 · **Arquivos:** `src/utils/cpf.js`, `tests/unit/cpf.test.js` · **Tamanho:** XS

### T12: Cadastrar, ver e listar beneficiários com máscara
**Descrição:** `POST /api/beneficiarios`, `GET /:id` (com idade) e `GET /` (filtros `nome`, `status`, `cpf` só para admin), aplicando a máscara para todo perfil ≠ admin. Inclui o helper de **varredura de CPF**, que os módulos seguintes reutilizam.

**Critérios de aceitação:**
- [ ] O cadastro valida as regras 1–2 (CPF opcional, válido, único → 409 sem revelar a quem pertence). Operador, supervisor e admin cadastram. O visualizador → 403 **também na leitura**.
- [ ] `status` exposto como `ativo`/`inativo` (P14). Filtro `cpf` por não-admin → 403.
- [ ] `tests/helpers/varreduraCpf.js` falha se uma resposta contiver CPF completo. Ele roda nas rotas de leitura para supervisor e operador.

**Verificação:** `npm test -- beneficiarios cpf` · **Dependências:** T11, T1–T4 · **Arquivos:** route, controller, service, repository de beneficiarios, `src/app.js`, `tests/helpers/varreduraCpf.js`, testes · **Tamanho:** M

### T13: Editar e inativar beneficiário
**Descrição:** `PUT /api/beneficiarios/:id` (regras 3–4 do CPF) e `PATCH /:id/status`.

**Critérios de aceitação:**
- [ ] Um não-admin que manda `cpf` no PUT → 403. Um PUT sem `cpf` mantém o valor guardado.
- [ ] Só supervisor e admin editam e inativam. O operador → 403.
- [ ] Beneficiário inativo continua consultável por GET.

**Verificação:** `npm test -- beneficiarios` · **Dependências:** T12 · **Arquivos:** route, controller, service, repository, testes de beneficiarios · **Tamanho:** S

### T13b: Vínculo beneficiário ↔ projeto (P1)
**Descrição:** `POST /api/beneficiarios/:id/projetos`, `PATCH /api/beneficiarios/:id/projetos/:projetoId`, filtro
`projeto_id` na lista e `projetos` no detalhe (SPEC-beneficiarios, regra 7).

**Critérios de aceitação:**
- [ ] Só projeto `pendente` ou `em_andamento`. Vínculo ativo repetido → 409. `data_saida ≥ data_entrada`. Encerrar nunca apaga a linha.
- [ ] Só supervisor e admin. Auditoria no vínculo e no encerramento.
- [ ] Função `estaVinculado(client, beneficiarioId, projetoId, data)` exportada para as regras de atendimento (T14) e frequência (T17).

**Verificação:** `npm test -- beneficiarios` · **Dependências:** T13, T5, migration 006 · **Arquivos:** route, controller, service, repository de beneficiarios, testes · **Tamanho:** S

### ✅ Checkpoint C — Beneficiários
- [ ] `npm test` verde. Varredura de CPF verde. Rotas documentadas no README.
- [ ] PR `feature/beneficiarios` aberto e revisado.
- [ ] **Revisão humana antes de seguir.**

---

## Fase 4 — `atendimentos` e `frequencia`

### T14: Registrar e consultar atendimentos (RF24, RF26) · branch `feature/atendimentos`
**Descrição:** `POST /api/atendimentos`, `GET /` com os filtros do RF26 e `GET /:id`, com o nome do beneficiário mascarado conforme o perfil.

**Critérios de aceitação:**
- [ ] As regras 1, 2, 4 e 5 da spec são validadas (beneficiário inativo → 409, projeto fora de `pendente`/`em_andamento` → 409, `concluido` só com data ≤ hoje, `tipo` da lista provisória).
- [ ] `responsavel_id` = usuário logado. Um `responsavel_id` enviado pelo operador é ignorado. Supervisor e admin podem informar outro usuário ativo.
- [ ] O visualizador recebe 403 na lista e no detalhe. A varredura de CPF passa.

**Verificação:** `npm test -- atendimentos` · **Dependências:** T12 · **Arquivos:** route, controller, service, repository de atendimentos, `src/app.js`, testes · **Tamanho:** M

### T15: Auditoria e correção de atendimento (RF29)
**Descrição:** criar `utils/auditoria.js` (`registrarAuditoria`) e o `PUT /api/atendimentos/:id`, que grava `{antes, depois}` em `log_auditoria`. Acrescentar `correcoes` ao detalhe.

**Critérios de aceitação:**
- [ ] A correção grava exatamente **uma** linha de `log_auditoria` só com os campos alterados. Um PUT sem mudança não grava nada. O CPF no `detalhes` vai mascarado.
- [ ] Falha forçada na auditoria → a correção é desfeita (teste). O operador → 403. Corrigir `cancelado` só o admin.
- [ ] `GET /:id` lista `correcoes` com usuário e data-hora.

**Verificação:** `npm test -- atendimentos auditoria` · **Dependências:** T14 · **Arquivos:** `src/utils/auditoria.js`, service, repository, `tests/unit/auditoria.test.js`, testes de atendimentos · **Tamanho:** M

### T16: Mudar situação do atendimento
**Descrição:** `PATCH /api/atendimentos/:id/status` com a matriz de transições da regra 7 e auditoria `alterar_status`.

**Critérios de aceitação:**
- [ ] Transição inválida → 400. Reabrir só o admin e com `motivo`.
- [ ] Toda mudança gera uma linha de auditoria e aparece em `correcoes`.

**Verificação:** `npm test -- atendimentos` · **Dependências:** T15 · **Arquivos:** route, controller, service, testes de atendimentos · **Tamanho:** S

### T17: Chamada em lote (RF25) · branch `feature/frequencia`
**Descrição:** `POST /api/frequencia` (lote de 1–200 registros, tudo ou nada) e `GET /api/atividades/:id/frequencia`.

**Critérios de aceitação:**
- [ ] As regras 1–7 da spec (atividade válida e não futura, projeto em andamento ou concluído há ≤ 30 dias, beneficiário ativo, justificativa obrigatória ou proibida, sem repetidos no lote, `registrado_por` = usuário logado).
- [ ] Um item inválido faz o lote inteiro falhar, com erros indexados (`registros[2].justificativa`). Um registro (atividade, beneficiário) que já existe → 409 listando os ids.
- [ ] Teste de rollback: falha no item N desfaz os itens 1..N-1.

**Verificação:** `npm test -- frequencia` · **Dependências:** T8, T12 · **Arquivos:** route, controller, service, repository de frequencia, `src/app.js`, testes · **Tamanho:** M

### T18: Consultar frequência (RF26)
**Descrição:** `GET /api/frequencia` (filtros por atividade, projeto, beneficiário, status e período pela data da atividade com `COALESCE`, P15) e `GET /:id`.

**Critérios de aceitação:**
- [ ] Filtros isolados e combinados. Período pela data da atividade.
- [ ] O visualizador → 403. A varredura de CPF passa.

**Verificação:** `npm test -- frequencia` · **Dependências:** T17 · **Arquivos:** route, controller, service, repository, testes de frequencia · **Tamanho:** S

### T19: Corrigir frequência (RF29)
**Descrição:** `PUT /api/frequencia/:id` (status e justificativa) com `registrarAuditoria` e `correcoes` no detalhe.

**Critérios de aceitação:**
- [ ] Uma linha de auditoria por correção. `registrado_por` e `registrado_em` **não mudam** (teste explícito).
- [ ] Mudar para um status diferente de `falta_justificada` limpa a justificativa. O operador → 403.

**Verificação:** `npm test -- frequencia` · **Dependências:** T15, T18 · **Arquivos:** route, controller, service, repository, testes de frequencia · **Tamanho:** S

### ✅ Checkpoint D — Atendimentos e frequência
- [ ] `npm test` verde. RF24, RF25, RF26 e RF29 cobertos. Rotas documentadas.
- [ ] PRs `feature/atendimentos` e `feature/frequencia` abertos e revisados.
- [ ] **Revisão humana antes de seguir.**

---

## Fase 5 — Histórico do beneficiário · branch `feature/beneficiarios-historico`

### T20: Histórico do beneficiário (RF27)
**Descrição:** `GET /api/beneficiarios/:id/historico`, uma linha do tempo de atendimentos + frequências feita com `UNION ALL` paginado no banco.

**Critérios de aceitação:**
- [ ] A ordem cronológica (mais recentes primeiro) e a paginação estão corretas com dados mistos. Filtros de período e `projeto_id` funcionam.
- [ ] Só operador, supervisor e admin. A varredura de CPF passa.
- [ ] O repository lê as tabelas diretamente, sem importar services de atendimentos ou frequência.

**Verificação:** `npm test -- beneficiarios` · **Dependências:** T14, T17 · **Arquivos:** route, controller, service, repository de beneficiarios, testes · **Tamanho:** S

---

## Fase 6 — `patrimonio` ([SPEC-patrimonio.md](../SPEC-patrimonio.md)) · branch `feature/patrimonio`

### T21: Cadastrar e ver bem
**Descrição:** `POST /api/patrimonio` (situação inicial `em_uso`) e `GET /:id` (com as 5 últimas movimentações).

**Critérios de aceitação:**
- [ ] As regras 1–3 são validadas (código único em maiúsculas → 409, estado de conservação da lista P10, aquisição não futura, espaço da **mesma** unidade).
- [ ] Só admin e supervisor cadastram. Todos os perfis leem.

**Verificação:** `npm test -- patrimonio` · **Dependências:** T1–T4 · **Arquivos:** route, controller, service, repository de patrimonio, `src/app.js`, fábricas, testes · **Tamanho:** M

### T22: Listar, filtrar e editar bens (RF46, RF47)
**Descrição:** `GET /api/patrimonio` com os filtros do RF47 (padrão: sem os `inativo`) e `PUT /:id` só nos campos editáveis, com `log_auditoria` `editar`.

**Critérios de aceitação:**
- [ ] Filtros isolados e combinados.
- [ ] Um PUT tentando mudar `situacao`, `unidade_id` ou `espaco_id` → esses campos são ignorados (o teste confirma que nada mudou).
- [ ] A edição gera uma linha de auditoria.

**Verificação:** `npm test -- patrimonio` · **Dependências:** T21, T15 · **Arquivos:** route, controller, service, repository, testes de patrimonio · **Tamanho:** S

### T23: Movimentações (RF48)
**Descrição:** `POST /api/patrimonio/:id/movimentacoes` (transferência, manutenção, retorno, baixa) que atualiza o bem na mesma transação com `FOR UPDATE`, e `GET /:id/movimentacoes`.

**Critérios de aceitação:**
- [ ] Cada tipo exige a situação anterior e produz o efeito da tabela da regra 4. Bem baixado → 409. A transferência atualiza também `unidade_id`.
- [ ] Data obrigatória, não futura, ≥ aquisição e ≥ última movimentação. `motivo` obrigatório em manutenção e baixa.
- [ ] Testes de rollback (falha no UPDATE do bem desfaz a movimentação) e de consistência (situação e localização do bem batem com a última movimentação).

**Verificação:** `npm test -- patrimonio` · **Dependências:** T22 · **Arquivos:** service, repository, route, controller, testes de patrimonio · **Tamanho:** M

### ✅ Checkpoint E — Patrimônio
- [ ] `npm test` verde. RF45–RF48 cobertos. Rotas documentadas.
- [ ] PR `feature/patrimonio` aberto e revisado.
- [ ] **Revisão humana antes de seguir.**

---

## Fase 7 — Dashboards (SPEC.md §7.10)

### T24: Helper de dashboard + dashboard de atendimentos (RF28)
**Descrição:** usar o helper de dashboard da S3 (Saulo), ou criar `utils/dashboard.js` se ele ainda não existir
(monta `{ periodo, atualizado_em, sem_dados, kpis, graficos, tabela }` e remove colunas pessoais para o
visualizador), e `GET /api/dashboard/atendimentos`, com filtros de período, unidade e projeto. A tela Institucional
espera "Atendimentos Recentes" por mês, que é o mesmo gráfico `por_mes`.

**Critérios de aceitação:**
- [ ] KPIs, gráficos e tabela da spec batem **exatamente** com fixtures conhecidas. `cancelado` fica fora dos totais.
- [ ] Período vazio → `sem_dados: true`, séries e linhas vazias.
- [ ] Para o visualizador, a tabela não tem a coluna beneficiário. Todos os perfis acessam.

**Verificação:** `npm test -- dashboard` · **Dependências:** T14 · **Arquivos:** `src/utils/dashboard.js`, `src/routes/dashboard.js`, controller, service e repository de dashboard de atendimentos, testes · **Tamanho:** M

### T25: Dashboard de frequência (RF28)
**Descrição:** `GET /api/dashboard/frequencia` como na SPEC-frequencia (D6 e D7 decididas): presenças, faltas,
justificadas, taxa (FR1), atividades com chamada, `taxa_por_mes`, `por_turno`, `taxa_por_projeto` e a tabela das
10 últimas **atividades** com % de presença e de falta. É o que a tela Vue de Frequência já desenha.

**Critérios de aceitação:**
- [ ] A taxa bate com o cálculo manual das fixtures. Mês sem registros fica fora da série.
- [ ] `por_turno`: atividade sem turno entra como `nao_informado`. Sem dados → `taxa_frequencia: null` (não 0) e `sem_dados: true`.
- [ ] A tabela por atividade não tem dado pessoal e é igual para todos os perfis.

**Verificação:** `npm test -- dashboard` · **Dependências:** T24, T17, migration 008 · **Arquivos:** service, repository, route e testes de dashboard · **Tamanho:** S

### T26: Dashboard de beneficiários
**Descrição:** `GET /api/dashboard/beneficiarios`, com total de ativos, atendidos no período, com frequência no período, faixa etária, atendidos por mês e últimos 10 atendidos (sem `novos_no_periodo` nem `por_projeto`, que dependem de P13 e P1).

**Critérios de aceitação:**
- [ ] Valores exatos com fixtures, incluindo faixa "sem data" e o filtro de unidade via atendimento.
- [ ] Período vazio: `total_ativos` continua preenchido (retrato atual), o resto vazio, `sem_dados: true`.
- [ ] Máscara de CPF e omissão de colunas para o visualizador.

**Verificação:** `npm test -- dashboard` · **Dependências:** T24, T12 · **Arquivos:** service, repository, route e testes de dashboard · **Tamanho:** S

### T27: Dashboard de patrimônio
**Descrição:** `GET /api/dashboard/patrimonio`, com KPIs de retrato atual (total, em uso, em manutenção, baixados), movimentações no período, gráficos por categoria, unidade, estado e mês, e as 10 últimas movimentações.

**Critérios de aceitação:**
- [ ] Os rótulos dos KPIs deixam claro o que é retrato atual e o que é do período (RNF14). Valores exatos com fixtures.
- [ ] Período sem movimentações: os KPIs de inventário continuam preenchidos, `movimentacoes_no_periodo: 0`, séries vazias.

**Verificação:** `npm test -- dashboard` · **Dependências:** T24, T23 · **Arquivos:** service, repository, route e testes de dashboard · **Tamanho:** S

### T28: Importação CSV nos módulos do George (apoio à S7)
**Descrição:** o plano do grupo pede que o George "apoie o Saulo na validação das linhas do CSV". Expor nos
services de `beneficiarios`, `atendimentos`, `frequencia`, `projetos` e `patrimonio` o contrato E3-c:
`validar(linha)` (devolve os erros de campo, sem gravar) e `criar(dados, usuario, { client })` (grava dentro da
transação do importador).

**Critérios de aceitação:**
- [ ] Uma linha importada passa exatamente pelas mesmas regras de uma linha digitada. Um teste prova que a mesma entrada inválida falha nos dois caminhos.
- [ ] Com `client` informado, o service **não** abre transação própria. Um rollback do importador desfaz tudo.
- [ ] O formato de CSV da frequência segue a decisão D8 (uma linha por beneficiário).

**Verificação:** `npm test -- importacao` (testes de contrato nos 5 services) · **Dependências:** E3, T13, T16, T19, T23 · **Arquivos:** os 5 services + `tests/unit/importacao-contrato.test.js` · **Tamanho:** M

### ✅ Checkpoint F — Conclusão
- [ ] Todos os critérios de sucesso da SPEC.md §12 e das cinco specs marcados.
- [ ] `npm run test:coverage` → ≥ 80% de linhas em `services/` e `utils/` dos módulos do George.
- [ ] Todas as rotas documentadas no README. Todos os PRs revisados e mesclados.
- [ ] **Revisão humana final.**

---

## Partes que esperam uma migration (E2)

As pendências foram aprovadas em 10/11. Estas partes só entram no código **depois** que a migration estiver na
`main`, para nenhum código apontar para coluna ou tabela que ainda não existe.

| Parte | Migration | Tarefa que absorve |
|---|---|---|
| Vínculo beneficiário ↔ projeto (rotas, filtro `projeto_id`, `projetos` no detalhe) | 006 (P1) | T13 ou tarefa extra `T13b` |
| Regra "beneficiário vinculado ao projeto" em atendimento (regra 3) e frequência (regra 4) | 006 (P1) | T14, T17 |
| `por_projeto` no dashboard de beneficiários e `beneficiarios_vinculados` no resumo do projeto | 006 (P1) | T26, T10 |
| `novos_no_periodo` | 007 (P13) | T26 |
| `atividade.data` obrigatória e `turno` (gráfico por turno) | 008 (P15, P17) | T8, T25 |
| Unidade `inativa` não recebe registros | 005 (P6) | todas as fatias que gravam `unidade_id` |
| Trocar o stub pelo `auth` real | 003, 004 + PR da I2 | — (feito pelo Isaac) |

---

## Grupo — tarefas conjuntas

### ✅ E1: Reunião de pendências e divergências
Feita em 10/11/2026: P1–P15 e P17 aprovadas, P16 adiada, D1–D12 aprovadas (SPEC.md §10, §11). As specs do Saulo e
do Isaac foram escritas pelo George a partir dessas decisões, e cada dono revisa as suas (S0, I0).
Ficaram em aberto: Q7 (quem implementa `base`), Q8 (e-mail), Q9 (front servido pela API) e a P18 (valores novos).

### E2: Migrations das pendências aprovadas
**Descrição:** uma migration por pendência, com a numeração abaixo, para que dois PRs nunca usem o mesmo número.
Cada uma é escrita pelo dono indicado e revisada por outra pessoa.

| Nº | Arquivo | Pendência | Dono | Antes de |
|---|---|---|---|---|
| 002 | `002_perfis_iniciais.sql` | Etapa 0 (I1) | Isaac | I2 |
| 003 | `003_usuario_status.sql` | P4 (expandir) | Isaac | I2, I3 |
| 004 | `004_sessao.sql` | P3 | Isaac | I2 |
| 005 | `005_unidade_status.sql` | P6 (expandir) | Saulo | S4 |
| 006 | `006_beneficiario_projeto.sql` | P1 | George | T13b, T14, T17 |
| 007 | `007_beneficiario_criado_em.sql` | P13 | George | T26 |
| 008 | `008_atividade_data_turno.sql` | P15, P17 | George | T8 |
| 009 | `009_visita_tipo_status.sql` | P7 | Isaac | I6 |
| 010 | `010_refeicao_campos.sql` | P8 | Isaac | I7 |
| 011 | `011_utilizacao_espaco_status.sql` | P9 + P18 (`cancelada`) | Saulo | S6 |
| 012 | `012_indices.sql` | P11 | George | dashboards (Etapa 4) |
| 013 | `013_checks_status.sql` | P12 | Saulo | depois de 003, 005, 009, 011 |
| 014 | `014_usuario_remove_ativo.sql` | P4 (contrair) | Isaac | depois da I3 mesclada |
| 015 | `015_unidade_remove_ativa.sql` | P6 (contrair) | Saulo | depois da S4 mesclada |

Também nesta etapa: **D1**, renomear `Docs/` para `docs/` (PR `docs/renomeia-pasta-docs`, George).

**Critérios de aceitação:**
- [ ] A tabela acima copiada para o `migrations/README.md`, e a tabela "Diferenças conhecidas" de lá atualizada.
- [ ] Cada migration roda limpa sobre a anterior em um banco novo, e o `globalSetup` dos testes (T1) aplica todas.
- [ ] As migrations "expandir" mantêm a coluna antiga funcionando até a "contrair" (014, 015).

**Verificação:** `npm test` do zero (banco de teste recriado com todas as migrations) · **Dependências:** E1 ✅, T1/S1 · **Tamanho:** S por migration

### E3: Contratos entre módulos
**Descrição:** os contratos estão escritos na SPEC.md (§7.2, §7.3, §7.6, §7.10, §7.11). Falta cada **fornecedor**
ter um teste do contrato:
- **(a) Resposta, erro e auth:** testes da T2 (ou S2) e da I2.
- **(b) Helper de dashboard:** teste da S3.
- **(c) Importação:** `validarImportacao` + `criar(..., { client })` em cada service de destino (T28 do George; S5 e
  S7 do Saulo; I6 e I7 do Isaac).
- **(d) Leituras entre módulos:** `GET /api/atividades/:id` e `GET /api/projetos` (T8, T6).

**Critérios de aceitação:**
- [ ] Cada contrato tem pelo menos um teste do lado de quem fornece.

**Dependências:** E1 ✅ · **Tamanho:** S

### E4: Ligar as telas à API (Etapa 5)
**Descrição:** trocar os dados fixos das telas pelas chamadas à API, como divide o plano do grupo: **Saulo** liga as
telas e testa o envio de CSV com arquivo válido e inválido; **Isaac** testa o que cada perfil pode ver e fazer, sessão
expirada e acesso negado; **George** testa os filtros de período e o caso sem dados (sem números inventados).
Inclui as mudanças de tela decididas: D8 (modelo de CSV de frequência), D9 (cadastro sem perfil e com nome), D10
(tabela de visitas), D11 (sem destinos Usuários e "Institucional").

**Critérios de aceitação:**
- [ ] Nenhuma tela usa mais os arrays fixos (`records`, `monthlyValues`, `periods`, tabelas com "Família Silva").
- [ ] Cada perfil vê só o que a matriz da SPEC.md §7.6 permite. Uma sessão expirada leva de volta ao login.
- [ ] Período sem dados mostra "sem dados para o período" (RNF16), e nunca 0% inventado.

**Verificação:** roteiro manual nas telas com um banco de exemplo · **Dependências:** I2, S7, S9, I8, T24–T27 · **Tamanho:** M por pessoa

### E5: Fluxo ponta a ponta com dados de exemplo
**Descrição:** o "pronto" da Etapa 5 do plano do grupo: login → dashboard → filtro → CSV funcionando do começo ao fim.

**Critérios de aceitação:**
- [ ] Um script de dados de exemplo (fictícios, sem dados reais, sem CPF real) popula todas as tabelas.
- [ ] Os três membros rodam o fluxo inteiro na própria máquina.

**Verificação:** roteiro manual executado por cada membro · **Dependências:** E4 · **Tamanho:** S

### E6: Revisão final do back-end
**Critérios de aceitação:**
- [ ] Os critérios de sucesso de todas as specs (SPEC.md §12 e as 15 specs de módulo) marcados. Todas as rotas documentadas no README.
- [ ] `npm test` verde do zero. Nenhum stub de auth em `src/`. Nenhum `.env` ou dado real commitado.

**Dependências:** E5 · **Tamanho:** — (revisão)

---

## Saulo

> Specs: [SPEC.md §7](../SPEC.md) (`base`), [SPEC-unidades](../SPEC-unidades.md), [SPEC-voluntarios](../SPEC-voluntarios.md),
> [SPEC-espacos](../SPEC-espacos.md), [SPEC-importacao-csv](../SPEC-importacao-csv.md), [SPEC-dashboard-geral](../SPEC-dashboard-geral.md).
> Escritas pelo George. O Saulo revisa na S0 e pode mudar o que quiser: o que vale é a versão revisada.

### S0: Revisar as specs do Saulo
**Critérios de aceitação:**
- [ ] As 5 specs lidas e ajustadas. As questões em aberto (UN, VO, ES, IM, DG) respondidas.
- [ ] Confirmados os valores da P18 que são dele (espaço, reserva `cancelada`, importação). A Q7 (quem implementa `base`) decidida com o George.

**Verificação:** PR `docs/specs-saulo` revisado pelo George ou pelo Isaac · **Dependências:** E1 ✅ · **Tamanho:** XS

### S1–S3: `base`
Mesmo conteúdo das **T1, T2 e T4** do George (seção Fase 1), mais o **helper de dashboard** (`utils/dashboard.js`,
SPEC.md §7.10) com um dashboard de exemplo que serve de modelo. Quem implementa é decidido na Q7. A outra pessoa revisa.

**Critérios de aceitação (além dos da T1, T2 e T4):**
- [ ] `utils/dashboard.js` monta `{ periodo, atualizado_em, sem_dados, kpis, graficos, tabela }`, aplica o período
      padrão (mês corrente) e remove as colunas pessoais para o visualizador a partir de uma lista declarada pelo módulo.
- [ ] `registrarAuditoria` (SPEC.md §7.8) com teste de rollback (Q5).

**Verificação:** `npm test -- dashboard-helper auditoria` · **Dependências:** T0 · **Tamanho:** M

### S4: Unidades — CRUD e status
**Descrição:** rotas da SPEC-unidades (sem o dashboard).

**Critérios de aceitação:**
- [ ] CRUD + `PATCH /status`, só admin escreve. Nome único → 409.
- [ ] Auditoria em toda escrita. `inativa` = excluir.
- [ ] `GET /api/unidades` pronto para os selects de todas as telas.

**Verificação:** `npm test -- unidades` · **Dependências:** S1–S3, migration 005 · **Tamanho:** M

### S5: Voluntários — cadastro e participações
**Descrição:** rotas da SPEC-voluntarios (sem o dashboard), mais o contrato de importação (`validarImportacao`, `criar` com `client`).

**Critérios de aceitação:**
- [ ] CRUD com CPF (regras e máscara do `utils/cpf.js` do George), situação, participações com as regras de data e horas.
- [ ] Filtros do RF43 isolados e combinados. Histórico (RF42) paginado.
- [ ] Varredura de CPF passando para os perfis não-admin. Visualizador → 403 na lista.

**Verificação:** `npm test -- voluntarios` · **Dependências:** T8 (atividades), T11 (`cpf.js`) · **Tamanho:** M

### S6: Espaços — cadastro e utilizações
**Descrição:** rotas da SPEC-espacos (sem o dashboard).

**Critérios de aceitação:**
- [ ] Cadastro com situação e tipo da P18. Reserva com checagem de conflito sob `FOR UPDATE`.
- [ ] Teste de concorrência: duas reservas iguais simultâneas → só uma entra.
- [ ] Operador só corrige ou cancela a própria reserva.

**Verificação:** `npm test -- espacos` · **Dependências:** S4, T5, migration 011 · **Tamanho:** M

### S7: Importação CSV
**Descrição:** SPEC-importacao-csv inteira: `utils/csv.js`, prévia, importação atômica, histórico.

**Critérios de aceitação:**
- [ ] `lerCsv` cobre `;`, `,`, tab, BOM, aspas e CRLF (testes unitários).
- [ ] Só as 8 tabelas da D11. Tudo ou nada. `importacao_csv` registrada no sucesso e na falha.
- [ ] Importa de verdade para pelo menos beneficiário, frequência (formato D8) e refeição, usando os services dos donos.

**Verificação:** `npm test -- importacao csv` · **Dependências:** T28, I6, I7, S5 (contratos de importação) · **Tamanho:** L (pode virar S7a prévia + S7b importação)

### S8: Dashboards Unidades, Voluntários e Espaços
**Critérios de aceitação:**
- [ ] Os três com valores exatos para as fixtures e `sem_dados` para um período vazio.
- [ ] Dashboard de Unidades com a tabela comparativa (RF17) e os KPIs da unidade escolhida.
- [ ] Nome de voluntário oculto para o visualizador.

**Verificação:** `npm test -- dashboard` · **Dependências:** S3, S4, S5, S6, migration 012 · **Tamanho:** M

### S9: Dashboards Início e Institucional
**Critérios de aceitação:**
- [ ] Os dois painéis da SPEC-dashboard-geral, com `valor_anterior`, `variacao_percentual` e `detalhe` no Início.
- [ ] **Teste de consistência:** os números batem com os dashboards dos módulos para o mesmo filtro.
- [ ] A tela Institucional troca todos os números fixos pelos da API.

**Verificação:** `npm test -- dashboard-geral` · **Dependências:** T24–T27, I8, S8 · **Tamanho:** M

---

## Isaac

> Specs: [SPEC-auth](../SPEC-auth.md), [SPEC-usuarios](../SPEC-usuarios.md), [SPEC-auditoria](../SPEC-auditoria.md),
> [SPEC-visitas](../SPEC-visitas.md), [SPEC-refeicoes](../SPEC-refeicoes.md).
> Escritas pelo George. O Isaac revisa na I0 e pode mudar o que quiser: o que vale é a versão revisada.

### I0: Revisar as specs do Isaac
**Critérios de aceitação:**
- [ ] As 5 specs lidas e ajustadas. As questões em aberto (AU, US, AD, VI, RE) respondidas.
- [ ] Confirmadas a biblioteca de sessão (AU1), a Q8 (e-mail da recuperação), a Q9 (front servido pela API) e os tipos de refeição (P18).

**Verificação:** PR `docs/specs-isaac` revisado pelo George ou pelo Saulo · **Dependências:** E1 ✅ · **Tamanho:** XS

### I1: Perfis iniciais e admin de teste (Etapa 0)
**Descrição:** migration 002 com os 4 perfis e um script que cria o primeiro admin.

**Critérios de aceitação:**
- [ ] `002_perfis_iniciais.sql` insere `admin`, `supervisor`, `operador`, `visualizador` (idempotente, `ON CONFLICT DO NOTHING`).
- [ ] `npm run criar-admin` lê `ADMIN_EMAIL` e `ADMIN_SENHA` do ambiente (novas no `.env.example`, sem valor real) e cria o admin com hash scrypt. **Nenhuma senha em SQL versionado.**

**Verificação:** rodar a migration e o script num banco novo, e entrar com esse admin depois da I2 · **Dependências:** T0 · **Arquivos:** `migrations/002_perfis_iniciais.sql`, `scripts/criar-admin.js`, `package.json`, `.env.example` · **Tamanho:** S

### I2: Login, sessão e permissões
**Descrição:** SPEC-auth inteira. **Apaga o stub da T3.**

**Critérios de aceitação:**
- [ ] Login, logout e sessão atual, com `scrypt`, `express-session` + `connect-pg-simple`, regenerate no login e limite de tentativas.
- [ ] Sessão expira por inatividade (teste). Usuário inativado perde o acesso na próxima requisição.
- [ ] O contrato da SPEC.md §7.6 sem mudança: os testes de todos os módulos já mesclados continuam verdes.

**Verificação:** `npm test` inteiro · **Dependências:** I1, S2, migrations 003 e 004 · **Tamanho:** M

### I3: Usuários — administração
**Descrição:** rotas `/api/usuarios`, `/api/perfis` e as da própria conta (SPEC-usuarios), sem o cadastro público e sem a recuperação.

**Critérios de aceitação:**
- [ ] Só admin administra. Regra do último admin. Auditoria em toda escrita.
- [ ] Própria conta: editar nome e trocar senha com a senha atual.
- [ ] Nenhuma resposta contém `senha_hash`.

**Verificação:** `npm test -- usuarios` · **Dependências:** I2 · **Tamanho:** M

### I4: Cadastro público e aprovação
**Critérios de aceitação:**
- [ ] `POST /api/auth/cadastro` sempre cria `pendente`/`visualizador`, mesmo com `perfil` no corpo (teste explícito, D9).
- [ ] `POST /api/usuarios/:id/aprovar` define o perfil e libera o login.
- [ ] Tela `cadastro.html` ajustada (sem escolha de perfil, com nome) no PR da E4.

**Verificação:** `npm test -- usuarios` · **Dependências:** I3 · **Tamanho:** S

### I5: Recuperação de senha
**Critérios de aceitação:**
- [ ] Token de 32 bytes, só o SHA-256 guardado, validade `RESET_TOKEN_EXPIRES_MINUTES`, uso único, pedidos anteriores invalidados.
- [ ] Resposta 202 igual para e-mail existente ou não. Link no log em desenvolvimento (Q8).
- [ ] Redefinir destrói as sessões abertas do usuário.

**Verificação:** `npm test -- recuperacao` · **Dependências:** I2 · **Tamanho:** S

### I6: Visitas — CRUD e status
**Descrição:** rotas da SPEC-visitas (sem o dashboard), mais o contrato de importação.

**Critérios de aceitação:**
- [ ] Regras de tipo, status, data × status e resultado. Operador conclui só a própria visita.
- [ ] Filtros do RF04. Auditoria na edição e na mudança de status.
- [ ] Visualizador → 403 na lista.

**Verificação:** `npm test -- visitas` · **Dependências:** S4, I2 (ou stub), migration 009 · **Tamanho:** M

### I7: Refeições — registro e correção
**Descrição:** rotas da SPEC-refeicoes (sem o dashboard), mais o contrato de importação.

**Critérios de aceitação:**
- [ ] Um registro por unidade, data e tipo (409). Data não futura. Quantidades válidas.
- [ ] Correção só por supervisor e admin, com auditoria.

**Verificação:** `npm test -- refeicoes` · **Dependências:** S4, migration 010 · **Tamanho:** S

### I8: Dashboards Visitas e Refeições
**Critérios de aceitação:**
- [ ] Visitas: total = realizadas + agendadas + canceladas, por mês, por tipo, tabela (D10). `visitado` oculto para o visualizador.
- [ ] Refeições: soma, média por dia (`null` sem registros), beneficiários atendidos, desperdício.
- [ ] Período vazio → `sem_dados`.

**Verificação:** `npm test -- dashboard` · **Dependências:** S3, I6, I7, migration 012 · **Tamanho:** M

### I9: Auditoria — tela "Histórico" (D12)
**Critérios de aceitação:**
- [ ] `GET /api/auditoria` e `/:id` com filtros, só admin e supervisor, sem rotas de escrita.
- [ ] `detalhes` inválido não quebra a lista. E-mail de `login_falhou` mascarado para o supervisor.

**Verificação:** `npm test -- auditoria` · **Dependências:** I2, S1–S3 (`registrarAuditoria`) · **Tamanho:** S

