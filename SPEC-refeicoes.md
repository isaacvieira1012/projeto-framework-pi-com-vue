# Spec: `refeicoes`

> Módulo do mapa em [SPEC.md](SPEC.md) · dono: **Isaac** · depende de: `unidades` (e `base`, `auth`)
> Herda stack, comandos, estrutura, estilo, testes e limites do [SPEC.md](SPEC.md) §3–§9.
> Branch: `feature/refeicoes` · CRUD na Etapa 3, dashboard na Etapa 4
> Escrita pelo George em 10/11/2026 a partir dos requisitos e do plano do grupo. **O Isaac revisa antes do código (I0).**

## Objetivo

Registrar as refeições servidas em cada unidade, com quantidade, beneficiários atendidos e desperdício, e mostrar
o painel de refeições.

Requisitos: **RF07** registrar (data, tipo, quantidade, responsável), **RF08** consultar, **RF09** filtrar por
período e tipo, **RF10** corrigir conforme permissão, **RF11** quantidade de refeições no período.

## Tabelas

`refeicao` (com `beneficiarios_atendidos` e `desperdicio_kg`, P8). Leitura de `unidade` e `usuario`.

## Rotas

| Método | Caminho | Perfis | Descrição |
|---|---|---|---|
| GET | `/api/refeicoes` | todos | Lista paginada. Filtros: `data_inicio`/`data_fim`, `unidade_id`, `tipo_refeicao`, `responsavel_id`. Ordenação: `data` desc |
| GET | `/api/refeicoes/:id` | todos | Detalhe + `correcoes` |
| POST | `/api/refeicoes` | admin, supervisor, operador | Registra |
| PUT | `/api/refeicoes/:id` | admin, supervisor | Correção (RF10). Grava `log_auditoria` `corrigir` |
| GET | `/api/dashboard/refeicoes` | todos | Dashboard (abaixo) |

Não há `PATCH /:id/status`: refeição não tem status. Um registro errado é corrigido (PUT), não apagado. Desvio intencional do padrão.

**Corpo de `POST`:**
```json
{ "unidade_id": 1, "data": "2026-11-10", "tipo_refeicao": "almoco",
  "quantidade_servida": 120, "beneficiarios_atendidos": 95, "desperdicio_kg": 3.5 }
```

## Regras

1. Obrigatórios: `unidade_id` (status ≠ `inativa`), `data` (≤ hoje), `tipo_refeicao`, `quantidade_servida`.
2. `tipo_refeicao` ∈ `cafe_da_manha`, `almoco`, `lanche`, `jantar` (P18).
3. `quantidade_servida` inteiro > 0. `beneficiarios_atendidos` inteiro ≥ 0, opcional. `desperdicio_kg` ≥ 0 com até
   2 casas, opcional.
4. Um registro por (unidade, data, tipo de refeição): repetido → 409 "Refeição já registrada; corrija o registro
   existente". A regra fica no service, e a P12 pode virar uma constraint depois.
5. `responsavel_id` = `req.usuario.id` (supervisor e admin podem informar outro usuário ativo).
6. Correção grava `log_auditoria` com antes e depois.

## Dashboard `GET /api/dashboard/refeicoes` (RF11)

| Tipo | Chave | Cálculo |
|---|---|---|
| KPI | `refeicoes_servidas` | `SUM(quantidade_servida)` |
| KPI | `media_por_dia` | soma ÷ dias com registro no período (`null` sem registros) |
| KPI | `beneficiarios_atendidos` | `SUM(beneficiarios_atendidos)` (registros sem o campo ficam fora; rótulo deixa isso claro) |
| KPI | `desperdicio_kg` | `SUM(desperdicio_kg)`, `unidade_medida: "kg"` |
| Gráfico | `por_mes` | soma por mês |
| Gráfico | `por_tipo` | soma por `tipo_refeicao`, tipo `pizza` |
| Tabela | 10 mais recentes | data, unidade, tipo, quantidade, beneficiários atendidos, desperdício |

## Importação CSV (contrato SPEC.md §7.11)

Colunas: `unidade` (nome) ou `unidade_id`, `data`, `tipo_refeicao`, `quantidade_servida`,
`beneficiarios_atendidos`, `desperdicio_kg`. Uma linha repetida (regra 4) é erro da linha.

## Testes

- Unitários: regras 1–4, cálculo da média com e sem registros.
- Integração: CRUD + 401/403 (operador no PUT → 403); repetido → 409; data futura → 400; auditoria na correção; filtros de RF09; dashboard com fixtures e período vazio (`media_por_dia: null`).

## Critérios de sucesso

- [ ] RF07–RF11 cobertos por testes de integração.
- [ ] Nenhuma refeição duplicada para a mesma unidade, data e tipo.

## Questões em aberto (para o Isaac)

| # | Questão | Proposta |
|---|---|---|
| RE1 | Tipos de refeição (P18) | `cafe_da_manha`, `almoco`, `lanche`, `jantar` |
| RE2 | Um registro por unidade, data e tipo? | Sim |
