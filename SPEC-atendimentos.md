# Spec: `atendimentos`

> Módulo do mapa em [SPEC.md](SPEC.md) · dono: George · depende de: `beneficiarios` (e `projetos`, `unidades`, `base`, `auth`)
> Herda stack, comandos, estrutura, estilo, testes e limites do [SPEC.md](SPEC.md) §3–§9.
> Branch: `feature/atendimentos` · CRUD na Etapa 2, dashboard na Etapa 4

## Objetivo

Registrar cada atendimento prestado a um beneficiário, permitir correções rastreáveis e mostrar os indicadores
de atendimento.

Requisitos: **RF24** registrar (data, projeto ou serviço, tipo, responsável, situação), **RF26** consultar por
beneficiário, período e projeto, **RF28** indicadores, **RF29** corrigir mantendo quem alterou.
**RF30** (relatórios) fica no módulo `relatorios`, fora desta rodada (P5-b).

## Tabelas

`atendimento` (o campo de status chama-se `situacao`, veja D3), `log_auditoria` (P2) e leitura de
`beneficiario_projeto` (P1, regra 3).

**Consumidores deste módulo:** `dashboard-geral` (a tela Institucional mostra o total de atendimentos e os
atendimentos por mês) e `importacao-csv`.

## Rotas

| Método | Caminho | Perfis | Descrição |
|---|---|---|---|
| GET | `/api/atendimentos` | admin, supervisor, operador | Lista paginada com nome do beneficiário (CPF mascarado conforme o perfil), projeto, unidade e responsável. Filtros: `beneficiario_id`, `projeto_id`, `unidade_id`, `responsavel_id`, `tipo`, `situacao`, `data_inicio`/`data_fim`. Ordenação: `data` desc |
| GET | `/api/atendimentos/:id` | admin, supervisor, operador | Detalhe + `correcoes`: lista de `log_auditoria` deste atendimento (quem, quando, antes e depois) |
| POST | `/api/atendimentos` | admin, supervisor, operador | Registra |
| PUT | `/api/atendimentos/:id` | admin, supervisor | **Correção (RF29).** Grava `log_auditoria` na mesma transação |
| PATCH | `/api/atendimentos/:id/status` | admin, supervisor | `{ "situacao": "...", "motivo": "..." }`. Grava `log_auditoria` (acao `alterar_status`). "Inativar" = `cancelado` |
| GET | `/api/dashboard/atendimentos` | todos | Dashboard (abaixo) |

**Corpo de `POST/PUT`:**
```json
{ "beneficiario_id": 7, "projeto_id": 3, "unidade_id": 1, "data": "2026-11-08",
  "tipo": "psicologico", "situacao": "concluido", "observacoes": "..." }
```
`responsavel_id` **não** vem do corpo: no POST é `req.usuario.id`. Supervisor e admin podem informar outro
`responsavel_id` (um usuário ativo) para registrar no nome de outra pessoa da equipe. Para o operador o campo é ignorado.

## Regras

1. Obrigatórios: `beneficiario_id`, `unidade_id`, `data`, `tipo`, `situacao`. `projeto_id` é opcional (RF24 diz
   "projeto **ou serviço**": sem projeto = serviço avulso).
2. O beneficiário precisa existir e estar **ativo** (→ 409 se estiver inativo). A unidade precisa existir.
   O projeto, se vier, precisa existir e estar `pendente` ou `em_andamento`.
3. Se `projeto_id` vier, o beneficiário precisa estar vinculado ao projeto na `data` (P1) → 409 caso contrário.
   A regra entra quando a migration da P1 estiver na `main`.
4. `situacao` ∈ `pendente`, `em_andamento`, `concluido`, `cancelado`. `concluido` exige `data ≤ hoje`.
   Atendimento futuro só pode ser `pendente`.
5. `tipo` ∈ `social`, `psicologico`, `pedagogico`, `saude`, `juridico`, `outro` (lista fechada da P10, também
   no CONTRIBUTING). `observacoes` sem limite (TEXT), com corte defensivo em 5000 caracteres.
6. **Correção (RF29):** o PUT lê o registro com `SELECT ... FOR UPDATE`, aplica, e grava `log_auditoria`
   `{ acao: 'corrigir', entidade: 'atendimento', entidade_id, usuario_id: req.usuario.id, detalhes: { antes, depois } }`
   só com os campos alterados. Um PUT sem mudanças → 200 sem log. Atendimento `cancelado` não é corrigido (→ 409),
   a não ser por admin.
7. Transições de `situacao` (PATCH): `pendente → em_andamento | concluido | cancelado`;
   `em_andamento → concluido | cancelado`; `concluido` e `cancelado` são finais (admin pode reabrir com `motivo`).

## Dashboard `GET /api/dashboard/atendimentos` (RF28)

Filtros: período, `unidade_id` e `projeto_id` (RF28 diz "período e projeto selecionados").

| Tipo | Chave | Cálculo |
|---|---|---|
| KPI | `total_atendimentos` | `COUNT(*)` no período, sem contar `cancelado` |
| KPI | `beneficiarios_atendidos` | `COUNT(DISTINCT beneficiario_id)` no mesmo recorte |
| KPI | `concluidos` | `situacao = 'concluido'` |
| KPI | `pendentes` | `situacao IN ('pendente','em_andamento')` |
| Gráfico | `por_mes` | total por mês |
| Gráfico | `por_tipo` | total por `tipo` |
| Gráfico | `por_projeto` | total por projeto (sem projeto = "Serviço avulso") |
| Tabela | últimos 10 | data, beneficiário (com máscara), tipo, projeto, situação, responsável. Para o visualizador, sem a coluna beneficiário (SPEC.md §7.6, nota ¹) |

## Importação CSV (contrato SPEC.md §7.11)

Colunas aceitas: `beneficiario_id` ou `beneficiario_cpf`, `projeto_codigo` ou `projeto_id` (opcional), `unidade`
(nome) ou `unidade_id`, `data`, `tipo`, `situacao`, `observacoes`. O responsável é sempre quem importa. O service
expõe `validarImportacao` (regras 1–5) e `criar(dados, usuario, { client })`.

## RF30 — Relatórios

Vai para o módulo `relatorios`, fora desta rodada (P5-b). Até lá, a lista com filtros (`GET /api/atendimentos`) é a
fonte dos dados.

## Testes

- Unitários: validação, transições, regra de data futura × situação, diff de antes e depois.
- Integração: CRUD + 401/403 (operador recebe 403 no PUT); beneficiário inativo → 409; o `responsavel_id` enviado pelo operador é ignorado; a correção gera **uma** linha em `log_auditoria` com antes e depois corretos; falha forçada no log desfaz a correção; filtros de RF26 combinados; dashboard com fixtures, filtro por projeto e período vazio.

## Critérios de sucesso

- [ ] RF24, RF26 e RF29 cobertos por testes de integração.
- [ ] Toda correção e mudança de situação aparece em `correcoes` no detalhe, com usuário e data-hora.
- [ ] O dashboard bate com as fixtures e devolve `sem_dados: true` para um período vazio.
- [ ] Nenhum CPF sem máscara para não-admin (mesma varredura de `beneficiarios`).

## Decisões

| # | Decisão | Quando |
|---|---|---|
| AT1 | Tipos de atendimento: a lista da regra 5 (P10) | 10/11 |
| AT2 | O operador não corrige atendimento, nem o próprio. Só supervisor e admin corrigem (RF29 fala em "usuários autorizados"). O visualizador não acessa lista nem detalhe. Matriz em SPEC.md §7.6 | 08/11 |
| AT3 | `cancelado` não entra no total do dashboard | 10/11 |

Nenhuma questão em aberto.
