# Migrations

Cada mudança no banco vira um arquivo SQL numerado, aplicado em ordem:

```
001_esquema_inicial.sql   ← cópia de docs/banco_drawdb_v3.sql (25 tabelas)
002_<descricao>.sql       ← próxima mudança
```

Regras:

- **Nunca edite uma migration que já foi para a `main`.** Para corrigir, crie a próxima (`00N_...`).
- Toda migration nova precisa ser combinada com o grupo antes, e o pull request dela precisa de revisão.
- Use nomes curtos em `snake_case`, por exemplo `002_status_usuario_unidade.sql`.
- Envolva a migration em `BEGIN; ... COMMIT;`, para ela entrar inteira ou não entrar.

## Como aplicar

Os testes aplicam todas as migrations sozinhos, do zero, no banco de teste (`npm test`). No banco de
desenvolvimento, aplique cada uma com o `psql`, em ordem de número:

```bash
psql -d gestao_indicadores -f migrations/008_atividade_data_turno.sql
```

No Windows, o `psql` lê o arquivo como WIN1252 e corrompe os acentos sem dar erro. Por isso, toda migration com
texto acentuado começa com `SET client_encoding = 'UTF8';` (veja a 002).

## Numeração combinada (E2)

Os números já estão reservados para que dois PRs nunca usem o mesmo. Nenhuma migration depende de outra que
ainda não existe, então a ordem de criação pode ser diferente da ordem de número.

| Nº | Arquivo | Pendência | Situação |
|---|---|---|---|
| 001 | `001_esquema_inicial.sql` | banco v3 (25 tabelas) | ✅ |
| 002 | `002_perfis_iniciais.sql` | Etapa 0 (I1): os 4 perfis | ✅ |
| 003 | `003_usuario_status.sql` | P4 (expandir) | ✅ |
| 004 | `004_sessao.sql` | P3 | ✅ |
| 005 | `005_unidade_status.sql` | P6 (expandir) | ✅ |
| 006 | `006_beneficiario_projeto.sql` | P1 | ✅ |
| 007 | `007_beneficiario_criado_em.sql` | P13 | ✅ |
| 008 | `008_atividade_data_turno.sql` | P15, P17 | ✅ |
| 009 | `009_visita_tipo_status.sql` | P7 | ✅ |
| 010 | `010_refeicao_campos.sql` | P8 | ✅ |
| 011 | `011_utilizacao_espaco_status.sql` | P9 + P18 (`cancelada`) | ✅ |
| 012 | `012_indices.sql` | P11 | ✅ |
| 013 | `013_checks_status.sql` | P12 | ✅ |
| 014 | `014_usuario_remove_ativo.sql` | P4 (contrair) | ✅ |
| 015 | `015_unidade_remove_ativa.sql` | P6 (contrair) | ✅ |
| 016 | `016_unidade_criado_em.sql` | Dashboard Unidades (evolução) | ✅ |
| 017 | `017_patrimonio_criado_em.sql` | Dashboard Patrimônio (evolução e cadastros) | ✅ |
| 018 | `018_refeicao_producao_kg.sql` | Dashboard Refeições (desperdício em %) | ✅ |
| 019 | `019_relatorios_arquivos.sql` | Módulo relatorios: CSV exportado e original importado guardados | ✅ |
| 020 | `020_indices_e_unicidade.sql` | Índices adicionais de FKs/sessões e unicidade contra corridas | ✅ |

**Expandir e contrair (003/014 e 005/015):** a coluna `status` entra primeiro e o código passa a usar só ela.
As colunas booleanas antigas (`usuario.ativo`, `unidade.ativa`) ficam no banco, sem uso, até as migrations
014 e 015 as removerem.

## Diferenças entre o banco v3 e o plano de back-end que ainda faltam

| Tabela | Situação atual | O que o plano espera | Migration |
|---|---|---|---|
| `utilizacao_espaco` | sem status | `confirmada`, `realizada`, `cancelada` | 011 |
