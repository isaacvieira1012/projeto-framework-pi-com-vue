# Spec: Gestão e Indicadores — Back-end

> Status: **aprovada pelo grupo** (pendências e divergências aceitas em 10/11/2026) · autor: George
> Fontes: `Docs/REQUISITOS DO SISTEMA 2.pdf` (RF01–RF57, RNF01–RNF20), `Docs/Plano_Backend_Gestao_e_Indicadores.pdf`,
> `Docs/banco_drawdb_v3.sql`, telas em `frontend/`, [README.md](README.md), [CONTRIBUTING.md](CONTRIBUTING.md).

Este arquivo é o **índice** do back-end e guarda as **regras comuns** a todos os módulos. Cada módulo tem a sua
própria spec, `SPEC-<module-id>.md`. O mapa abaixo é a lista oficial de módulos: use estes ids em branches,
PRs, specs e planos e não os renomeie.

Todos os módulos têm spec. As dos módulos do Saulo e do Isaac foram escritas pelo George a partir do plano do
grupo, dos requisitos e das telas. **O dono de cada módulo revisa a própria spec antes de começar o código** (S0 e I0
em [tasks/todo.md](tasks/todo.md)) e pode mudá-la. A spec revisada é a que vale.

---

## 1. Objetivo

API REST (Node.js + Express + PostgreSQL) para a ONG (unidades da SESFA). Ela registra visitas, refeições,
projetos, atendimentos, frequência, voluntariado, patrimônio e uso de espaços, e alimenta 11 dashboards que
podem ser filtrados por período e unidade.

**Usuários:** equipe interna da ONG em quatro perfis: Admin, Supervisor, Operador e Visualizador.
**Consumidor da API:** o front-end em `frontend/` (SPA em Vue 3 + Vue Router, compilada com Vite; a API serve o build `frontend/dist`).
**Fora do escopo desta spec:** o front-end.

## 2. Mapa de capacidades (aprovado em 08/11/2026; `auditoria` e `relatorios` incluídos em 10/11/2026)

| Module id | Responsabilidade | Depende de | Dono | Spec |
|---|---|---|---|---|
| `base` | Pool, transação, erros, formato de resposta, validação, paginação, período, auditoria, helper de dashboard | — | Saulo | este arquivo (§7) |
| `auth` | Login e logout, sessão com expiração por inatividade, hash de senha, `autenticar` / `permitir` | base | Isaac | [SPEC-auth.md](SPEC-auth.md) |
| `usuarios` | CRUD, cadastro público como `pendente`, aprovação, recuperação de senha | auth | Isaac | [SPEC-usuarios.md](SPEC-usuarios.md) |
| `auditoria` | Consulta do `log_auditoria` (tela "Histórico", RNF13) | auth | Isaac | [SPEC-auditoria.md](SPEC-auditoria.md) |
| `unidades` | CRUD + dashboard Unidades (indicadores por unidade) | auth | Saulo | [SPEC-unidades.md](SPEC-unidades.md) |
| `projetos` | Projetos, atividades, categorias, histórico de alterações | unidades, usuarios | George | [SPEC-projetos.md](SPEC-projetos.md) |
| `beneficiarios` | CRUD, máscara de CPF, vínculo com projeto, histórico + dashboard | projetos | George | [SPEC-beneficiarios.md](SPEC-beneficiarios.md) |
| `atendimentos` | CRUD, correção auditada + dashboard | beneficiarios | George | [SPEC-atendimentos.md](SPEC-atendimentos.md) |
| `frequencia` | Registro por atividade, correção auditada + dashboard | beneficiarios, projetos | George | [SPEC-frequencia.md](SPEC-frequencia.md) |
| `voluntarios` | CRUD + participação em atividades + dashboard | projetos | Saulo | [SPEC-voluntarios.md](SPEC-voluntarios.md) |
| `espacos` | Espaços + utilização e reservas + dashboard | unidades, projetos | Saulo | [SPEC-espacos.md](SPEC-espacos.md) |
| `patrimonio` | CRUD de bens + movimentações em transação + dashboard | espacos | George | [SPEC-patrimonio.md](SPEC-patrimonio.md) |
| `visitas` | CRUD (tipo e status) + dashboard | unidades | Isaac | [SPEC-visitas.md](SPEC-visitas.md) |
| `refeicoes` | CRUD (quantidade, beneficiários atendidos, desperdício) + dashboard | unidades | Isaac | [SPEC-refeicoes.md](SPEC-refeicoes.md) |
| `importacao-csv` | Prévia e importação de CSV para as tabelas permitidas, em uma transação | módulos das tabelas de destino | Saulo | [SPEC-importacao-csv.md](SPEC-importacao-csv.md) |
| `dashboard-geral` | Dashboards Início e Institucional (somam dados de todos os módulos) | todos acima | Saulo | [SPEC-dashboard-geral.md](SPEC-dashboard-geral.md) |
| `relatorios` | Relatórios e exportação (RF18, RF30, RF35–RF38, RF44) | todos | a definir | **fora desta rodada** (P5-b) |

**Ordem de construção:**
`base` → `auth` → `usuarios`, `unidades`, `auditoria` → `projetos` → `beneficiarios`, `voluntarios`, `espacos`,
`visitas`, `refeicoes` → `atendimentos`, `frequencia`, `patrimonio` → `importacao-csv` → `dashboard-geral`

**Regras do mapa:**
- O dashboard de cada módulo faz parte da spec do próprio módulo. Só Início e Institucional ficam em `dashboard-geral`.
- Uma dependência quer dizer "importa o service ou o middleware de outro módulo". Ler uma tabela de outro módulo
  em uma consulta de leitura (por exemplo, no histórico do beneficiário) depende só do esquema, não do código,
  e não cria ciclo.
- Enquanto `auth` não estiver pronto, os módulos usam um usuário fixo de teste (§7.6).

### Rastreabilidade dos requisitos

| Módulo | Requisitos |
|---|---|
| `visitas` | RF01–RF06 |
| `refeicoes` | RF07–RF11 |
| `dashboard-geral` | RF12–RF17 |
| `projetos` | RF19–RF23 |
| `beneficiarios` | RF24 (cadastro de que o atendimento depende), RF27, RNF10 |
| `atendimentos` | RF24, RF26, RF28, RF29 |
| `frequencia` | RF25–RF29 |
| `unidades` | RF31–RF34 (P5-a) |
| `voluntarios` | RF39–RF43 |
| `patrimonio` | RF45–RF48, RNF19 |
| `espacos` | RF49, RF50, RNF19 |
| `usuarios` | RF51, RF53, RF54, RF56 |
| `auth` | RF52, RF55, RF57, RNF07, RNF11, RNF12 |
| `auditoria` | RNF13 |
| `relatorios` (futuro) | RF18, RF30, RF35–RF38, RF44 |
| todos | RF14, RF15, RF16, RNF06, RNF08–RNF10, RNF16, RNF17, RNF20 |

## 3. Tech stack

| Parte | Escolha | Versão |
|---|---|---|
| Runtime | Node.js | ≥ 20 (`engines` no package.json) |
| HTTP | Express | ^4.21.2 |
| Banco | PostgreSQL + `pg` (node-postgres), SQL parametrizado, sem ORM | PG ≥ 15, pg ^8.13.1 |
| Config | dotenv | ^16.4.7 |
| Testes | Jest + Supertest | ^29.7.0 / ^7.0.0 |
| Módulos JS | CommonJS (`require` / `module.exports`) | — |
| Validação | validadores próprios em `utils/validacao.js` (Q3) | — |
| Hash de senha | `crypto.scrypt` nativo do Node (sem dependência) | — |

**Dependências novas propostas** (entram com o PR do dono, já que a §9 manda perguntar antes):

| Pacote | Para quê | Módulo |
|---|---|---|
| `express-session` | Sessão por cookie | auth |
| `connect-pg-simple` | Guardar a sessão no Postgres (tabela da P3) | auth |

A importação de CSV **não** usa biblioteca de upload: o front já lê o arquivo e envia o texto (SPEC-importacao-csv).

## 4. Comandos

Todos rodam dentro de `backend/`.

```bash
npm install                                               # instala as dependências
npm run dev                                               # API com reinício automático (node --watch)
npm start                                                 # API sem reinício
npm test                                                  # jest --runInBand --passWithNoTests
npm run test:coverage                                     # testes + relatório de cobertura em coverage/
psql -d gestao_indicadores      -f migrations/00N_x.sql   # aplica uma migration no banco de desenvolvimento
psql -d gestao_indicadores_test -f migrations/00N_x.sql   # e no banco de teste
curl http://localhost:3000/api/health                     # → {"status":"ok"}
```

O projeto ainda não tem linter. Para adicionar um (por exemplo ESLint), combine com o grupo antes.

## 5. Estrutura do projeto

```
backend/
  src/
    config/env.js             único lugar que lê process.env
    config/database.js        pool do pg + comTransacao()                    (base)
    routes/<modulo>.js        Router com caminhos e middlewares; sem regra de negócio
    controllers/<modulo>.js   lê req, chama o service, devolve a resposta
    services/<modulo>.js      regras, validação, permissões finas, transações
    repositories/<modulo>.js  SQL parametrizado; o ÚNICO lugar com SQL
    middlewares/
      autenticacao.js         autenticar, permitir(...perfis)                (auth)
      erros.js                tratador de erros e 404                        (base)
    utils/
      erros.js                classes de erro da aplicação                   (base)
      validacao.js            validadores reutilizáveis                      (base)
      paginacao.js            lê pagina/por_pagina                           (base)
      periodo.js              lê data_inicio/data_fim/unidade_id             (base)
      auditoria.js            registrarAuditoria()                           (base)
      dashboard.js            monta a resposta padrão de dashboard           (base)
      cpf.js                  validarCpf(), mascararCpf()                    (beneficiarios; usado por voluntarios)
      senha.js                gerarHash(), conferirSenha() com scrypt        (auth)
      csv.js                  lerCsv(): parser RFC 4180                      (importacao-csv)
    app.js                    monta o Express e registra /api/<modulo>
    server.js                 sobe o servidor
  migrations/00N_<nome>.sql   migrations numeradas e imutáveis depois do merge
  tests/
    unit/<modulo>.service.test.js
    integration/<modulo>.routes.test.js
    helpers/                  banco de teste, fábrica de dados, login de teste
SPEC.md                       este índice
SPEC-<module-id>.md           spec de cada módulo
```

Fluxo de toda requisição: **rota → controller → service → repository**.

## 6. Estilo de código

- JavaScript CommonJS, `async/await`, 2 espaços, LF, UTF-8 (veja o `.editorconfig`).
- Nomes em **português**, sem acento, como o banco. Funções e variáveis JS em `camelCase`. Tabelas, colunas,
  campos do JSON e parâmetros de query em `snake_case`. Os campos do JSON têm o mesmo nome das colunas, então não
  há uma camada de conversão.
- Status sempre com os textos da tabela do CONTRIBUTING. Cada service declara os valores aceitos em uma constante.
- Datas trafegam como `YYYY-MM-DD` e data-hora em ISO 8601. O pool desliga a conversão de `DATE` para `Date` (§7.1).

Exemplo de referência (padrão para todos os módulos):

```js
// routes/atendimentos.js
const router = require('express').Router();
const { autenticar, permitir } = require('../middlewares/autenticacao');
const controller = require('../controllers/atendimentos');

router.use(autenticar);
router.get('/', permitir('admin', 'supervisor', 'operador'), controller.listar); // visualizador: sem dados pessoais
router.get('/:id', permitir('admin', 'supervisor', 'operador'), controller.obter);
router.post('/', permitir('admin', 'supervisor', 'operador'), controller.criar);
router.put('/:id', permitir('admin', 'supervisor'), controller.corrigir);
router.patch('/:id/status', permitir('admin', 'supervisor'), controller.alterarStatus);
module.exports = router;

// controllers/atendimentos.js — sem regra de negócio; erros seguem para o middleware
async function criar(req, res, next) {
  try {
    const atendimento = await service.criar(req.body, req.usuario);
    res.status(201).json({ dados: atendimento });
  } catch (erro) {
    next(erro);
  }
}

// services/atendimentos.js — valida, aplica regras, abre a transação
async function corrigir(id, entrada, usuario) {
  const dados = validarAtendimento(entrada); // lança ErroValidacao com os campos inválidos
  return comTransacao(async (client) => {
    const antes = await repo.buscarPorIdParaAtualizar(client, id); // SELECT ... FOR UPDATE
    if (!antes) throw new ErroNaoEncontrado('Atendimento não encontrado');
    const depois = await repo.atualizar(client, id, dados);
    await registrarAuditoria(client, {
      usuarioId: usuario.id, acao: 'corrigir', entidade: 'atendimento', entidadeId: id, detalhes: { antes, depois },
    });
    return depois;
  });
}

// repositories/atendimentos.js — SEMPRE com $1, $2...; nunca concatenar texto vindo do usuário
async function atualizar(client, id, d) {
  const { rows } = await client.query(
    `UPDATE atendimento SET beneficiario_id = $1, projeto_id = $2, unidade_id = $3, data = $4,
            tipo = $5, situacao = $6, observacoes = $7
      WHERE id = $8 RETURNING *`,
    [d.beneficiario_id, d.projeto_id, d.unidade_id, d.data, d.tipo, d.situacao, d.observacoes, id],
  );
  return rows[0];
}
```

As listas com filtros opcionais montam o `WHERE` juntando **trechos fixos** com placeholders numerados
(`condicoes.push(\`a.unidade_id = $${valores.push(f.unidade_id)}\`)`). Nunca o valor em si. A ordenação só aceita
colunas de uma lista permitida.

## 7. Regras comuns

### 7.1 Pool e transações (`base`)

- `config/database.js` exporta **um** `Pool` criado com `env.databaseUrl`. Nenhum outro arquivo cria pool ou client.
- `types.setTypeParser(1082, (v) => v)`: colunas `DATE` voltam como texto `YYYY-MM-DD`, o que evita deslocamento
  de fuso horário.
- `comTransacao(async (client) => { ... })` faz `BEGIN`, roda a função e então `COMMIT`, ou `ROLLBACK` se der
  erro, e sempre `release()`. Tudo o que grava em mais de uma tabela passa por ela.
- Os repositories recebem `client` como primeiro parâmetro quando participam de uma transação. Fora dela usam o pool.
- **Transação externa (contrato da importação, §7.11):** todo `criar` de um service que pode receber CSV aceita
  `{ client }` como último argumento. Com `client`, ele **não** abre transação própria e usa a de quem chamou.
- Falha de conexão na subida: o servidor registra o erro e encerra com código ≠ 0.

### 7.2 Formato de resposta (`base`)

| Caso | HTTP | Corpo |
|---|---|---|
| Item | 200 / 201 | `{ "dados": { ... } }` |
| Lista | 200 | `{ "dados": [ ... ], "paginacao": { "pagina": 1, "por_pagina": 20, "total": 57 } }` |
| Lista vazia | 200 | `{ "dados": [], "paginacao": { "pagina": 1, "por_pagina": 20, "total": 0 } }` |
| Sem corpo (logout) | 204 | — |
| Erro | 4xx/5xx | `{ "erro": { "codigo": "VALIDACAO", "mensagem": "texto legível", "campos": { "data_fim": "não pode ser antes de data_inicio" } } }` |

Paginação: `?pagina=` (≥ 1, padrão 1) e `?por_pagina=` (1–100, padrão 20). Fora da faixa → 400.

### 7.3 Middleware de erros (`base`)

Classes em `utils/erros.js`, todas derivadas de `ErroAplicacao(status, codigo, mensagem, campos?)`:

| Classe | HTTP | `codigo` |
|---|---|---|
| `ErroValidacao` | 400 | `VALIDACAO` |
| `ErroNaoAutenticado` | 401 | `NAO_AUTENTICADO` |
| `ErroSemPermissao` | 403 | `SEM_PERMISSAO` |
| `ErroNaoEncontrado` | 404 | `NAO_ENCONTRADO` |
| `ErroConflito` | 409 | `CONFLITO` |
| `ErroLimite` | 429 | `MUITAS_TENTATIVAS` |
| qualquer outro | 500 | `ERRO_INTERNO` |

Um módulo pode usar um `codigo` mais específico com o mesmo HTTP (por exemplo `CONTA_PENDENTE`, 403, em `auth`),
desde que documentado na spec dele.

`middlewares/erros.js` (o último `app.use`):
- Converte erros do Postgres: `23505` (unique) → 409; `23503` (FK) → 409 com mensagem "registro vinculado ou
  referência inexistente"; `22P02` / `22007` / `22008` (tipo ou data inválida) → 400; `23514` (check) → 400.
- JSON malformado no corpo (`entity.parse.failed`) → 400. Corpo acima do limite (`entity.too.large`) → 413.
- Rota inexistente em `/api` → 404 no formato padrão.
- Nunca devolve stack, SQL ou mensagem crua do banco ao cliente. No 500, registra o erro completo no log
  (`console.error` por enquanto) e responde só a mensagem genérica.

### 7.4 Validação

- Toda entrada é validada **no service** (rota e controller não validam regra de negócio). O `id` da URL precisa
  ser inteiro positivo, senão 400.
- Campos obrigatórios, tamanhos máximos iguais aos do `VARCHAR`, datas reais em `YYYY-MM-DD`, `data_fim ≥
  data_inicio`, status só da lista permitida, FKs existentes (e ativas, quando a regra pedir).
- Campos desconhecidos no corpo são ignorados. Campos que o servidor preenche sozinho (`id`, `registrado_por`,
  `usuario_id`, `registrado_em`, `data_hora`, `criado_em`, `senha_hash`, `perfil_id` no cadastro público) **nunca**
  são lidos do corpo.
- Todos os erros de campo voltam juntos em `erro.campos`, não um de cada vez.
- Validadores próprios em `utils/validacao.js`, sem biblioteca (Q3).

### 7.5 Filtro de período e unidade

- Listas e dashboards aceitam `?data_inicio=YYYY-MM-DD&data_fim=YYYY-MM-DD&unidade_id=N` (RF14).
  Os dois limites são inclusivos. Se só um vier, o outro fica aberto. `data_fim < data_inicio` → 400.
- Dashboard sem período → mês corrente. A resposta sempre ecoa o período usado.
- Isto substitui o `?periodo=` do plano (Q1). Os presets das telas ("Últimos 7 dias", "30 dias", "6 meses",
  "Este ano") são convertidos em datas **no front**.

### 7.6 Autenticação e permissão (`auth`, Isaac; detalhes em [SPEC-auth.md](SPEC-auth.md))

Contrato que os módulos consomem e que **não pode mudar** sem atualizar esta spec:

```js
const { autenticar, permitir } = require('../middlewares/autenticacao');
// autenticar: sessão válida → req.usuario = { id, nome, perfil } ; senão ErroNaoAutenticado (401)
//             sessão expirada por inatividade (SESSION_TIMEOUT_MINUTES, RNF12) → 401
//             usuário com status ≠ 'ativo' → 401 (relido do banco a cada requisição)
// permitir(...perfis): req.usuario.perfil ∉ perfis → ErroSemPermissao (403)
// perfis (minúsculos, sem acento): 'admin' | 'supervisor' | 'operador' | 'visualizador'
```

- Senha só como hash scrypt com sal (`utils/senha.js`, RNF11). Nunca aparece em resposta nem em log.
- Login, falha de login e logout registram em `log_auditoria` (RNF13).
- **Antes de `auth` ficar pronto:** `middlewares/autenticacao.js` é um stub que define um usuário admin fixo.
  O stub só funciona com `NODE_ENV !== 'production'` e é **substituído** (não estendido) pelo PR do Isaac.
- **Nos testes:** `jest.mock('../../src/middlewares/autenticacao')` com uma versão que lê o perfil de um header de
  teste. O mock só existe em `tests/helpers/`, nunca em `src/`.

**Papel de cada perfil** (decisão Q2):
- **admin:** tudo, inclusive o que é exclusivo dele (usuários, ver e alterar CPF, reabrir registro finalizado,
  criar categoria).
- **supervisor:** gestão. Cria, edita, corrige (RF29), muda status, movimenta e dá baixa em bens, importa CSV,
  consulta a auditoria.
- **operador:** trabalho do dia a dia. Registra beneficiário, voluntário, atendimento, frequência, atividade,
  visita, refeição, reserva de espaço e participação de voluntário. Não corrige nem muda status do que já foi
  registrado (exceção: concluir a própria visita, SPEC-visitas).
- **visualizador:** acompanhamento. Lê dashboards e cadastros sem dado pessoal. **Não** acessa lista, detalhe nem
  histórico de pessoas (beneficiários, voluntários, visitados) (RNF10).

**Matriz de permissões** (✓ = permitido; nos demais casos `permitir` responde 403). Cada spec de módulo detalha as
rotas, mas não pode afrouxar esta tabela.

| Módulo | Ação | admin | supervisor | operador | visualizador |
|---|---|:-:|:-:|:-:|:-:|
| todos | Dashboards (incluindo Início e Institucional) | ✓ | ✓ | ✓ | ✓ ¹ |
| `usuarios` | Listar, criar, editar, inativar, aprovar e definir perfil | ✓ | — | — | — |
| | Ver e alterar o próprio cadastro e a própria senha | ✓ | ✓ | ✓ | ✓ |
| `auditoria` | Consultar o histórico | ✓ | ✓ | — | — |
| `unidades` | Ler | ✓ | ✓ | ✓ | ✓ |
| | Criar, editar, mudar status | ✓ | — | — | — |
| `projetos` | Ler projetos, atividades, categorias, histórico | ✓ | ✓ | ✓ | ✓ |
| | Criar e editar projeto, mudar status | ✓ | ✓ | — | — |
| | Reabrir projeto `concluido`/`cancelado` | ✓ | — | — | — |
| | Criar, editar e concluir atividade | ✓ | ✓ | ✓ | — |
| | Criar categoria | ✓ | — | — | — |
| `beneficiarios` | Ler lista, detalhe, histórico | ✓ | ✓ | ✓ | — |
| | Cadastrar | ✓ | ✓ | ✓ | — |
| | Editar, inativar, vincular a projeto | ✓ | ✓ | — | — |
| | Ver, buscar e alterar CPF completo | ✓ | — | — | — |
| `atendimentos` | Ler lista e detalhe | ✓ | ✓ | ✓ | — |
| | Registrar | ✓ | ✓ | ✓ ² | — |
| | Corrigir (RF29), mudar situação | ✓ | ✓ | — | — |
| | Reabrir `concluido`/`cancelado`, corrigir `cancelado` | ✓ | — | — | — |
| `frequencia` | Ler lista, detalhe, chamada da atividade | ✓ | ✓ | ✓ | — |
| | Registrar chamada | ✓ | ✓ | ✓ | — |
| | Corrigir (RF29) | ✓ | ✓ | — | — |
| `voluntarios` | Ler lista, detalhe, participações | ✓ | ✓ | ✓ | — |
| | Cadastrar voluntário, registrar participação | ✓ | ✓ | ✓ | — |
| | Editar, mudar situação, corrigir participação | ✓ | ✓ | — | — |
| | Ver, buscar e alterar CPF completo | ✓ | — | — | — |
| `espacos` | Ler espaços e utilizações | ✓ | ✓ | ✓ | ✓ |
| | Cadastrar, editar, mudar situação do espaço | ✓ | ✓ | — | — |
| | Reservar e registrar utilização | ✓ | ✓ | ✓ ² | — |
| | Corrigir ou cancelar utilização de outra pessoa | ✓ | ✓ | — | — |
| `patrimonio` | Ler bens e movimentações | ✓ | ✓ | ✓ | ✓ |
| | Cadastrar e editar bem | ✓ | ✓ | — | — |
| | Movimentar (inclusive baixa) | ✓ | ✓ | — | — |
| `visitas` | Ler lista e detalhe | ✓ | ✓ | ✓ | — |
| | Registrar | ✓ | ✓ | ✓ ² | — |
| | Concluir a própria visita (status + resultado, RF02) | ✓ | ✓ | ✓ | — |
| | Editar e mudar status de qualquer visita (RF05) | ✓ | ✓ | — | — |
| `refeicoes` | Ler | ✓ | ✓ | ✓ | ✓ |
| | Registrar | ✓ | ✓ | ✓ ² | — |
| | Corrigir (RF10) | ✓ | ✓ | — | — |
| `importacao-csv` | Prévia, importar, consultar o histórico | ✓ | ✓ | — | — |

¹ Para o visualizador, as tabelas dos dashboards **omitem as colunas pessoais** (nome e CPF de beneficiário e de
voluntário, nome do visitado). Elas não aparecem em `tabela.colunas` nem em `tabela.linhas`. KPIs e gráficos são
iguais para todos os perfis.
² O operador sempre registra em seu próprio nome (`responsavel_id = req.usuario.id`).

**Limitação conhecida:** o banco não liga usuário a unidade (P16, adiada). Então nenhuma permissão é restrita por
unidade: um supervisor gerencia registros de todas as unidades.

### 7.7 Dados pessoais (RNF10)

- O CPF (de beneficiário e de voluntário) é guardado sem máscara (11 dígitos). Para qualquer perfil diferente de
  `admin` ele sai **mascarado** em toda resposta (lista, detalhe, histórico, tabela de dashboard, prévia de CSV):
  `***.456.789-**`. A máscara é aplicada no service.
- Busca por CPF só para `admin`. Para os outros perfis o filtro `cpf` → 403.
- O visualizador não recebe dado pessoal de pessoas em nenhuma rota (matriz em §7.6).
- Logs de erro e `log_auditoria.detalhes` guardam o CPF já mascarado. Senha, hash e token nunca entram no log.

### 7.8 Auditoria (`base`, RNF13, RF29)

`registrarAuditoria(client, { usuarioId, acao, entidade, entidadeId, detalhes })` grava em `log_auditoria`
**dentro da mesma transação** da alteração. A consulta fica no módulo `auditoria` (SPEC-auditoria).
- `acao`: `criar`, `editar`, `corrigir`, `alterar_status`, `movimentar`, `importar`, `aprovar`, `login`,
  `login_falhou`, `logout`, `redefinir_senha`.
- `detalhes`: JSON em texto, `{ "antes": {...}, "depois": {...} }`, só com os campos que mudaram.
- Se a auditoria falhar, a alteração toda falha (rollback). Exceção: `login_falhou` é gravado fora de transação.

### 7.9 Exclusão e status

- Não existe rota `DELETE` em nenhum módulo. "Excluir" é inativar via `PATCH /:id/status`, ou o equivalente
  descrito na spec do módulo (movimentação de baixa, correção, cancelamento).
- Status só com os valores da tabela do CONTRIBUTING, que agora inclui os valores da P10 e da P18.

### 7.10 Dashboards

`GET /api/dashboard/<module-id>?data_inicio=&data_fim=&unidade_id=` (só leitura, todos os perfis). A resposta é
montada pelo helper `utils/dashboard.js` (Saulo, S3):

```json
{
  "periodo": { "data_inicio": "2026-11-01", "data_fim": "2026-11-30", "unidade_id": null },
  "atualizado_em": "2026-11-08T14:03:00Z",
  "sem_dados": false,
  "kpis": [ { "chave": "total_atendimentos", "rotulo": "Atendimentos realizados", "valor": 128, "unidade_medida": "atendimentos" } ],
  "graficos": [ { "chave": "por_mes", "titulo": "Atendimentos por mês", "tipo": "barra",
                  "series": [ { "rotulo": "2026-10", "valor": 97 }, { "rotulo": "2026-11", "valor": 31 } ] } ],
  "tabela": { "colunas": ["data", "beneficiario", "tipo", "situacao"], "linhas": [ ... até 10 ... ] }
}
```

- Toda agregação é feita no banco (`COUNT`, `SUM`, `GROUP BY`), nunca em JS sobre listas inteiras.
- **Sem dados (RNF16):** `sem_dados: true`, `series: []`, `linhas: []`. Contagens reais valem `0`. Taxas e médias
  sem denominador valem `null`, **nunca 0 nem valor inventado**.
- `rotulo` e `unidade_medida` são obrigatórios em todo KPI (RNF14).
- Campos opcionais de KPI, usados só pelo `dashboard-geral`: `valor_anterior`, `variacao_percentual` (RF17) e
  `detalhe` (caminho do dashboard do módulo, RF16).
- `tipo` de gráfico: `barra`, `linha`, `pizza`.
- Meta de desempenho (RNF06): ≤ 500 ms com 50 mil linhas na tabela principal, no banco local (com a P11).

### 7.11 Contrato de importação (`importacao-csv` × módulos de destino)

Cada service que recebe CSV (lista na D11) exporta, além das funções normais:

```js
// Valida uma linha já convertida em objeto (campos com o nome das colunas da API). Não grava.
// Devolve {} se a linha é válida, ou { campo: 'mensagem' } com todos os erros.
validarImportacao(dados, usuario, { client }) → Promise<Object>

// Grava usando a transação do importador. Mesmas regras do POST normal.
criar(dados, usuario, { client }) → Promise<Object>
```

- Uma linha importada passa pelas **mesmas** regras de uma linha digitada (RNF08). Um teste de cada módulo prova isso.
- O importador traduz as **chaves naturais** do CSV (código, CPF, nome de unidade) em ids antes de chamar o
  service. A tabela de colunas aceitas por destino está na SPEC-importacao-csv.

## 8. Estratégia de testes

| Nível | Onde | O que cobre |
|---|---|---|
| Unitário | `tests/unit/<modulo>.service.test.js` | Regras do service com o repository mockado: validação, transições de status, máscara de CPF, cálculo de taxas, quem pode o quê |
| Integração | `tests/integration/<modulo>.routes.test.js` | Supertest + banco `DATABASE_URL_TEST` real: rota → banco, 401/403/400/404/409, transação com rollback, caso sem dados |

- O banco de teste é recriado no `globalSetup` do Jest (aplica `migrations/*.sql` em ordem). Cada arquivo de teste
  roda `TRUNCATE ... RESTART IDENTITY CASCADE` no `beforeEach` e cria os seus dados por fábricas em `tests/helpers/`.
- Testes **nunca** apontam para `DATABASE_URL`. O helper aborta se `NODE_ENV !== 'test'`.
- **Mínimo por rota:** caminho feliz; 401 sem sessão; 403 para cada perfil não permitido; 400 por regra de validação;
  404 com id inexistente; 409 quando houver unicidade. **Por dashboard:** período com dados conhecidos (valores
  exatos) e período vazio (`sem_dados`, taxas `null`).
- **Transações:** pelo menos um teste por operação de várias tabelas que força a falha da segunda escrita e
  confirma que a primeira foi desfeita.
- **Cobertura:** ≥ 80% de linhas em `src/services/` e `src/utils/` (`npm run test:coverage`). Não é um gate de CI
  por enquanto (não há CI).

## 9. Limites

**Sempre**
- Seguir rota → controller → service → repository. SQL só em `repositories/`.
- Usar consultas parametrizadas. Ordenação e filtros dinâmicos só a partir de listas permitidas.
- Aplicar `autenticar` + `permitir` em toda rota (exceto `/api/health` e as rotas públicas de `auth` e `usuarios`).
- Gravar em mais de uma tabela dentro de `comTransacao`.
- Rodar `npm test` sem falhas antes de abrir um PR. Uma branch por módulo (`feature/<module-id>`). PR revisado por outro membro.
- Documentar cada rota no README (método, caminho, exemplo de entrada e de saída).
- Atualizar a spec do módulo **antes** de mudar o comportamento combinado.

**Perguntar antes**
- Qualquer migration nova ou mudança de esquema além das já aprovadas na §10.
- Adicionar dependências npm além das listadas na §3.
- Mudar o contrato comum (§7): formato de resposta, erros, auth, dashboards, importação.
- Mudar a matriz de permissões.
- Rotas fora do padrão `/api/<module-id>` (as exceções aprovadas estão nas specs: `/api/atividades`,
  `/api/categorias`, `/api/auth`, `/api/perfis`).

**Nunca**
- Fazer commit de `.env`, segredos ou dados reais de pessoas (inclusive em fixtures de teste).
- Concatenar entrada do usuário em SQL.
- Devolver senha, hash, token ou CPF sem máscara para quem não é admin.
- Apagar registros com vínculos (`DELETE`). Use inativação.
- Editar uma migration que já está na `main`.
- Fazer push direto na `main`, aprovar o próprio PR, ou remover ou pular testes que falham sem combinar com o grupo.
- Inventar valores em dashboards quando não há dados.
- Deixar o stub de autenticação ativo em produção.
- Aceitar perfil vindo do cadastro público ou importar usuários por CSV.

## 10. Pendências de banco

Aprovadas pelo grupo em 10/11/2026, **exceto as marcadas "nova"**, que surgiram depois (P17, P18) e precisam só de
confirmação na revisão das specs S0/I0. Cada item vira uma migration própria (`00N_<nome>.sql`). A numeração está
em [tasks/todo.md](tasks/todo.md) (E2). Nada é implementado antes da migration estar na `main`.

| # | Pendência | Decisão | Situação | Afeta |
|---|---|---|---|---|
| P1 | Não existe vínculo **beneficiário ↔ projeto** | Nova tabela `beneficiario_projeto (beneficiario_id FK, projeto_id FK, data_entrada DATE NOT NULL, data_saida DATE NULL, PK (beneficiario_id, projeto_id))`. Sair = preencher `data_saida` | ✅ aprovada | beneficiarios, atendimentos, frequencia, projetos |
| P2 | Rastrear **quem corrigiu** frequência e atendimento (RF29) | Sem mudança de esquema: `log_auditoria` com o formato da §7.8 | ✅ aprovada (sem migration) | atendimentos, frequencia, base |
| P3 | Não há tabela de **sessão** (RNF12) | Tabela no formato exigido pelo `connect-pg-simple`: `sessao (sid VARCHAR PRIMARY KEY, sess JSON NOT NULL, expire TIMESTAMP(6) NOT NULL)` + índice em `expire`. A coluna se chama `expire`, e não `expira_em`, porque a biblioteca exige esse nome | ✅ aprovada | auth |
| P4 | `usuario.ativo` é boolean | Expandir e contrair: `status VARCHAR(20) NOT NULL DEFAULT 'ativo'` + CHECK (`ativo`, `inativo`, `pendente`), preenchido a partir de `ativo`. `ativo` é removido numa migration seguinte | ✅ aprovada | usuarios, auth |
| P5 | `indicador`, `resultado_indicador`, `relatorio` sem uso | (a) RF31–RF34 atendidos pelos dashboards calculando na hora (`unidades`, `dashboard-geral`); as tabelas ficam sem uso. (b) RF18, RF30, RF35–RF38 e RF44 vão para o módulo `relatorios`, **fora desta rodada** | ✅ aprovada | unidades, dashboard-geral, relatorios |
| P6 | `unidade.ativa` é boolean | Mesmo esquema da P4: `status` (`ativa`, `em_manutencao`, `inativa`) | ✅ aprovada | unidades |
| P7 | `visita` sem `tipo` nem `status` | `tipo VARCHAR(40) NOT NULL` (`domiciliar`, `institucional`, `tecnica`, D10) e `status VARCHAR(20) NOT NULL DEFAULT 'agendada'` + CHECK | ✅ aprovada | visitas |
| P8 | `refeicao` só tem `quantidade_servida` | `beneficiarios_atendidos INTEGER` e `desperdicio_kg DECIMAL(8,2)`, em quilos | ✅ aprovada | refeicoes |
| P9 | `utilizacao_espaco` sem status | `status VARCHAR(20) NOT NULL DEFAULT 'confirmada'` + CHECK. Valores na P18 | ✅ aprovada | espacos |
| P10 | Valores sem padrão | Estado de conservação `novo`/`bom`/`regular`/`ruim`; movimentação `transferencia`/`manutencao`/`retorno_manutencao`/`baixa`; tipos de atendimento `social`/`psicologico`/`pedagogico`/`saude`/`juridico`/`outro`. Tudo no CONTRIBUTING | ✅ aprovada (sem migration) | patrimonio, atendimentos |
| P11 | Faltam índices | Índices da lista original + `visita(unidade_id, data)`, `refeicao(unidade_id, data)`, `utilizacao_espaco(espaco_id, data)`, `participacao_voluntario(atividade_id)`, `log_auditoria(entidade, entidade_id)`, `log_auditoria(data_hora)` | ✅ aprovada | todos |
| P12 | Nenhum status tem CHECK | Uma migration com `CHECK (col IN (...))` para cada status do CONTRIBUTING, aplicada **depois** das P4, P6, P7, P9 | ✅ aprovada | todos |
| P13 | `beneficiario` sem data de cadastro | `criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP` | ✅ aprovada | beneficiarios |
| P14 | `beneficiario.ativo` boolean | Mantém o boolean. A API expõe `status: ativo \| inativo`. Linha nova no CONTRIBUTING | ✅ aprovada (sem migration) | beneficiarios |
| P15 | `atividade.data` aceita nulo | `NOT NULL`, depois de preencher as linhas nulas | ✅ aprovada | projetos, frequencia |
| P16 | `usuario` sem unidade | Restrição por unidade **adiada**. Vale a matriz da §7.6 sem recorte por unidade | ⏸ adiada | auth, todos |
| P17 | `atividade` sem turno (gráfico Manhã/Tarde/Noite da tela de Frequência, D7) | `turno VARCHAR(10) NULL` + CHECK (`manha`, `tarde`, `noite`). Opcional no cadastro de atividade | ✅ aprovada (vinha no plano) | projetos, frequencia |
| P18 | **nova.** Valores sem padrão nos módulos do Saulo e do Isaac | Valores para o CONTRIBUTING: situação do espaço `disponivel`/`em_manutencao`/`inativo`; tipo de espaço `sala`/`auditorio`/`quadra`/`cozinha`/`refeitorio`/`outro`; utilização `confirmada`/`realizada`/**`cancelada`**; tipo de refeição `cafe_da_manha`/`almoco`/`lanche`/`jantar`; status de importação `concluida`/`falhou`. O CHECK da utilização (P9) inclui `cancelada` | 🟡 a confirmar (S0/I0) | espacos, refeicoes, importacao-csv |

## 11. Divergências

Todas aprovadas pelo grupo em 10/11/2026 com a proposta abaixo.

| # | Divergência | Decisão | Situação |
|---|---|---|---|
| D1 | `docs/` vs `Docs/`: os links do README e do `migrations/README.md` apontam para `docs/`, mas a pasta é `Docs/` | Renomear para `docs/` em um PR próprio (`docs/renomeia-pasta-docs`). No Windows: `git mv Docs docs_tmp && git mv docs_tmp docs` | ✅ aprovada, a fazer (E2) |
| D2 | O plano fala em 26 tabelas, mas o esquema tem 25 | A tabela que faltava é a de vínculo beneficiário ↔ projeto (P1). Corrigir o plano para "25 tabelas no v3, 26 com a P1" | ✅ aprovada |
| D3 | `situacao` vs `status` nas colunas | Colunas mantidas. A rota é sempre `/:id/status`, e o campo JSON tem o nome da coluna | ✅ aprovada |
| D4 | Não há RF para cadastrar patrimônio nem beneficiário | Manter o CRUD do plano. Registrar o RF que falta no documento de requisitos | ✅ aprovada |
| D5 | RF52 (login) está como Desejável | Tratar como Essencial. Corrigir no documento de requisitos | ✅ aprovada |
| D6 | Tabela da tela de Frequência: linha por data + projeto com % | Dashboard de frequência usa **uma linha por atividade** (data, projeto, atividade, % presença, % falta), sem dado pessoal. SPEC-frequencia atualizada | ✅ aprovada |
| D7 | Gráfico Manhã/Tarde/Noite sem dado de turno | P17 (`atividade.turno`). Atividade sem turno entra como "Não informado" | ✅ aprovada |
| D8 | CSV de frequência com percentuais agregados | CSV de frequência é **uma linha por beneficiário por atividade** (SPEC-importacao-csv). O front de Frequência muda o modelo de CSV | ✅ aprovada |
| D9 | Cadastro público escolhe o próprio perfil e não tem nome | Tela sem escolha de perfil e com campo nome. O servidor ignora qualquer perfil no cadastro público. O admin define o perfil na aprovação | ✅ aprovada |
| D10 | Tabela de Visitas com período e status de projeto | Data única e status `agendada`/`realizada`/`cancelada`. Tipos `domiciliar`, `institucional`, `tecnica` | ✅ aprovada |
| D11 | Destinos de CSV incluem Usuários e "Institucional" | Destinos permitidos: `visita`, `refeicao`, `beneficiario`, `atendimento`, `frequencia`, `projeto`, `voluntario`, `patrimonio`. Usuários e "Institucional" saem das telas | ✅ aprovada |
| D12 | Item "Histórico" do menu sem back-end | Novo módulo `auditoria` (Isaac), só leitura, admin e supervisor | ✅ aprovada |

## 12. Critérios de sucesso (back-end)

- [ ] Cada dono revisou a spec dos próprios módulos (S0, I0), e as Questões em aberto estão respondidas ou adiadas.
- [ ] Todos os módulos atendem aos critérios de sucesso da própria spec.
- [ ] `npm test` passa do zero em uma máquina limpa (banco de teste recriado com todas as migrations), e a cobertura de services e utils está ≥ 80%.
- [ ] Nenhuma rota protegida responde sem `autenticar`. Para cada rota existe um teste de 401 e um de 403.
- [ ] Nenhuma resposta para perfil ≠ admin contém um CPF de 11 dígitos sem máscara (teste de varredura).
- [ ] O visualizador recebe 403 em toda rota de lista, detalhe ou histórico de pessoas, e as tabelas de dashboard dele não trazem nome nem CPF.
- [ ] Toda correção (RF29), movimentação de bem e importação gera a auditoria correspondente na mesma transação.
- [ ] Os 11 dashboards devolvem valores exatos para dados de fixture conhecidos e `sem_dados: true` com taxas `null` para um período vazio.
- [ ] O stub de autenticação não existe mais em `src/`.
- [ ] As rotas estão documentadas no README.

## 13. Decisões e questões em aberto

### Decididas

| # | Decisão | Quando |
|---|---|---|
| Q1 | Filtro de período = `?data_inicio=&data_fim=` (§7.5) | 08/11 |
| Q2 | Matriz de permissões (§7.6), estendida a todos os módulos em 10/11 | 08/11 |
| Q3 | Validadores próprios em `utils/validacao.js`, sem biblioteca | 10/11 |
| Q4 | Tipos de atendimento: lista fechada da P10 | 10/11 |
| Q5 | `registrarAuditoria` fica em `base` (Saulo). Quem precisar antes (George na T15) escreve e o Saulo revisa | 10/11 |
| Q6 | Formato de resposta e erro da §7.2/§7.3 é o oficial | 10/11 |
| FR1 | A falta justificada entra no denominador da taxa de frequência | 08/11 |
| PJ4 | `/api/atividades` e `/api/categorias` aprovadas como exceção à regra `/api/<module-id>` | 08/11 |
| D6–D12 | Decisões das divergências encontradas nas telas (§11) | 10/11 |

### Em aberto

| # | Questão | Proposta atual |
|---|---|---|
| Q7 | Quem implementa `base` (T1–T4 do George = S1–S3 do Saulo)? | Saulo, que é o dono no plano do grupo. O George adianta se o Saulo ainda não tiver começado quando a T0 terminar |
| Q8 | Envio de e-mail da recuperação de senha (SPEC-usuarios) | Em desenvolvimento, o link sai no log do servidor. Envio real (SMTP) fica para depois, com dependência combinada |
| Q9 | Front servido pela própria API (mesma origem) ou separado (CORS)? | Mesma origem: a API serve o build de `frontend/` (`frontend/dist`) como arquivos estáticos (SPEC-auth). Evita CORS e cookies entre sites |
