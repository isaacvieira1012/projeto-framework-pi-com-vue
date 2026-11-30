# Spec: `espacos`

> Módulo do mapa em [SPEC.md](SPEC.md) · dono: **Saulo** · depende de: `unidades`, `projetos` (e `base`, `auth`)
> Herda stack, comandos, estrutura, estilo, testes e limites do [SPEC.md](SPEC.md) §3–§9.
> Branch: `feature/espacos` · CRUD e reservas na Etapa 3, dashboard na Etapa 4
> Escrita pelo George em 10/11/2026 a partir dos requisitos e do plano do grupo. **O Saulo revisa antes do código (S0).**

## Objetivo

Cadastrar os espaços físicos de cada unidade e registrar o uso deles (reservas e utilizações), sem conflito de
horário, e mostrar os indicadores de uso.

Requisitos: **RF49** cadastrar espaços (nome, tipo, unidade, capacidade, descrição, situação), **RF50** registrar
utilização (data, horário, atividade ou projeto, responsável, participantes), **RNF19** organização por categoria,
localização, situação e unidade.

## Tabelas

`espaco`, `utilizacao_espaco` (com `status`, P9 + P18). Leitura de `unidade`, `projeto`, `usuario`.
O `patrimonio` (George) lê `espaco` para a localização dos bens.

## Rotas

| Método | Caminho | Perfis | Descrição |
|---|---|---|---|
| GET | `/api/espacos` | todos | Lista paginada. Filtros: `unidade_id`, `tipo`, `situacao`, `nome`, `capacidade_minima` |
| GET | `/api/espacos/:id` | todos | Detalhe + próximas 5 reservas |
| POST | `/api/espacos` | admin, supervisor | Cadastra (situação inicial `disponivel`) |
| PUT | `/api/espacos/:id` | admin, supervisor | Edita (não muda `unidade_id` se o espaço tiver bens ou utilizações) |
| PATCH | `/api/espacos/:id/status` | admin, supervisor | `{ "situacao": "disponivel" \| "em_manutencao" \| "inativo" }` |
| GET | `/api/espacos/:id/utilizacoes` | todos | Agenda do espaço. Filtros `data_inicio`/`data_fim`, `status` |
| POST | `/api/espacos/:id/utilizacoes` | admin, supervisor, operador | Reserva ou registra uso (RF50) |
| PUT | `/api/espacos/utilizacoes/:utilizacaoId` | admin, supervisor; operador na própria | Corrige horário, participantes, atividade |
| PATCH | `/api/espacos/utilizacoes/:utilizacaoId/status` | admin, supervisor; operador na própria | `realizada` (com `qtd_participantes`) ou `cancelada` |
| GET | `/api/dashboard/espacos` | todos | Dashboard (abaixo) |

**Corpo da utilização:**
```json
{ "data": "2026-11-20", "hora_inicio": "14:00", "hora_fim": "16:00", "projeto_id": 3,
  "atividade": "Oficina de leitura", "qtd_participantes": 25 }
```
`responsavel_id` = `req.usuario.id` (supervisor e admin podem informar outro usuário ativo).

## Regras

1. Espaço: `nome` (≤ 100, único por unidade → 409), `tipo` ∈ `sala`, `auditorio`, `quadra`, `cozinha`,
   `refeitorio`, `outro` (P18), `unidade_id` (status ≠ `inativa`), `situacao` ∈ `disponivel`, `em_manutencao`,
   `inativo` (P18). `capacidade` inteiro > 0, opcional. `descricao` ≤ 255.
2. Utilização: `data`, `hora_inicio` e `hora_fim` obrigatórios (o banco aceita `hora_fim` nula, mas sem ela não
   dá para checar conflito). `hora_fim` > `hora_inicio`.
   `projeto_id` opcional (se vier, o projeto não pode estar `cancelado`). `atividade` ≤ 150.
   `qtd_participantes` inteiro ≥ 0 e ≤ `capacidade` (quando o espaço tiver capacidade).
3. Só espaço `disponivel` (e unidade com status `ativa`) recebe **nova** reserva → 409.
4. **Conflito de horário:** duas utilizações `confirmada`/`realizada` do mesmo espaço no mesmo dia não podem se
   sobrepor (`inicio_a < fim_b AND inicio_b < fim_a`) → 409, informando a reserva em conflito. A checagem e a
   inserção rodam na mesma transação, com `SELECT ... FOR UPDATE` na linha do espaço, para duas reservas simultâneas
   não passarem juntas.
5. `status` da utilização ∈ `confirmada`, `realizada`, `cancelada` (P9 + P18). `realizada` exige `data ≤ hoje`.
   `cancelada` libera o horário. `realizada` e `cancelada` são finais.
6. O operador só corrige ou cancela a utilização em que é o responsável.
7. Edição, mudança de status e correção gravam `log_auditoria`.

## Dashboard `GET /api/dashboard/espacos` (RF13, RNF19)

| Tipo | Chave | Cálculo |
|---|---|---|
| KPI | `espacos_disponiveis` / `em_manutencao` | retrato atual por `situacao` |
| KPI | `utilizacoes_no_periodo` | `confirmada` + `realizada` no período |
| KPI | `horas_de_uso` | soma de `hora_fim − hora_inicio` das `realizada` |
| KPI | `participantes` | `SUM(qtd_participantes)` das `realizada` |
| Gráfico | `uso_por_espaco` | horas por espaço |
| Gráfico | `uso_por_mes` | utilizações por mês |
| Gráfico | `por_tipo` | utilizações por tipo de espaço |
| Tabela | próximas 10 reservas `confirmada` a partir de hoje | data, horário, espaço, unidade, atividade ou projeto, responsável |

Taxa de ocupação **não** entra: não existe um horário de funcionamento cadastrado para servir de denominador, e
inventar um iria contra o RNF16.

## Testes

- Unitários: sobreposição de horário (encostado não conflita: 14–16 e 16–18), capacidade, transições.
- Integração: CRUD + 401/403; reserva sobreposta → 409; **concorrência**: duas reservas iguais disparadas juntas → só uma entra; cancelada libera o horário; espaço em manutenção → 409; operador cancelando reserva de outra pessoa → 403; dashboard com fixtures e período vazio.

## Critérios de sucesso

- [ ] RF49 e RF50 cobertos por testes de integração.
- [ ] Nunca existem duas reservas ativas sobrepostas no mesmo espaço (teste de concorrência).

## Questões em aberto (para o Saulo)

| # | Questão | Proposta |
|---|---|---|
| ES1 | Incluir `cancelada` nos status de utilização (P18)? | Sim (sem ela, não há como desfazer uma reserva) |
| ES2 | Valores de situação e tipo de espaço (P18) | Os da regra 1 |
