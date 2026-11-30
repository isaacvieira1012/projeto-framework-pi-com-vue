# Spec: `projetos`

> Módulo do mapa em [SPEC.md](SPEC.md) · dono: George · depende de: `unidades`, `usuarios` (e `base`, `auth`)
> Herda stack, comandos, estrutura, estilo, testes e limites do [SPEC.md](SPEC.md) §3–§9.
> Branch: `feature/projetos` · Etapa 1 do plano

## Objetivo

Cadastrar e acompanhar os projetos da ONG e suas atividades (encontros). As atividades são a base de `frequencia`
e de `voluntarios`. Por isso este módulo é o primeiro do George e bloqueia o Saulo (voluntários e espaços).

Requisitos: **RF19** cadastrar, **RF20** consultar com quantidades e situações, **RF21** acompanhar resultados e
andamento, **RF22** histórico de alterações, **RF23** filtrar por nome, código, responsável, período e situação.

Fora do escopo: dashboard próprio (o plano não prevê; os números de projetos aparecem em `dashboard-geral`) e
indicadores e relatórios (P5).

## Tabelas

`projeto`, `atividade` (com `data NOT NULL`, P15, e `turno`, P17), `categoria`, `projeto_categoria`,
`historico_projeto`. Leitura de `beneficiario_projeto` (P1) no resumo. Pendências aprovadas, aplicadas quando as
migrations estiverem na `main` (E2).

**Consumidores deste módulo:** `frequencia` e `voluntarios` (`GET /api/atividades/:id`), `espacos` (projeto da
reserva) e `dashboard-geral` (a tela Institucional lista os projetos `em_andamento` e a distribuição por categoria).

## Rotas

| Método | Caminho | Perfis | Descrição |
|---|---|---|---|
| GET | `/api/projetos` | todos | Lista paginada. Filtros: `nome` (contém, sem diferenciar maiúsculas), `codigo` (exato), `responsavel_id`, `unidade_id`, `status`, `categoria_id`, `data_inicio`/`data_fim` (projetos cujo intervalo **se sobrepõe** ao período). Ordenação: `ordenar=nome\|data_inicio\|codigo` (padrão `data_inicio` desc) |
| GET | `/api/projetos/:id` | todos | Detalhe + `categorias` + `resumo` (abaixo) |
| POST | `/api/projetos` | admin, supervisor | Cria o projeto (status inicial `pendente`, a não ser que venha outro valor válido) e grava a primeira linha do histórico |
| PUT | `/api/projetos/:id` | admin, supervisor | Edita os campos e as categorias. Grava o histórico com o que mudou |
| PATCH | `/api/projetos/:id/status` | admin, supervisor | `{ "status": "...", "motivo": "..." }`. Grava o histórico. "Inativar" = `cancelado` |
| GET | `/api/projetos/:id/historico` | todos | `historico_projeto` paginado, do mais recente para o mais antigo, com o nome do usuário |
| GET | `/api/projetos/:id/atividades` | todos | Atividades do projeto. Filtros `data_inicio`/`data_fim`, `concluida` |
| POST | `/api/projetos/:id/atividades` | admin, supervisor, operador | Cria uma atividade |
| GET | `/api/atividades/:id` | todos | Detalhe da atividade (usado por `frequencia` e `voluntarios`) |
| PUT | `/api/atividades/:id` | admin, supervisor, operador | Edita nome e data |
| PATCH | `/api/atividades/:id/status` | admin, supervisor, operador | `{ "concluida": true\|false }` |
| GET | `/api/categorias` | todos | Lista as categorias |
| POST | `/api/categorias` | admin | Cria uma categoria (`nome` único) |

**Corpo de `POST/PUT /api/projetos`:**
```json
{ "codigo": "PRJ-2026-01", "nome": "Reforço escolar", "descricao": "...", "objetivos": "...",
  "unidade_id": 1, "responsavel_id": 4, "data_inicio": "2026-03-01", "data_fim": "2026-12-15",
  "status": "em_andamento", "categoria_ids": [2, 5] }
```

**`resumo` no detalhe (RF20/RF21), calculado no banco:**
```json
{ "total_atividades": 24, "atividades_concluidas": 18, "percentual_concluido": 75.0,
  "total_atendimentos": 112, "beneficiarios_atendidos": 37, "taxa_frequencia": 0.83 }
```
`percentual_concluido` e `taxa_frequencia` valem `null` quando não há atividades ou registros (RNF16).
`beneficiarios_vinculados` (vínculos ativos hoje, P1) entra quando a migration da P1 estiver na `main`.

## Regras

1. Obrigatórios: `codigo`, `nome`, `unidade_id`, `responsavel_id`, `data_inicio`. Tamanhos: `codigo` ≤ 30, `nome` ≤ 150.
2. `codigo` é único → 409 se repetido. Não diferencia maiúsculas: é guardado em maiúsculas e sem espaços nas pontas.
3. `data_fim`, quando informada, precisa ser ≥ `data_inicio`.
4. `status` ∈ `pendente`, `em_andamento`, `concluido`, `cancelado`.
5. `unidade_id` precisa existir e ter status ≠ `inativa` (P6). `responsavel_id` precisa ser um usuário ativo.
6. `categoria_ids` precisam existir. No PUT a lista **substitui** as categorias atuais. Na mesma transação.
7. Transições de status permitidas: `pendente → em_andamento | cancelado`; `em_andamento → concluido | cancelado`;
   `concluido` e `cancelado` são finais, exceto para admin, que pode reabrir para `em_andamento` (com `motivo`
   obrigatório). Transição inválida → 400.
8. Para passar para `concluido`, `data_fim` precisa estar preenchida (se não estiver, recebe a data de hoje).
9. **Histórico (RF22):** todo POST, PUT e PATCH grava `historico_projeto` na mesma transação, com
   `usuario_id = req.usuario.id` e `descricao` legível com o que mudou (por exemplo
   `"status: em_andamento → concluido; data_fim: — → 2026-11-08"`), cortada em 255 caracteres.
   Um PUT que não muda nada não grava histórico e devolve 200.
10. **Atividade:** `nome` (≤ 150) e `data` obrigatórios. `data` fica dentro de
    `[projeto.data_inicio, projeto.data_fim]`. `turno` é opcional, ∈ `manha`, `tarde`, `noite` (P17). Não é
    possível criar atividade em projeto `concluido` ou `cancelado` (→ 409).
11. Atividade com frequência ou participação de voluntário não muda de projeto (o campo `projeto_id` não é editável).

## Importação CSV (contrato SPEC.md §7.11)

Colunas aceitas: `codigo`, `nome`, `descricao`, `objetivos`, `unidade` (nome da unidade) ou `unidade_id`,
`responsavel_email` ou `responsavel_id`, `data_inicio`, `data_fim`, `status`. Categorias não entram pelo CSV. O
service expõe `validarImportacao` (regras 1–5) e `criar(dados, usuario, { client })`, que também grava a primeira
linha do histórico na transação do importador.

## Testes

- Unitários: validação de campos, matriz de transições, montagem da descrição do histórico, cálculo do `resumo` com zero atividades (→ `null`).
- Integração: CRUD + 401/403 por perfil; código duplicado → 409; `data_fim < data_inicio` → 400; o filtro de período por sobreposição (projeto que começa antes e termina dentro do período aparece); PUT com categorias substitui as anteriores; falha forçada no histórico desfaz a alteração; atividade fora do intervalo do projeto → 400.

## Critérios de sucesso

- [ ] Todas as rotas da tabela respondem conforme a spec, com testes de integração passando.
- [ ] Os filtros de RF23 funcionam isolados e combinados (um teste com os cinco juntos).
- [ ] Toda alteração gera exatamente uma linha de `historico_projeto`, e uma alteração vazia não gera nenhuma.
- [ ] `resumo` bate com os dados de fixture e devolve `null` nas taxas sem denominador.
- [ ] `GET /api/atividades/:id` está disponível antes do Saulo começar `voluntarios`.

## Decisões

| # | Decisão | Quando |
|---|---|---|
| PJ1 | O operador cria, edita e conclui atividades (é quem conduz o encontro). Matriz em SPEC.md §7.6 | 08/11 |
| PJ2 | Só o admin reabre um projeto `concluido` ou `cancelado`, e com `motivo` obrigatório | 08/11 |
| PJ3 | O `codigo` do projeto é digitado (o banco não tem sequência para isso) | 10/11 |
| PJ4 | `/api/atividades` e `/api/categorias` aprovadas como exceção à regra `/api/<module-id>`, porque `frequencia` e `voluntarios` acessam a atividade só pelo id | 08/11 |

Nenhuma questão em aberto.
