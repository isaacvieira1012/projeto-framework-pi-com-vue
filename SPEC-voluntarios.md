# Spec: `voluntarios`

> Módulo do mapa em [SPEC.md](SPEC.md) · dono: **Saulo** · depende de: `projetos` (e `base`, `auth`)
> Herda stack, comandos, estrutura, estilo, testes e limites do [SPEC.md](SPEC.md) §3–§9.
> Branch: `feature/voluntarios` · CRUD na Etapa 2, dashboard na Etapa 4
> Escrita pelo George em 10/11/2026 a partir dos requisitos e do plano do grupo. **O Saulo revisa antes do código (S0).**

## Objetivo

Manter o cadastro de voluntários, registrar a participação deles nas atividades dos projetos e mostrar os
indicadores de voluntariado.

Requisitos: **RF39** cadastrar (dados pessoais, contato, disponibilidade, área de atuação), **RF40** registrar
atividades (data, atividade, projeto), **RF41** consultar, **RF42** histórico de participação, **RF43** filtrar por
projeto, atividade, situação e período. **RF44** (relatórios) fica no módulo `relatorios`, fora desta rodada.

## Tabelas

`voluntario`, `participacao_voluntario`. Leitura de `atividade` e `projeto` (por `GET /api/atividades/:id` do
George ou pelo esquema). Usa `utils/cpf.js` (criado em `beneficiarios`).

## Rotas

| Método | Caminho | Perfis | Descrição |
|---|---|---|---|
| GET | `/api/voluntarios` | admin, supervisor, operador | Lista paginada. Filtros (RF43): `nome`, `situacao`, `area_atuacao`, `projeto_id`, `atividade_id` e `data_inicio`/`data_fim` (os três últimos: voluntários com participação que bate), `cpf` (só admin) |
| GET | `/api/voluntarios/:id` | admin, supervisor, operador | Detalhe + `total_horas` + `projetos` em que participou |
| POST | `/api/voluntarios` | admin, supervisor, operador | Cadastra (situação inicial `em_validacao`) |
| PUT | `/api/voluntarios/:id` | admin, supervisor | Edita (CPF só admin) |
| PATCH | `/api/voluntarios/:id/status` | admin, supervisor | `{ "situacao": "ativo" \| "inativo" \| "em_validacao" }` |
| GET | `/api/voluntarios/:id/participacoes` | admin, supervisor, operador | Histórico (RF42), paginado, com atividade e projeto |
| POST | `/api/voluntarios/:id/participacoes` | admin, supervisor, operador | Registra (RF40): `{ "atividade_id", "data", "horas" }` |
| PUT | `/api/voluntarios/:id/participacoes/:participacaoId` | admin, supervisor | Corrige. Grava `log_auditoria` |
| GET | `/api/dashboard/voluntarios` | todos | Dashboard (abaixo) |

## Regras

1. `nome` obrigatório (≤ 120). `telefone` ≤ 20, `email` válido ≤ 150, `area_atuacao` ≤ 80, `disponibilidade` ≤ 120.
   `data_cadastro` = hoje (não vem do corpo).
2. **CPF** com as mesmas regras e a mesma máscara do beneficiário (SPEC-beneficiarios, regras 2–4, e SPEC.md §7.7):
   opcional, válido, único → 409 sem revelar de quem é, mascarado para não-admin, alterável só pelo admin.
3. `situacao` ∈ `ativo`, `inativo`, `em_validacao`. Só voluntário `ativo` recebe participação nova → 409.
4. **Participação:** a atividade precisa existir. `data` obrigatória, ≤ hoje, e igual à data da atividade.
   `horas` > 0 e ≤ 24, com até 2 casas. O projeto da atividade não pode estar `cancelado`.
   Uma participação por (voluntário, atividade) → 409 se repetir.
5. O visualizador não acessa lista, detalhe nem histórico (dado pessoal), e o nome some da tabela do dashboard para ele.
6. Edição, mudança de situação e correção de participação gravam `log_auditoria`.

## Dashboard `GET /api/dashboard/voluntarios`

| Tipo | Chave | Cálculo |
|---|---|---|
| KPI | `voluntarios_ativos` | retrato atual: `situacao = 'ativo'` |
| KPI | `em_validacao` | retrato atual |
| KPI | `participantes_no_periodo` | voluntários distintos com participação no período |
| KPI | `horas_no_periodo` | `SUM(horas)`, `unidade_medida: "horas"` |
| Gráfico | `horas_por_mes` | soma por mês |
| Gráfico | `horas_por_projeto` | soma por projeto da atividade |
| Gráfico | `por_area_atuacao` | voluntários ativos por área |
| Tabela | 10 com mais horas no período | nome (oculto para o visualizador), área, horas, participações |

Filtro `unidade_id`: participações em atividades de projetos da unidade.

## Importação CSV (contrato SPEC.md §7.11)

Colunas: `nome`, `cpf`, `telefone`, `email`, `area_atuacao`, `disponibilidade`. Só cadastro de voluntários;
participações não entram por CSV.

## Testes

- Unitários: regras 1–4 (inclusive data da participação ≠ data da atividade, horas fora da faixa).
- Integração: CRUD + 401/403; CPF duplicado → 409; varredura de CPF para não-admin; participação de voluntário inativo → 409; repetida → 409; filtros de RF43 combinados; histórico ordenado; dashboard com fixtures e período vazio.

## Critérios de sucesso

- [ ] RF39–RF43 cobertos por testes de integração.
- [ ] Nenhum CPF sem máscara para não-admin (mesma varredura do George).

## Questões em aberto (para o Saulo)

| # | Questão | Proposta |
|---|---|---|
| VO1 | Novo voluntário começa em `em_validacao`? | Sim |
| VO2 | A data da participação precisa ser igual à da atividade? | Sim |
| VO3 | O operador cadastra voluntário? | Sim, como faz com beneficiário |
