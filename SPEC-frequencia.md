# Spec: `frequencia`

> Módulo do mapa em [SPEC.md](SPEC.md) · dono: George · depende de: `beneficiarios`, `projetos` (e `base`, `auth`)
> Herda stack, comandos, estrutura, estilo, testes e limites do [SPEC.md](SPEC.md) §3–§9.
> Branch: `feature/frequencia` · registro e correção na Etapa 2, dashboard na Etapa 4

## Objetivo

Registrar a presença dos beneficiários em cada atividade ou encontro (a "chamada"), permitir correções
rastreáveis e calcular a taxa de frequência.

Requisitos: **RF25** registrar presença, falta ou falta justificada, **RF26** consultar por beneficiário, período
e projeto, **RF27** (participação aparece no histórico do beneficiário), **RF28** presenças, faltas e taxa,
**RF29** corrigir mantendo quem alterou. **RF30** (relatórios) fica no módulo `relatorios`, fora desta rodada (P5-b).

## Tabelas

`frequencia` (único por `atividade_id` + `beneficiario_id`), leitura de `atividade` (com `turno`, P17), `projeto`
e `beneficiario_projeto` (P1), e `log_auditoria` (P2). Todas as pendências aprovadas. As regras que dependem delas
entram quando a migration correspondente estiver na `main` (E2).

## Rotas

| Método | Caminho | Perfis | Descrição |
|---|---|---|---|
| GET | `/api/frequencia` | admin, supervisor, operador | Lista paginada com beneficiário (CPF mascarado conforme o perfil), atividade, projeto e quem registrou. Filtros: `atividade_id`, `projeto_id`, `beneficiario_id`, `status`, `turno`, `data_inicio`/`data_fim` (pela data da atividade) |
| GET | `/api/frequencia/:id` | admin, supervisor, operador | Detalhe + `correcoes` (de `log_auditoria`) |
| POST | `/api/frequencia` | admin, supervisor, operador | **Chamada em lote** de uma atividade (abaixo). Tudo ou nada, em uma transação |
| PUT | `/api/frequencia/:id` | admin, supervisor | **Correção (RF29)** de `status` e `justificativa`. Grava `log_auditoria` |
| GET | `/api/atividades/:id/frequencia` | admin, supervisor, operador | Chamada da atividade: um registro por beneficiário já marcado |
| GET | `/api/dashboard/frequencia` | todos | Dashboard (abaixo) |

Não há `PATCH /:id/status`, porque o "status" da frequência é a própria marcação e muda por correção (PUT). Também
não há inativação: um registro errado é corrigido, não apagado. Esse desvio do padrão de rotas é intencional.

**Corpo do `POST /api/frequencia`:**
```json
{ "atividade_id": 12,
  "registros": [
    { "beneficiario_id": 7,  "status": "presente" },
    { "beneficiario_id": 9,  "status": "falta" },
    { "beneficiario_id": 15, "status": "falta_justificada", "justificativa": "Atestado médico" }
  ] }
```
Resposta `201`: `{ "dados": [ ...registros criados... ] }`.

## Regras

1. A atividade precisa existir. O projeto dela precisa estar `em_andamento` (ou `concluido` até 30 dias depois de
   `data_fim`, para lançar chamada atrasada). Caso contrário → 409.
2. A `data` da atividade (obrigatória desde a P15) não pode ser no futuro → 400 "não é possível registrar frequência de atividade futura".
3. `registros`: de 1 a 200 itens, sem `beneficiario_id` repetido dentro do lote (→ 400).
4. Cada beneficiário precisa existir, estar **ativo** e estar **vinculado ao projeto da atividade** na data dela
   (`beneficiario_projeto` com `data_entrada ≤ data` e `data_saida` nula ou `≥ data`, P1) → 409 caso contrário.
   Até a migration da P1 estar na `main`, só a parte "existir e estar ativo" é aplicada.
5. `status` ∈ `presente`, `falta`, `falta_justificada`. `justificativa` (≤ 255) é **obrigatória** quando
   `falta_justificada` e **proibida** (→ 400) nos outros casos. Ao corrigir para outro status, ela é apagada.
6. Já existe registro para (atividade, beneficiário) → o lote inteiro falha com 409, listando em `erro.campos` os
   `beneficiario_id` em conflito. Para mudar um registro existente usa-se o PUT. (Sem "upsert" silencioso: correção precisa deixar rastro.)
7. `registrado_por = req.usuario.id` e `registrado_em` = agora. **Nunca** vêm do corpo e **nunca** mudam na correção.
8. **Correção (RF29):** `SELECT ... FOR UPDATE`, atualiza `status`/`justificativa`, grava `log_auditoria`
   `{ acao: 'corrigir', entidade: 'frequencia', entidade_id, usuario_id: req.usuario.id, detalhes: { antes, depois } }`
   na mesma transação. Um PUT sem mudança → 200 sem log.
9. Todos os erros de validação do lote voltam juntos, indexados: `campos: { "registros[2].justificativa": "obrigatória para falta_justificada" }`.

## Dashboard `GET /api/dashboard/frequencia` (RF28)

Filtros: período (pela data da atividade), `unidade_id` (pela unidade do projeto) e `projeto_id`.

**Taxa de frequência** = `presente / (presente + falta + falta_justificada)`, de 0 a 1 com 4 casas.
A falta justificada **conta como ausência** no denominador (decisão FR1). Sem registros → `null` (RNF16).

| Tipo | Chave | Cálculo |
|---|---|---|
| KPI | `presencas` | `COUNT(*) FILTER (WHERE status='presente')` |
| KPI | `faltas` | `status='falta'` |
| KPI | `faltas_justificadas` | `status='falta_justificada'` |
| KPI | `taxa_frequencia` | fórmula acima, `unidade_medida: "%"` (o front multiplica por 100) |
| KPI | `atividades_com_chamada` | `COUNT(DISTINCT atividade_id)` |
| Gráfico | `taxa_por_mes` | taxa por mês, tipo `linha` (mês sem registros fica fora da série, não vira 0). Tela: "Evolução da Frequência" |
| Gráfico | `por_turno` | tipo `pizza`: percentual das **presenças** do período em cada turno da atividade (`manha`, `tarde`, `noite`, `nao_informado`; P17, D7). Tela: "Distribuição por Período" |
| Gráfico | `taxa_por_projeto` | taxa por projeto |
| Tabela | 10 últimas **atividades** com chamada no período (D6) | `data`, `projeto`, `atividade`, `percentual_presenca`, `percentual_falta` (falta + falta justificada). Tela: "Lista de Frequência". Sem dado pessoal, então é igual para todos os perfis |

Os KPIs "Presenças %" e "Ausências %" da tela são `taxa_frequencia` e `1 − taxa_frequencia`. Se a taxa for `null`,
a tela mostra "sem dados para o período" (RNF16), e não 0%.

## Importação CSV (contrato SPEC.md §7.11, D8)

Uma linha do CSV = **um registro de frequência** (um beneficiário em uma atividade). Colunas aceitas:
`atividade_id`, `beneficiario_id` **ou** `beneficiario_cpf`, `status`, `justificativa`. Percentuais agregados não
são aceitos. O service expõe `validarImportacao` (regras 1–5 por linha) e `criar(dados, usuario, { client })`
(um registro, na transação do importador). Uma linha repetida (mesma atividade e beneficiário, no arquivo ou no
banco) é erro da linha, e o importador rejeita o arquivo inteiro.

## Testes

- Unitários: validação do lote (repetidos, justificativa obrigatória e proibida, limites 1–200), cálculo da taxa (só faltas → 0; nenhum registro → `null`; justificada no denominador), diff da correção.
- Integração: lote válido cria N registros; lote com **um** item inválido não cria **nenhum** (rollback); conflito (atividade, beneficiário) → 409 com ids; atividade futura → 400; beneficiário inativo → 409; beneficiário sem vínculo com o projeto → 409; operador recebe 403 no PUT; correção gera uma linha de `log_auditoria` e mantém `registrado_por`; dashboard com fixtures de taxa conhecida (incluindo atividade sem turno → `nao_informado` e a tabela por atividade) e período vazio (`taxa_frequencia: null`, `sem_dados: true`); contrato de importação (a mesma linha inválida falha no POST e no `validarImportacao`).

## Critérios de sucesso

- [ ] Chamada em lote atômica: um teste prova que uma falha no item N desfaz os itens 1..N-1.
- [ ] RF29: toda correção é rastreável por `GET /api/frequencia/:id` → `correcoes`.
- [ ] A taxa bate com o cálculo manual das fixtures e é `null`, não 0, sem dados.
- [ ] `registrado_por` nunca muda depois da criação (teste explícito).

## Decisões

| # | Decisão | Quando |
|---|---|---|
| FR1 | A falta justificada entra no denominador: taxa = `presente / (presente + falta + falta_justificada)`, ou seja, a presença real | 08/11 |
| FR2 | Chamada atrasada aceita até 30 dias depois do fim do projeto | 10/11 |
| FR3 | Caminho `/api/frequencia`, igual ao module id | 10/11 |
| D6 | Tabela do dashboard por atividade, sem dado pessoal | 10/11 |
| D7 | Gráfico por turno com `atividade.turno` (P17) | 10/11 |
| D8 | CSV de frequência: uma linha por beneficiário por atividade | 10/11 |

Nenhuma questão em aberto.
