# Spec: `auditoria`

> Módulo do mapa em [SPEC.md](SPEC.md) · dono: **Isaac** (D12) · depende de: `auth`
> Herda stack, comandos, estrutura, estilo, testes e limites do [SPEC.md](SPEC.md) §3–§9.
> Branch: `feature/auditoria` · Etapa 2 do plano
> Escrita pelo George em 10/11/2026. **O Isaac revisa antes do código (I0).**

## Objetivo

Atender a tela "Histórico" do menu (D12): consultar quem fez o quê e quando no sistema (RNF13 rastreabilidade).
O módulo **só lê**. A gravação é feita por `registrarAuditoria` (SPEC.md §7.8) nos outros módulos.

## Tabelas

`log_auditoria` (leitura) + `usuario` (nome de quem fez). Índices da P11.

## Rotas

| Método | Caminho | Perfis | Descrição |
|---|---|---|---|
| GET | `/api/auditoria` | admin, supervisor | Lista paginada, mais recentes primeiro. Filtros: `usuario_id`, `acao`, `entidade`, `entidade_id`, `data_inicio`/`data_fim` (por `data_hora`) |
| GET | `/api/auditoria/:id` | admin, supervisor | Detalhe com `detalhes` convertido de texto para objeto |

**Item:**
```json
{ "id": 812, "data_hora": "2026-11-10T13:02:11Z", "usuario": { "id": 4, "nome": "Ana" },
  "acao": "corrigir", "entidade": "frequencia", "entidade_id": 402,
  "detalhes": { "antes": { "status": "falta" }, "depois": { "status": "falta_justificada" } } }
```

## Regras

1. Sem rotas de escrita. O log é imutável pela API.
2. `acao` e `entidade` só aceitam valores da lista da SPEC.md §7.8 e os nomes de tabela. Outro valor → 400.
3. `detalhes` que não for JSON válido (linhas antigas) volta como texto em `detalhes_texto`, sem quebrar a lista.
4. `login_falhou` traz o e-mail tentado. Ele aparece só para admin. Para o supervisor, o e-mail vai mascarado
   (`a***@dominio.com`).
5. O período padrão da lista é os últimos 30 dias, para a consulta não varrer a tabela inteira.

## Testes

- Integração: operador e visualizador → 403; filtros isolados e combinados; ordem por `data_hora` desc; `detalhes` inválido não quebra; e-mail de `login_falhou` mascarado para o supervisor.

## Critérios de sucesso

- [ ] A tela "Histórico" consegue listar as correções de frequência e de atendimento (RF29) e os acessos (RNF13).
- [ ] Nenhuma rota de escrita existe.

## Questões em aberto (para o Isaac)

| # | Questão | Proposta |
|---|---|---|
| AD1 | O supervisor vê os logs de login de outras pessoas? | Sim, com o e-mail de `login_falhou` mascarado |
