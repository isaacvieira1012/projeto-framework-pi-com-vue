# Spec: `visitas`

> Módulo do mapa em [SPEC.md](SPEC.md) · dono: **Isaac** · depende de: `unidades` (e `base`, `auth`)
> Herda stack, comandos, estrutura, estilo, testes e limites do [SPEC.md](SPEC.md) §3–§9.
> Branch: `feature/visitas` · CRUD na Etapa 3, dashboard na Etapa 4
> Escrita pelo George em 10/11/2026 a partir dos requisitos e da tela `frontend/visitas.html`. **O Isaac revisa antes do código (I0).**

## Objetivo

Registrar as visitas feitas pela ONG (a famílias, instituições e locais), seus resultados, e mostrar o painel de visitas.

Requisitos: **RF01** cadastrar (data, responsável, visitado, finalidade), **RF02** registrar observações e
resultados, **RF03** consultar, **RF04** filtrar por período, responsável e outros critérios, **RF05** editar
conforme permissão, **RF06** quantidade de visitas no período.

## Tabelas

`visita` (com `tipo` e `status`, P7). Leitura de `unidade` e `usuario`.

## Rotas

| Método | Caminho | Perfis | Descrição |
|---|---|---|---|
| GET | `/api/visitas` | admin, supervisor, operador | Lista paginada. Filtros: `data_inicio`/`data_fim`, `responsavel_id`, `unidade_id`, `tipo`, `status`, `visitado` (contém). Ordenação: `data` desc |
| GET | `/api/visitas/:id` | admin, supervisor, operador | Detalhe + `correcoes` (de `log_auditoria`) |
| POST | `/api/visitas` | admin, supervisor, operador | Agenda ou registra uma visita |
| PUT | `/api/visitas/:id` | admin, supervisor | Edição (RF05). Grava `log_auditoria` `corrigir` |
| PATCH | `/api/visitas/:id/status` | admin, supervisor; operador só na **própria** visita | `{ "status", "resultado", "observacoes" }`: concluir (`realizada`) ou cancelar (RF02) |
| GET | `/api/dashboard/visitas` | todos | Dashboard (abaixo) |

**Corpo de `POST`:**
```json
{ "unidade_id": 1, "data": "2026-11-12", "tipo": "domiciliar", "visitado": "Família Silva",
  "finalidade": "Acompanhamento", "observacoes": "...", "status": "agendada" }
```
`responsavel_id` = `req.usuario.id`. Supervisor e admin podem informar outro usuário ativo.

## Regras

1. Obrigatórios: `unidade_id` (status ≠ `inativa`), `data`, `tipo`, `visitado` (≤ 150), `finalidade` (≤ 255).
2. `tipo` ∈ `domiciliar`, `institucional`, `tecnica` (P7, D10). `status` ∈ `agendada`, `realizada`, `cancelada`.
3. `realizada` exige `data ≤ hoje`. Visita com data futura só pode ser `agendada`.
4. `resultado` (TEXT) só é aceito quando o status é `realizada`.
5. Transições: `agendada → realizada | cancelada`. `realizada` e `cancelada` são finais (admin pode reabrir com `motivo`).
6. O operador só muda o status de visita em que é o `responsavel_id` → 403 nas dos outros.
7. Toda edição e mudança de status grava `log_auditoria` na mesma transação.
8. `visitado` é tratado como dado pessoal (pode ser uma família): o visualizador não acessa a lista nem o detalhe,
   e a coluna some da tabela do dashboard para ele (SPEC.md §7.6, nota ¹).

## Dashboard `GET /api/dashboard/visitas` (RF06, tela Visitas)

| Tipo | Chave | Cálculo |
|---|---|---|
| KPI | `total_visitas` | todas as visitas com `data` no período (a tela soma realizadas + agendadas + canceladas) |
| KPI | `realizadas` / `agendadas` / `canceladas` | contagem por `status` |
| Gráfico | `por_mes` | total por mês, tipo `barra` |
| Gráfico | `por_tipo` | percentual por `tipo`, tipo `pizza` |
| Tabela | 10 mais recentes | `visitado`, `responsavel`, `data`, `status` (D10: data única) |

## Importação CSV (contrato SPEC.md §7.11)

Colunas: `unidade` (nome) ou `unidade_id`, `data`, `tipo`, `visitado`, `finalidade`, `observacoes`, `resultado`,
`status`. O responsável é quem importa. `validarImportacao` aplica as regras 1–4.

## Testes

- Unitários: regras 2–5 (combinações de data × status, resultado só em realizada, transições).
- Integração: CRUD + 401/403; operador concluindo a visita de outra pessoa → 403; visita futura `realizada` → 400; auditoria na edição; filtros de RF04 combinados; dashboard com fixtures (total = soma dos três status) e período vazio; visualizador sem a coluna `visitado`.

## Critérios de sucesso

- [ ] RF01–RF06 cobertos por testes de integração.
- [ ] A tela de Visitas consegue trocar todos os números fixos pelos do dashboard.

## Questões em aberto (para o Isaac)

| # | Questão | Proposta |
|---|---|---|
| VI1 | `visitado` é dado pessoal (esconder do visualizador)? | Sim |
| VI2 | O operador conclui só as próprias visitas? | Sim |
