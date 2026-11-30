# Spec: `unidades`

> Módulo do mapa em [SPEC.md](SPEC.md) · dono: **Saulo** · depende de: `auth` (e `base`)
> Herda stack, comandos, estrutura, estilo, testes e limites do [SPEC.md](SPEC.md) §3–§9.
> Branch: `feature/unidades` · CRUD na Etapa 1, dashboard na Etapa 4
> Escrita pelo George em 10/11/2026 a partir dos requisitos e do plano do grupo. **O Saulo revisa antes do código (S0).**

## Objetivo

Manter o cadastro das unidades da SESFA (todos os outros registros pertencem a uma unidade) e mostrar os
indicadores de cada unidade ao longo do período.

Requisitos: **RF31** consultar indicadores por unidade, **RF32** acompanhar resultados de uma unidade no período,
**RF33** selecionar unidade, **RF34** selecionar período. Pela P5-a, esses RF são atendidos pelo dashboard,
calculado na hora; as tabelas `indicador` e `resultado_indicador` ficam sem uso.

## Tabelas

`unidade` (com `status`, P6). O dashboard lê `atendimento`, `frequencia`, `atividade`, `projeto`, `refeicao`,
`visita`, `participacao_voluntario`, `patrimonio`, `utilizacao_espaco` e `espaco` (só leitura, depende do esquema).

## Rotas

| Método | Caminho | Perfis | Descrição |
|---|---|---|---|
| GET | `/api/unidades` | todos | Lista paginada. Filtros: `nome` (contém), `status` (padrão: todas menos `inativa`). Usada nos selects de todas as telas (RF33) |
| GET | `/api/unidades/:id` | todos | Detalhe |
| POST | `/api/unidades` | admin | Cria (status inicial `ativa`) |
| PUT | `/api/unidades/:id` | admin | Edita `nome`, `endereco` |
| PATCH | `/api/unidades/:id/status` | admin | `{ "status": "ativa" \| "em_manutencao" \| "inativa" }` |
| GET | `/api/dashboard/unidades` | todos | Dashboard (abaixo) |

## Regras

1. `nome` obrigatório (≤ 120), único sem diferenciar maiúsculas → 409. `endereco` ≤ 255.
2. `inativa` é o "excluir" (com vínculos, nunca apagar). Unidade `inativa` não recebe **novos** registros em nenhum
   módulo: cada módulo valida `status ≠ 'inativa'` na unidade informada. `em_manutencao` só bloqueia novas reservas
   de espaço (SPEC-espacos).
3. Toda criação, edição e mudança de status grava `log_auditoria`.

## Dashboard `GET /api/dashboard/unidades` (RF31–RF34, RF17)

Parâmetros: período + `unidade_id` (**obrigatório** para os KPIs e o gráfico, RF33). Sem `unidade_id`, devolve só a
tabela comparativa.

| Tipo | Chave | Cálculo (na unidade e no período) |
|---|---|---|
| KPI | `atendimentos` | atendimentos, sem `cancelado` |
| KPI | `beneficiarios_atendidos` | distintos em atendimento |
| KPI | `taxa_frequencia` | fórmula FR1, pelas atividades de projetos da unidade (`null` sem registros) |
| KPI | `refeicoes_servidas` | `SUM(quantidade_servida)` |
| KPI | `visitas_realizadas` | visitas `realizada` |
| KPI | `horas_voluntariado` | `SUM(horas)` de participações em atividades de projetos da unidade |
| KPI | `bens_ativos` | retrato atual: bens com situação ≠ `inativo` |
| Gráfico | `evolucao_mensal` | atendimentos por mês (RF32) |
| Tabela | comparação entre unidades (RF17) | uma linha por unidade ativa: atendimentos, beneficiários atendidos, taxa de frequência, refeições, visitas realizadas |

A tabela comparativa não tem limite de 10 linhas (número de unidades é pequeno). É uma exceção documentada à §7.10.

## Testes

- Integração: CRUD + 403 para não-admin; nome duplicado → 409; inativar unidade com registros (sem apagar); um módulo recusando novo registro em unidade `inativa` (teste de contrato com um service do George); dashboard com fixtures em duas unidades (KPIs só da unidade escolhida, tabela com as duas) e período vazio.

## Critérios de sucesso

- [ ] RF31–RF34 atendidos pelo dashboard, sem usar `indicador`/`resultado_indicador`.
- [ ] A regra "unidade inativa não recebe registros" está documentada e testada em todos os módulos que gravam unidade.

## Questões em aberto (para o Saulo)

| # | Questão | Proposta |
|---|---|---|
| UN1 | Só o admin gerencia unidades? | Sim |
| UN2 | KPIs do dashboard (lista acima) estão bons? | Sim |
