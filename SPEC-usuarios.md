# Spec: `usuarios`

> Módulo do mapa em [SPEC.md](SPEC.md) · dono: **Isaac** · depende de: `auth`
> Herda stack, comandos, estrutura, estilo, testes e limites do [SPEC.md](SPEC.md) §3–§9.
> Branch: `feature/usuarios` · Etapa 2 do plano
> Escrita pelo George em 10/11/2026 a partir do plano do grupo e das telas. **O Isaac revisa antes do código (I0).**

## Objetivo

Gerenciar as contas de acesso: cadastro público que espera aprovação, administração de usuários pelo admin, troca
da própria senha e recuperação de senha esquecida.

Requisitos: **RF51** cadastrar usuários, **RF53** editar usuários conforme permissão, **RF54** recuperar senha,
**RF55** níveis de acesso por perfil, **RF56** ativar e desativar usuários.

## Tabelas

`usuario` (com `status`, P4), `perfil`, `recuperacao_senha`, `log_auditoria`.

## Rotas

| Método | Caminho | Acesso | Descrição |
|---|---|---|---|
| POST | `/api/auth/cadastro` | público | Tela de cadastro (D9): `{ "nome", "email", "senha" }` → `201`, status `pendente` |
| POST | `/api/auth/recuperar-senha` | público | `{ "email" }` → **sempre** `202`, exista o e-mail ou não |
| POST | `/api/auth/redefinir-senha` | público | `{ "token", "nova_senha" }` → `204` |
| GET | `/api/auth/sessao/usuario` | autenticado | O próprio cadastro |
| PUT | `/api/auth/sessao/usuario` | autenticado | Edita o próprio `nome` (RF53) |
| PUT | `/api/auth/sessao/senha` | autenticado | `{ "senha_atual", "nova_senha" }` → `204` |
| GET | `/api/usuarios` | admin | Lista paginada. Filtros: `nome` (contém), `email` (contém), `perfil`, `status`. Ordenação: `nome`, `criado_em` |
| GET | `/api/usuarios/:id` | admin | Detalhe (nunca com `senha_hash`) |
| POST | `/api/usuarios` | admin | Cria usuário já `ativo`: `{ nome, email, perfil, senha_provisoria }` |
| PUT | `/api/usuarios/:id` | admin | Edita `nome`, `email`, `perfil` |
| PATCH | `/api/usuarios/:id/status` | admin | `{ "status": "ativo" \| "inativo" }` (RF56) |
| POST | `/api/usuarios/:id/aprovar` | admin | `{ "perfil": "operador" }`: `pendente → ativo` com o perfil escolhido. Grava auditoria `aprovar` |
| GET | `/api/perfis` | autenticado | Lista dos 4 perfis (para os selects do front) |

**Representação:** `{ "id", "nome", "email", "perfil", "status", "ultimo_acesso", "criado_em" }`. Nunca `senha_hash`.

## Regras

1. `nome` obrigatório (≤ 120). `email` válido (≤ 150), guardado em minúsculas e único → 409 "E-mail já cadastrado".
2. **Senha:** mínimo de 8 caracteres, com pelo menos uma letra e um número. Hash pelo `utils/senha.js` (SPEC-auth).
3. **Cadastro público (D9):** o corpo **nunca** define perfil nem status. O usuário entra como `pendente`, com
   perfil `visualizador` como valor provisório (`perfil_id` é NOT NULL). Quem decide o perfil de verdade é o admin
   na aprovação. Campos extras no corpo são ignorados.
4. **Aprovação:** só de usuário `pendente`. O perfil é obrigatório e precisa ser um dos 4. Recusar = `PATCH /status` para `inativo`.
5. **Último admin:** não é possível inativar, nem mudar o perfil, do único admin ativo → 409. O admin também não pode inativar a si mesmo.
6. **Recuperação de senha (RF54):**
   - Gera um token aleatório de 32 bytes (`crypto.randomBytes`). Guarda **só o SHA-256** em
     `recuperacao_senha.token_hash`, com `expira_em = agora + RESET_TOKEN_EXPIRES_MINUTES` (padrão 60).
   - Um novo pedido invalida os tokens anteriores ainda não usados do mesmo usuário.
   - O token vale uma vez só (`usado_em`). Expirado, usado ou inexistente → 400 com a mesma mensagem "Link inválido ou expirado".
   - Só para usuário `ativo`. Para os outros, a resposta é a mesma 202 e nada é gerado.
   - **Envio (Q8):** em desenvolvimento, o link `…/recuperar-senha.html?token=<token>` é escrito no log do servidor.
     O envio por e-mail fica para quando o grupo combinar o SMTP.
   - Limite: 3 pedidos por e-mail por hora (em memória). Acima disso, a resposta continua 202, sem gerar token.
   - Redefinir grava a auditoria `redefinir_senha` e destrói as sessões abertas do usuário.
7. Toda alteração feita pelo admin grava `log_auditoria` (`criar`, `editar`, `alterar_status`, `aprovar`) com o que
   mudou, sem senha nem hash.
8. Não existe importação de usuários por CSV (D11).

## Testes

- Unitários: regra de senha, normalização de e-mail, regra do último admin, geração e conferência do token (hash, expiração, uso único).
- Integração: cadastro público com `perfil: "admin"` no corpo → entra `pendente`/`visualizador`; pendente não loga (SPEC-auth); aprovação define o perfil e libera o login; e-mail duplicado → 409; não-admin em `/api/usuarios` → 403; último admin → 409; recuperação com e-mail inexistente → 202 e nada gravado; token usado duas vezes → 400; token expirado → 400; nenhuma resposta contém `senha_hash` nem `token_hash`.

## Critérios de sucesso

- [ ] Nenhum caminho permite que alguém defina o próprio perfil (teste explícito, D9).
- [ ] O fluxo cadastro → aprovação → login funciona ponta a ponta.
- [ ] O fluxo de recuperação funciona com o link do log, e o token não é reutilizável.
- [ ] Rotas documentadas no README.

## Questões em aberto (para o Isaac)

| # | Questão | Proposta |
|---|---|---|
| US1 | Supervisor pode ver a lista de usuários (sem editar)? | Não. Só admin (SPEC.md §7.6) |
| US2 | Política de senha (8 caracteres, letra e número)? | Sim |
| US3 | Rotas da própria conta em `/api/auth/sessao/...` ou em `/api/usuarios/eu`? | `/api/auth/sessao/...` (exceção à regra `/api/<module-id>`, já listada na SPEC.md §9) |
