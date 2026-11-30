# Spec: `beneficiarios`

> Módulo do mapa em [SPEC.md](SPEC.md) · dono: George · depende de: `projetos` (e `base`, `auth`)
> Herda stack, comandos, estrutura, estilo, testes e limites do [SPEC.md](SPEC.md) §3–§9.
> Branch: `feature/beneficiarios` · CRUD e máscara na Etapa 1, histórico na Etapa 2, dashboard na Etapa 4

## Objetivo

Manter o cadastro das pessoas atendidas pela ONG, protegendo os dados pessoais, e mostrar o histórico de cada
uma. É a base de `atendimentos` e `frequencia`.

Requisitos: **RF24** (o atendimento é vinculado a um beneficiário, então o cadastro precisa existir, veja D4),
**RF27** histórico de atendimentos e participação, **RNF10** privacidade, **RF15/RF16** dashboard Beneficiários.

## Tabelas

`beneficiario` (com `criado_em`, P13) e `beneficiario_projeto` (P1). Leitura de `atendimento`, `frequencia`,
`atividade` e `projeto` para o histórico e o dashboard. Pendências aprovadas. As partes que dependem da P1 e da
P13 entram quando a migration correspondente estiver na `main` (E2). A P14 não precisa de migration.

`utils/cpf.js` nasce neste módulo e também é usado por `voluntarios` (Saulo).

## Rotas

| Método | Caminho | Perfis | Descrição |
|---|---|---|---|
| GET | `/api/beneficiarios` | admin, supervisor, operador | Lista paginada. Filtros: `nome` (contém), `status` (`ativo`/`inativo`, padrão `ativo`), `projeto_id` (vínculo ativo, P1), `cpf` (**só admin**, exato, aceita com ou sem máscara). Ordenação: `nome` |
| GET | `/api/beneficiarios/:id` | admin, supervisor, operador | Detalhe + `idade` calculada + `projetos` vinculados (P1), com `data_entrada` e `data_saida` |
| POST | `/api/beneficiarios` | admin, supervisor, operador | Cria |
| PUT | `/api/beneficiarios/:id` | admin, supervisor | Edita |
| PATCH | `/api/beneficiarios/:id/status` | admin, supervisor | `{ "status": "ativo" \| "inativo" }`. Converte para `beneficiario.ativo` (P14) |
| GET | `/api/beneficiarios/:id/historico` | admin, supervisor, operador | RF27: linha do tempo paginada com atendimentos e frequências, mais recentes primeiro |
| POST | `/api/beneficiarios/:id/projetos` | admin, supervisor | Vínculo (P1). `{ "projeto_id": 3, "data_entrada": "2026-11-08" }` |
| PATCH | `/api/beneficiarios/:id/projetos/:projetoId` | admin, supervisor | `{ "data_saida": "2026-12-01" }` encerra o vínculo (nunca apaga) |
| GET | `/api/dashboard/beneficiarios` | todos | Dashboard (abaixo) |

**Representação na API:**
```json
{ "id": 7, "nome": "Maria Souza", "data_nascimento": "2012-04-09", "idade": 14,
  "cpf": "***.456.789-**", "contato": "(88) 99999-0000", "status": "ativo" }
```

**Item do histórico:**
```json
{ "tipo": "atendimento", "data": "2026-11-03", "id": 91, "descricao": "Psicológico", "situacao": "concluido", "projeto": "Reforço escolar" }
{ "tipo": "frequencia", "data": "2026-11-05", "id": 402, "descricao": "Aula 12", "status": "falta_justificada", "projeto": "Reforço escolar" }
```

## Regras

1. `nome` obrigatório (≤ 120). `contato` ≤ 100. `data_nascimento`, quando informada, é uma data real, não fica no
   futuro e não é anterior a 1900-01-01.
2. **CPF** é opcional (a pessoa pode não ter). Quando vier: retiram-se pontos e traço, precisa ter 11 dígitos e
   **dígitos verificadores válidos**, e não pode ser uma sequência repetida (`111.111.111-11`). Único → 409 com a
   mensagem "CPF já cadastrado", **sem** dizer de quem é.
3. **Máscara (RNF10, §7.7):** `mascararCpf('12345678901') → '***.456.789-**'`. É aplicada no service para todo
   perfil ≠ admin, em **todas** as saídas deste módulo, incluindo histórico e tabela de dashboard. Sem CPF → `null`.
4. Um não-admin que manda um PUT sem o campo `cpf` não apaga o CPF guardado. Um não-admin que manda `cpf` no PUT
   → 403 (só o admin altera CPF, porque ele é o único que vê o valor completo).
5. Beneficiário inativo continua aparecendo em histórico e dashboards, mas não pode receber novos atendimentos
   nem frequências (regra aplicada nos módulos que dependem deste).
6. O histórico é **só leitura**: consulta as tabelas `atendimento` e `frequencia` diretamente (depende só do
   esquema, sem importar código desses módulos) com `UNION ALL` paginado no banco. Filtros: `data_inicio`/`data_fim`, `projeto_id`.
7. Vínculo (P1): o projeto precisa estar `pendente` ou `em_andamento`. Vínculo ativo repetido (sem `data_saida`)
   → 409. `data_saida ≥ data_entrada`.

## Dashboard `GET /api/dashboard/beneficiarios`

O beneficiário não tem unidade. O filtro `unidade_id` considera os beneficiários **atendidos** naquela unidade no período.

| Tipo | Chave | Cálculo |
|---|---|---|
| KPI | `total_ativos` | beneficiários com `ativo = true` (retrato atual, não depende do período) |
| KPI | `atendidos_no_periodo` | `COUNT(DISTINCT beneficiario_id)` em `atendimento` no período |
| KPI | `com_frequencia_no_periodo` | `COUNT(DISTINCT beneficiario_id)` em `frequencia` no período |
| KPI | `novos_no_periodo` | `criado_em` dentro do período (P13) |
| Gráfico | `por_faixa_etaria` | atendidos no período por faixa: 0–11, 12–17, 18–29, 30–59, 60+, sem data |
| Gráfico | `atendidos_por_mes` | distintos por mês |
| Gráfico | `por_projeto` | beneficiários com vínculo ativo em algum dia do período, por projeto (P1) |
| Tabela | últimos 10 atendidos | nome, CPF mascarado conforme o perfil, data do último atendimento, projeto. Para o visualizador, sem nome e sem CPF (SPEC.md §7.6, nota ¹) |

## Importação CSV (contrato SPEC.md §7.11)

Colunas aceitas: `nome`, `data_nascimento`, `cpf`, `contato`. O service expõe `validarImportacao` (regras 1–2) e
`criar(dados, usuario, { client })`. Um CPF repetido dentro do arquivo ou já cadastrado é erro da linha. Na prévia,
o CPF sai mascarado para quem não é admin.

## Testes

- Unitários: `validarCpf` (válidos, DV errado, repetidos, com máscara, tamanho errado), `mascararCpf`, cálculo de idade e de faixa etária (aniversário hoje, 29 de fevereiro).
- Integração: CRUD + 401/403; CPF duplicado → 409 sem vazar dados; **varredura de CPF**: para operador, supervisor e visualizador, nenhuma resposta de lista, detalhe, histórico ou dashboard contém 11 dígitos seguidos nem um CPF formatado completo; filtro `cpf` por não-admin → 403; histórico mistura atendimentos e frequências na ordem certa e pagina; dashboard com fixtures e período vazio.

## Critérios de sucesso

- [ ] CRUD e inativação funcionando, sem rota DELETE.
- [ ] O teste de varredura de CPF passa para os três perfis não-admin em todas as rotas do módulo.
- [ ] O histórico (RF27) devolve atendimentos e frequências ordenados e paginados no banco.
- [ ] O dashboard devolve valores exatos para as fixtures e `sem_dados: true` para um período vazio.
- [ ] As rotas de vínculo, o filtro `projeto_id`, `novos_no_periodo` e `por_projeto` só entram no router **depois** que as migrations da P1 e da P13 estiverem na `main`. Nada de código apontando para tabela que ainda não existe.

## Decisões

| # | Decisão | Quando |
|---|---|---|
| BE1 | O operador cadastra beneficiário (é quem faz o primeiro atendimento), mas não edita nem inativa. O visualizador não acessa lista, detalhe nem histórico. Matriz em SPEC.md §7.6 | 08/11 |
| BE2 | Máscara `***.456.789-**` | 10/11 |
| BE3 | Responsável legal de menores fora do escopo desta rodada | 10/11 |

Nenhuma questão em aberto.
