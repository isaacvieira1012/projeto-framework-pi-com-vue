# Spec: `importacao-csv`

> Módulo do mapa em [SPEC.md](SPEC.md) · dono: **Saulo** · depende de: os módulos das tabelas de destino
> Herda stack, comandos, estrutura, estilo, testes e limites do [SPEC.md](SPEC.md) §3–§9.
> Branch: `feature/importacao-csv` · Etapa 3 do plano
> Escrita pelo George em 10/11/2026 a partir do plano do grupo e das telas. **O Saulo revisa antes do código (S0).**

## Objetivo

Atender o botão "Enviar CSV" das telas: o usuário escolhe a tabela de destino, vê uma prévia de 5 linhas com os
erros e importa o arquivo inteiro em uma única transação, sempre passando pelas mesmas regras dos cadastros.

Fonte: plano do grupo (Etapa 3: "upload, validação, prévia de 5 linhas, lista de tabelas permitidas, inserção em
transação e registro em importacao_csv"), D8, D11 e o contrato da SPEC.md §7.11.

## Tabelas

`importacao_csv` (status `concluida` / `falhou`, P18) e `log_auditoria`. As tabelas de destino são gravadas pelos
services dos módulos donos, nunca direto por este módulo.

## Envio do arquivo (sem biblioteca de upload)

O front já lê o arquivo no navegador (`file.text()`). Ele envia o **texto** do CSV no corpo:

```
POST /api/importacao/previa?tabela=beneficiario
Content-Type: text/csv; charset=utf-8
X-Nome-Arquivo: beneficiarios-outubro.csv

nome;data_nascimento;cpf;contato
Maria Souza;2012-04-09;123.456.789-09;(88) 99999-0000
...
```

`express.text({ type: 'text/csv', limit: '10mb' })` só nestas rotas. Corpo maior → 413 (o mesmo limite de 10 MB das telas).

## Rotas

| Método | Caminho | Perfis | Descrição |
|---|---|---|---|
| GET | `/api/importacao/tabelas` | admin, supervisor | Tabelas permitidas e as colunas aceitas de cada uma (para o select e a ajuda da tela) |
| POST | `/api/importacao/previa?tabela=` | admin, supervisor | Lê e valida **sem gravar**. Devolve cabeçalho, as 5 primeiras linhas, total de linhas e os erros por linha |
| POST | `/api/importacao?tabela=` | admin, supervisor | Valida tudo de novo e importa em uma transação. Tudo ou nada |
| GET | `/api/importacao` | admin, supervisor | Histórico de `importacao_csv`, paginado |

**Resposta da prévia:**
```json
{ "dados": {
  "tabela": "beneficiario", "nome_arquivo": "beneficiarios-outubro.csv", "total_linhas": 312,
  "cabecalho": ["nome", "data_nascimento", "cpf", "contato"],
  "linhas_previa": [ { "linha": 2, "valores": { "nome": "Maria Souza", "cpf": "***.456.789-**" } } ],
  "erros": [ { "linha": 7, "campos": { "cpf": "CPF inválido" } } ],
  "valido": false } }
```

## Regras

1. **Tabelas permitidas (D11):** `visita`, `refeicao`, `beneficiario`, `atendimento`, `frequencia`, `projeto`,
   `voluntario`, `patrimonio`. Qualquer outro valor (inclusive `usuario`) → 400. A lista fica em uma constante que
   mapeia cada tabela para o service do módulo dono.
2. **Leitura (`utils/csv.js`):** UTF-8, BOM removido, delimitador detectado na 1ª linha (`;`, `,` ou tab), aspas
   duplas RFC 4180 (inclusive aspas escapadas e quebra de linha dentro de aspas). Linhas vazias ignoradas.
   Cabeçalho obrigatório. Linha com número de colunas diferente do cabeçalho → erro da linha.
3. **Limites:** no máximo 5000 linhas de dados por arquivo → 400 acima disso.
4. **Colunas:** o cabeçalho é comparado sem acento, sem diferenciar maiúsculas e com espaços trocados por `_`.
   As colunas aceitas de cada tabela estão na seção "Importação CSV" da spec do módulo dono. Coluna desconhecida → 400
   (para o usuário saber que um dado seria perdido). Coluna obrigatória ausente → 400.
5. **Chaves naturais:** o importador traduz `unidade` (nome), `projeto_codigo`, `beneficiario_cpf`,
   `responsavel_email` em ids **antes** de chamar o service. Valor não encontrado → erro da linha.
6. **Validação:** cada linha passa por `validarImportacao` do service dono (SPEC.md §7.11). Os erros acumulam por
   linha. A prévia mostra até 100 erros.
7. **Importação:** se houver **qualquer** erro, nada é gravado (400 com a lista de erros). Sem erros: uma
   `comTransacao` para o arquivo inteiro, chamando `criar(dados, usuario, { client })` linha a linha. Uma falha no
   meio desfaz tudo.
8. **Registro:** toda tentativa de importação grava uma linha em `importacao_csv` (`usuario_id`, `tabela_destino`,
   `nome_arquivo` ≤ 200, `linhas_importadas`, `status`). A linha de sucesso é gravada **dentro** da transação. A de
   falha, **depois** do rollback. Também grava `log_auditoria` `importar`.
9. **Dados pessoais:** a prévia mascara CPF para quem não é admin (SPEC.md §7.7). O conteúdo do arquivo nunca vai para o log.
10. A prévia não guarda o arquivo: a importação recebe o mesmo texto de novo e valida tudo outra vez.

## Testes

- Unitários: `lerCsv` (`;`, `,`, tab, BOM, aspas, aspas escapadas, quebra dentro de aspas, CRLF), normalização do cabeçalho, tradução de chaves naturais.
- Integração: `tabela=usuario` → 400; operador → 403; arquivo de 10 MB + 1 byte → 413; prévia sem gravar nada; uma linha inválida em 50 → nada gravado e erro apontando a linha certa; arquivo válido em 3 destinos (beneficiário, frequência por beneficiário (D8), refeição) → tudo gravado e `importacao_csv` `concluida`; falha forçada na linha N → rollback total e `importacao_csv` `falhou`; prévia com CPF mascarado para o supervisor.

## Critérios de sucesso

- [ ] Uma linha importada passa pelas mesmas regras de uma digitada (testes de contrato nos services de destino, T28 e equivalentes do Saulo e do Isaac).
- [ ] Importação atômica comprovada por teste.
- [ ] As três telas que têm "Enviar CSV" funcionam com a API (E4), sem os destinos removidos (Usuários, "Institucional").

## Questões em aberto (para o Saulo)

| # | Questão | Proposta |
|---|---|---|
| IM1 | Enviar o texto do CSV (sem biblioteca de upload) em vez de `multipart/form-data`? | Sim |
| IM2 | Limite de 5000 linhas por arquivo? | Sim |
| IM3 | Coluna desconhecida bloqueia o arquivo? | Sim |
