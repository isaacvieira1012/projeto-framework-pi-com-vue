# Plano de implementação: back-end (grupo todo)

> Atualizado em 10/11/2026 · fontes: [SPEC.md](../SPEC.md) e as 15 `SPEC-<modulo>.md`, o plano do grupo
> (`Docs/Plano_Backend_Gestao_e_Indicadores.pdf`), os requisitos (`Docs/REQUISITOS DO SISTEMA 2.pdf`) e as telas em `frontend/`.
> Tarefas detalhadas: [todo.md](todo.md)

## Visão geral

O back-end tem 16 módulos nesta rodada (mapa na SPEC.md §2; `relatorios` fica para depois), divididos entre três pessoas:

| Membro | Módulos | Dashboards | IDs no todo |
|---|---|---|---|
| **Saulo** | `base`, `unidades`, `voluntarios`, `espacos`, `importacao-csv`, `dashboard-geral` | Início, Institucional, Unidades, Voluntários, Espaços | S0–S9 |
| **Isaac** | `auth`, `usuarios`, `auditoria`, `visitas`, `refeicoes` | Visitas, Refeições | I0–I9 |
| **George** | `projetos`, `beneficiarios`, `atendimentos`, `frequencia`, `patrimonio` | Beneficiários, Atendimentos, Frequência, Patrimônio | T0–T28 |
| **Todos** | migrations, contratos, integração e testes finais | — | E1–E6 |

Todos os módulos já têm spec. As do Saulo e do Isaac foram escritas pelo George a partir das decisões da E1; cada
dono revisa as suas (S0, I0) antes do código.

## Estado atual (10/11/2026)

| Item | Situação |
|---|---|
| Estrutura do repositório, `.env.example`, README, CONTRIBUTING | ✅ |
| Specs de todos os módulos + SPEC.md com regras comuns, matriz de permissões e contratos | ✅ (as do Saulo e do Isaac aguardam revisão do dono) |
| E1: pendências P1–P15 e P17 aprovadas, P16 adiada, divergências D1–D12 aprovadas | ✅ |
| CONTRIBUTING com todos os valores fixos (status, tipos, turnos) | ✅ (valores da P18 a confirmar) |
| Telas do front (login, cadastro, recuperar senha, Visitas, Institucional, Frequência em Vue) | ✅ protótipos com dados fixos |
| Migrations 002–015 (E2) | ❌ |
| `base`, `auth` e todos os módulos | ❌ (o back-end ainda é só o esqueleto com `/api/health`) |
| PostgreSQL na máquina do George | ❌ (T0) |

## Caminho crítico

```
T0 ambiente ─► S1–S3/T1–T4 base ─► I1 perfis ─► I2 auth (apaga o stub)
                     │                                  │
                     ├─► E2 migrations (cada uma antes da fatia que a usa)
                     │
                     ├─► S4 unidades ─► I6 visitas, I7 refeições, S6 espaços
                     │
                     └─► T5–T8 projetos e atividades ─► S5 voluntários, S6 espaços
                              │
                              └─► T11–T13b beneficiários ─► T14–T19 atendimentos e frequência ─► T20
                                                                    │
       T28 + S5 + I6 + I7 (contratos de importação) ────────────────┴─► S7 importação CSV
       T24–T27 + S8 + I8 (dashboards dos módulos) ──────────────────────► S9 Início e Institucional ─► E4 ─► E5 ─► E6
```

**O que mais trava agora:**
1. **`base` (S1–S3 = T1–T4).** Todo o resto depende dela. A Q7 decide quem implementa. A proposta é: o Saulo, e o
   George adianta se o Saulo não tiver começado quando a T0 terminar.
2. **I2 (`auth`).** Até ela entrar, todos usam o stub da T3.
3. **Atividades (T8).** O Saulo precisa delas para voluntários e espaços.

## Ordem por etapa

| Etapa | Saulo | Isaac | George | Todos |
|---|---|---|---|---|
| 0 Preparação | S0 revisar specs | I0 revisar specs, I1 perfis e admin | T0 ambiente | ✅ E1 |
| 1 Fundação | S1–S3 base (ou revisa T1–T4), S4 unidades | I2 auth | T5–T10 projetos, T11–T13b beneficiários | E2 migrations 002–008 |
| 2 Cadastros | S5 voluntários | I3 usuários, I4 cadastro e aprovação, I5 recuperação, I9 auditoria | T14–T19 atendimentos e frequência, T20 histórico | E2 migrations 009–011 |
| 3 Demais | S6 espaços, S7 importação CSV | I6 visitas, I7 refeições | T21–T23 patrimônio, T28 importação | E2 migration 012 |
| 4 Dashboards | S8, depois S9 (por último) | I8 | T24–T27 | E2 migrations 013–015, D1 |
| 5 Integração | E4: ligar telas e testar CSV | E4: perfis e sessão | E4: filtros e sem dados | E5, E6 |

## Decisões de arquitetura

- **Contratos fixos na SPEC.md §7:** resposta, erro, auth, dashboard e importação. Mudança só depois de atualizar a
  SPEC.md e combinar com o grupo.
- **Stub de auth até a I2.** Só funciona fora de produção. A I2 o **apaga**, mantendo o contrato.
- **Helper de dashboard e `registrarAuditoria` ficam em `base` (Saulo).** Quem precisar antes escreve e o Saulo revisa (Q5).
- **Importação reusa as regras dos módulos:** cada service de destino expõe `validarImportacao` e `criar(..., { client })`
  (SPEC.md §7.11). O importador abre uma transação para o arquivo inteiro.
- **Importação sem biblioteca de upload:** o front envia o texto do CSV (`text/csv`, ≤ 10 MB).
- **Hash de senha com `crypto.scrypt` nativo.** As únicas dependências novas são `express-session` e `connect-pg-simple`.
- **Front servido pela própria API** (Q9, proposta): mesma origem, sem CORS.
- **Migrations "expandir e contrair"** para `usuario.ativo` e `unidade.ativa`: a coluna nova entra antes e a antiga
  só sai depois que o módulo estiver mesclado (014, 015).
- **Nenhum código aponta para tabela ou coluna antes da migration estar na `main`.**

## Riscos e mitigações

| Risco | Impacto | Mitigação |
|---|---|---|
| Specs do Saulo e do Isaac escritas por outra pessoa | Médio: podem não refletir o que eles pensavam | S0 e I0 obrigatórias antes do código. A versão revisada vale |
| Duas pessoas escrevendo `base` | Alto: conflito de merge | Q7 decidida antes da T1/S1 |
| Dois PRs com o mesmo número de migration | Médio | Numeração fixa na E2 |
| O stub de auth chegar à produção | Alto | Só com `NODE_ENV !== 'production'`, teste de 401 em produção, a I2 o apaga |
| Números diferentes entre o Início e os dashboards dos módulos | Médio (RNF09) | Teste de consistência na S9 |
| Recuperação de senha sem e-mail | Médio | Link no log em desenvolvimento (Q8). SMTP depois |
| Sem PostgreSQL local | Alto para quem não tem | T0 (George). Cada membro confirma o ambiente rodando |

## Questões em aberto

| # | Questão | Proposta | Quem decide |
|---|---|---|---|
| Q7 | Quem implementa `base`? | Saulo, e o George adianta se o Saulo não tiver começado | Saulo e George |
| Q8 | E-mail da recuperação de senha | Link no log em desenvolvimento | Isaac (I0) |
| Q9 | Front servido pela API? | Sim | Isaac (I0), com o front |
| P18 | Valores novos (espaço, reserva `cancelada`, refeição, importação) | Os do CONTRIBUTING | Saulo e Isaac (S0, I0) |
| — | Onde commitar | PR `docs/specs-e-plano-completos` a partir da `main` | George |
