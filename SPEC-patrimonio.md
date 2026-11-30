# Spec: `patrimonio`

> Módulo do mapa em [SPEC.md](SPEC.md) · dono: George · depende de: `espacos` (e `unidades`, `base`, `auth`)
> Herda stack, comandos, estrutura, estilo, testes e limites do [SPEC.md](SPEC.md) §3–§9.
> Branch: `feature/patrimonio` · CRUD e movimentações na Etapa 3, dashboard na Etapa 4

## Objetivo

Manter o inventário de bens da ONG por unidade e espaço e registrar cada transferência, manutenção e baixa, de
modo que a situação e a localização de um bem sempre tenham uma movimentação que as explique.

Requisitos: **RF45** consultar, **RF46** editar conforme permissão, **RF47** filtrar por código, nome, categoria,
estado de conservação, localização e situação, **RF48** movimentações (data, motivo, responsável),
**RNF19** organização por categoria, localização, situação e unidade. O cadastro não tem RF próprio, mas está no plano (D4).

## Tabelas

`patrimonio` (status = coluna `situacao`, D3) e `movimentacao_patrimonio`. Leitura de `espaco` e `unidade`.
Valores de `estado_conservacao` e `tipo` de movimentação dependem da **P10** (não bloqueante).

## Rotas

| Método | Caminho | Perfis | Descrição |
|---|---|---|---|
| GET | `/api/patrimonio` | todos | Lista paginada com unidade e espaço. Filtros RF47: `codigo` (exato), `nome` (contém), `categoria`, `estado_conservacao`, `unidade_id`, `espaco_id` (localização), `situacao` (padrão: todas menos `inativo`) |
| GET | `/api/patrimonio/:id` | todos | Detalhe + as 5 últimas movimentações |
| POST | `/api/patrimonio` | admin, supervisor | Cadastra o bem (situação inicial `em_uso`) |
| PUT | `/api/patrimonio/:id` | admin, supervisor | RF46: edita `nome`, `categoria`, `estado_conservacao`, `data_aquisicao`. **Não** muda `situacao`, `unidade_id` nem `espaco_id` (essas só mudam por movimentação) |
| GET | `/api/patrimonio/:id/movimentacoes` | todos | Histórico paginado, do mais recente para o mais antigo, com o nome do responsável |
| POST | `/api/patrimonio/:id/movimentacoes` | admin, supervisor | RF48: registra a movimentação e atualiza o bem **na mesma transação** |
| GET | `/api/dashboard/patrimonio` | todos | Dashboard (abaixo) |

Não há `PATCH /:id/status`: a situação de um bem só muda por movimentação, para que toda mudança tenha data,
motivo e responsável (RF48). "Inativar" = movimentação `baixa`. Esse desvio do padrão de rotas é intencional.

**Corpo de `POST /api/patrimonio`:**
```json
{ "codigo": "PAT-000123", "nome": "Notebook Dell", "categoria": "informatica",
  "estado_conservacao": "bom", "unidade_id": 1, "espaco_id": 4, "data_aquisicao": "2025-06-10" }
```

**Corpo de `POST /api/patrimonio/:id/movimentacoes`:**
```json
{ "tipo": "transferencia", "data": "2026-11-08", "motivo": "Mudança de sala", "espaco_destino_id": 6 }
```
`usuario_id` = `req.usuario.id`, nunca vem do corpo.

## Regras

1. Obrigatórios no cadastro: `codigo` (≤ 30, único → 409, guardado em maiúsculas), `nome` (≤ 120),
   `estado_conservacao`, `unidade_id`. `categoria` ≤ 60.
2. `estado_conservacao` ∈ `novo`, `bom`, `regular`, `ruim` (P10). `data_aquisicao` não pode ser no futuro.
3. `espaco_id`, quando informado, precisa pertencer à **mesma** `unidade_id` → 400 caso contrário (o banco não garante isso).
4. **Movimentações e o efeito de cada uma no bem**, aplicados na mesma transação com `SELECT ... FOR UPDATE` no bem:

   | `tipo` | Situação exigida antes | Efeito no bem | Campos exigidos |
   |---|---|---|---|
   | `transferencia` | `em_uso` | `espaco_id = destino`, `unidade_id = unidade do destino` | `espaco_destino_id` ≠ espaço atual |
   | `manutencao` | `em_uso` | `situacao = 'em_manutencao'` | `motivo` |
   | `retorno_manutencao` | `em_manutencao` | `situacao = 'em_uso'`; `estado_conservacao` opcional no corpo | — |
   | `baixa` | `em_uso` ou `em_manutencao` | `situacao = 'inativo'` | `motivo` |

   Situação diferente da exigida → 409 (por exemplo, "bem baixado não pode ser movimentado"). `baixa` é final:
   nenhuma movimentação é aceita depois dela.
5. Data da movimentação: obrigatória, não pode ser no futuro, não pode ser anterior a `data_aquisicao` nem à
   data da última movimentação do bem (→ 400). Movimentações ficam em ordem cronológica.
6. `motivo` ≤ 255. Para `transferencia` e `retorno_manutencao` é opcional.
7. A movimentação é **imutável**: não há PUT nem DELETE. Um erro é corrigido com uma nova movimentação.
   A tabela é a própria auditoria do bem. Edição de cadastro (PUT) grava `log_auditoria` (acao `editar`).
8. Para o retrato atual (`situacao`, `espaco_id`) a fonte da verdade é a tabela `patrimonio`. As movimentações
   explicam como se chegou a ele. Um teste garante que os dois nunca divergem.

## Dashboard `GET /api/dashboard/patrimonio`

KPIs de inventário são um **retrato atual**: o banco não guarda a situação em datas passadas. O período filtra
só as movimentações. O rótulo do KPI deixa isso claro (RNF14).

| Tipo | Chave | Cálculo |
|---|---|---|
| KPI | `total_bens` | bens com `situacao <> 'inativo'` (retrato atual, filtro `unidade_id`) |
| KPI | `em_uso` / `em_manutencao` / `baixados` | contagem por `situacao` (retrato atual) |
| KPI | `movimentacoes_no_periodo` | `COUNT(*)` em `movimentacao_patrimonio` no período |
| Gráfico | `por_categoria` | bens ativos por categoria (sem categoria = "Sem categoria") |
| Gráfico | `por_unidade` | bens ativos por unidade |
| Gráfico | `por_estado` | bens ativos por `estado_conservacao` |
| Gráfico | `movimentacoes_por_mes` | por mês e `tipo` no período |
| Tabela | 10 últimas movimentações | data, código, bem, tipo, origem → destino, responsável, motivo |

## Importação CSV (contrato SPEC.md §7.11)

Colunas aceitas: `codigo`, `nome`, `categoria`, `estado_conservacao`, `unidade` (nome) ou `unidade_id`, `espaco_id`
(opcional), `data_aquisicao`. Só cadastra bens novos (situação `em_uso`). Movimentações não entram por CSV. O
service expõe `validarImportacao` (regras 1–3) e `criar(dados, usuario, { client })`.

## Testes

- Unitários: matriz tipo × situação (todas as combinações válidas e inválidas), validação de datas da movimentação, regra espaço × unidade.
- Integração: CRUD + 401/403; código duplicado → 409; PUT tentando mudar `situacao` ou `espaco_id` → campos ignorados (o teste confirma que nada mudou); cada tipo de movimentação altera o bem como na tabela; falha forçada no UPDATE do bem desfaz a inserção da movimentação; bem baixado → 409; data anterior à última movimentação → 400; filtros de RF47 combinados; dashboard com fixtures e período sem movimentações (KPIs de retrato atual continuam preenchidos, `movimentacoes_no_periodo: 0`, séries vazias).

## Critérios de sucesso

- [ ] RF45–RF48 cobertos por testes de integração.
- [ ] Toda mudança de `situacao` ou de localização de um bem tem exatamente uma linha correspondente em `movimentacao_patrimonio` (teste de consistência).
- [ ] Movimentação + atualização do bem são atômicas (teste de rollback).
- [ ] O dashboard bate com as fixtures e separa claramente o retrato atual do recorte por período.

## Decisões

| # | Decisão | Quando |
|---|---|---|
| PA1 | Admin e supervisor dão baixa (toda baixa já fica registrada com responsável e motivo). Operador e visualizador só leem bens e movimentações. Matriz em SPEC.md §7.6 | 08/11 |
| PA2 | Estados de conservação e tipos de movimentação da P10 | 10/11 |
| PA3 | Transferência entre unidades é permitida: a unidade do bem passa a ser a do espaço de destino | 10/11 |
| PA4 | Bem sem espaço pode ser transferido. A origem aparece como "—" | 10/11 |

Nenhuma questão em aberto.
