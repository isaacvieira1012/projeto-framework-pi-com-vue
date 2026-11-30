# Spec: `dashboard-geral`

> Módulo do mapa em [SPEC.md](SPEC.md) · dono: **Saulo** · depende de: todos os módulos de registro
> Herda stack, comandos, estrutura, estilo, testes e limites do [SPEC.md](SPEC.md) §3–§9.
> Branch: `feature/dashboard-geral` · Etapa 4 (por último, como pede o plano do grupo)
> Escrita pelo George em 10/11/2026 a partir dos requisitos e da tela `frontend/institucional.html`. **O Saulo revisa antes do código (S0).**

## Objetivo

Os dois painéis que juntam dados de todos os módulos: **Início**, o resumo dos principais indicadores com
comparação ao período anterior, e **Institucional**, a visão geral da tela já desenhada.

Requisitos: **RF12** resumo dos principais indicadores no painel inicial, **RF13** dados de atendimentos, projetos,
frequência, refeições, voluntariado, patrimônio e espaços, **RF14** filtro por período e unidade, **RF15**
gráficos, tabelas e números, **RF16** acesso ao detalhe de cada indicador, **RF17** comparação entre períodos ou
unidades. **RF18** (exportar) fica no módulo `relatorios`, fora desta rodada.

## Tabelas

Só leitura, direto no esquema (depende do esquema, não do código dos outros módulos): `atendimento`,
`beneficiario`, `projeto`, `projeto_categoria`, `categoria`, `frequencia`, `atividade`, `refeicao`, `visita`,
`participacao_voluntario`, `patrimonio`, `utilizacao_espaco`. As consultas ficam em
`repositories/dashboard-geral.js` e devem usar **as mesmas fórmulas** dos dashboards de cada módulo (por exemplo,
taxa de frequência FR1, atendimentos sem `cancelado`). Um teste confere que os números batem.

## Rotas

| Método | Caminho | Perfis | Descrição |
|---|---|---|---|
| GET | `/api/dashboard/inicio` | todos | Painel Início (RF12, RF17) |
| GET | `/api/dashboard/institucional` | todos | Painel Institucional (RF13–RF16) |

Os dois aceitam `data_inicio`, `data_fim` e `unidade_id` (§7.5).

## Painel Início `GET /api/dashboard/inicio`

Cada KPI traz `valor`, `valor_anterior` (o mesmo indicador no período imediatamente anterior e de mesmo tamanho),
`variacao_percentual` (`null` quando `valor_anterior` é 0 ou `null`) e `detalhe` (RF16, o dashboard do módulo).

| KPI | Cálculo | `detalhe` |
|---|---|---|
| `atendimentos` | atendimentos sem `cancelado` | `/api/dashboard/atendimentos` |
| `beneficiarios_atendidos` | distintos em atendimento | `/api/dashboard/beneficiarios` |
| `taxa_frequencia` | FR1 | `/api/dashboard/frequencia` |
| `refeicoes_servidas` | `SUM(quantidade_servida)` | `/api/dashboard/refeicoes` |
| `visitas_realizadas` | visitas `realizada` | `/api/dashboard/visitas` |
| `horas_voluntariado` | `SUM(horas)` | `/api/dashboard/voluntarios` |
| `utilizacoes_espacos` | utilizações `confirmada` + `realizada` | `/api/dashboard/espacos` |
| `bens_ativos` | retrato atual (sem `valor_anterior`) | `/api/dashboard/patrimonio` |

Sem gráficos nem tabela: `graficos: []`, `tabela: null`. O front monta os cartões.

## Painel Institucional `GET /api/dashboard/institucional` (tela `institucional.html`)

| Tipo | Chave | Cálculo | Na tela |
|---|---|---|---|
| KPI | `total_atendimentos` | atendimentos sem `cancelado` no período | "Total de Atendimentos" |
| KPI | `beneficiarios_ativos` | retrato atual: `ativo = true` | "Beneficiários Ativos" |
| KPI | `projetos_em_andamento` | retrato atual: `status = 'em_andamento'` | "Projetos em Andamento" |
| Gráfico | `atendimentos_por_mes` | por mês, tipo `linha` | "Atendimentos Recentes" |
| Gráfico | `projetos_por_categoria` | projetos `em_andamento` por categoria, em percentual, tipo `pizza`. Um projeto com duas categorias conta nas duas; "Sem categoria" aparece se houver | "Distribuição por categoria" |
| Tabela | projetos `em_andamento` (até 10, mais recentes) | `nome`, `responsavel`, `data_inicio`, `data_fim`, `status` | "Projetos em Andamento" |

O filtro `unidade_id` vale para tudo (pela unidade do atendimento e do projeto). Beneficiário não tem unidade: com
`unidade_id`, `beneficiarios_ativos` conta os ativos atendidos na unidade no período (o rótulo muda para deixar isso claro, RNF14).

## Regras

1. Mesmas fórmulas dos módulos de origem. Divergência é bug (teste de consistência abaixo).
2. RNF16: sem dados no período, `sem_dados: true`, taxas e variações `null`. Contagens reais valem 0.
3. Nenhum dado pessoal: as tabelas destes painéis não têm nome de pessoa atendida, então são iguais para todos os perfis.
4. Desempenho (RNF06): cada painel faz no máximo um punhado de consultas agregadas (sem N+1). Meta ≤ 500 ms com a P11.

## Testes

- Integração: fixtures cobrindo todos os módulos com números conhecidos → os KPIs batem; **consistência**: `atendimentos` do Início = `total_atendimentos` do dashboard de atendimentos para o mesmo filtro (o mesmo para frequência, refeições, visitas, voluntariado); `variacao_percentual` com período anterior vazio → `null`; período vazio → `sem_dados`; projeto com duas categorias.

## Critérios de sucesso

- [ ] A tela Institucional troca todos os números fixos pelos da API.
- [ ] RF12–RF17 atendidos. RF18 registrado para o módulo `relatorios`.
- [ ] Os números dos painéis gerais e dos módulos nunca divergem (teste de consistência).

## Questões em aberto (para o Saulo)

| # | Questão | Proposta |
|---|---|---|
| DG1 | "Distribuição por categoria" é de projetos em andamento ou de atendimentos pela categoria do projeto? | Projetos em andamento (nem todo atendimento tem projeto, então contar atendimentos deixaria parte deles de fora) |
| DG2 | Lista de KPIs do Início | A da tabela acima |
