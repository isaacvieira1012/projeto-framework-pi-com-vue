# Spec: `auth`

> Módulo do mapa em [SPEC.md](SPEC.md) · dono: **Isaac** · depende de: `base`
> Herda stack, comandos, estrutura, estilo, testes e limites do [SPEC.md](SPEC.md) §3–§9.
> Branch: `feature/auth` · Etapa 1 do plano (é a tarefa que mais bloqueia os outros)
> Escrita pelo George em 10/11/2026 a partir do plano do grupo e das telas. **O Isaac revisa antes do código (I0).**

## Objetivo

Permitir que os usuários entrem e saiam do sistema com e-mail e senha, manter a sessão segura com expiração por
inatividade e oferecer aos outros módulos os middlewares `autenticar` e `permitir`, com o contrato da SPEC.md §7.6.

Requisitos: **RF52** login, **RF55** níveis de acesso por perfil, **RF57** encerrar sessão, **RNF07** controle de
acesso, **RNF11** proteção de senhas, **RNF12** sessão expira por inatividade, **RNF13** rastreabilidade de acessos.

Fora deste módulo: cadastro, aprovação e recuperação de senha (`usuarios`).

## Tabelas

`usuario` (lê `status`, P4), `perfil`, `sessao` (P3, formato do `connect-pg-simple`), `log_auditoria`.

## Dependências novas

`express-session` + `connect-pg-simple` (SPEC.md §3). O hash usa `crypto.scrypt` nativo, sem pacote.

## Rotas

| Método | Caminho | Acesso | Descrição |
|---|---|---|---|
| POST | `/api/auth/login` | público | `{ "email", "senha" }` → `200 { dados: { id, nome, email, perfil } }` e cookie de sessão |
| POST | `/api/auth/logout` | autenticado | Encerra a sessão (RF57) → `204` e cookie apagado |
| GET | `/api/auth/sessao` | autenticado | Usuário da sessão atual. O front usa ao abrir cada tela, e um 401 manda de volta para o login |

## Regras

1. **Senha (RNF11):** `utils/senha.js` com `gerarHash(senha)` → `scrypt$<N>$<r>$<p>$<sal base64>$<hash base64>`
   (sal aleatório de 16 bytes, N=16384, r=8, p=1, chave de 64 bytes) e `conferirSenha(senha, hash)` com
   `crypto.timingSafeEqual`. O formato guarda os parâmetros para que possam subir no futuro sem invalidar senhas antigas.
2. **Login:** e-mail normalizado (minúsculas, sem espaços nas pontas). E-mail inexistente ou senha errada → 401 com
   a **mesma** mensagem "E-mail ou senha inválidos". Para e-mail inexistente, a senha é conferida contra um hash
   falso, para o tempo de resposta não revelar se o e-mail existe.
3. Senha certa, mas `status = 'pendente'` → 403 `CONTA_PENDENTE` ("Cadastro aguardando aprovação").
   `status = 'inativo'` → 403 `CONTA_INATIVA`. Só depois da senha certa, para não revelar a situação de contas alheias.
4. **Limite de tentativas:** 5 falhas para o mesmo e-mail em 15 minutos → 429 `MUITAS_TENTATIVAS` por 15 minutos.
   O contador fica em memória (um processo só). Login certo zera o contador.
5. **Sessão:** `express-session` com `connect-pg-simple` (tabela `sessao`), cookie `gi.sid` com `httpOnly`,
   `sameSite: 'lax'`, `secure` em produção, `rolling: true` e `maxAge = SESSION_TIMEOUT_MINUTES` (padrão 30).
   Cada requisição renova o prazo, então a sessão só expira depois de N minutos **sem uso** (RNF12).
   `SESSION_SECRET` ausente → o servidor não sobe.
6. No login, `req.session.regenerate()` antes de gravar o usuário, para evitar fixação de sessão. A sessão guarda só o `usuario_id`.
7. **`autenticar`:** lê `usuario_id` da sessão e **relê o usuário do banco** (`id`, `nome`, `perfil`, `status`) a
   cada requisição. Assim, um usuário inativado ou com perfil trocado perde o acesso na hora. Sem sessão, usuário
   sumido ou `status ≠ 'ativo'` → 401 (e a sessão é destruída).
8. **`permitir(...perfis)`:** igual ao contrato da SPEC.md §7.6. Perfis em minúsculas, sem acento.
9. **Auditoria (RNF13):** `login` (sucesso), `login_falhou` (com o e-mail tentado, **sem** a senha, gravado fora
   de transação) e `logout`. O login atualiza `usuario.ultimo_acesso`.
10. **Stub:** o PR deste módulo **apaga** o stub de `middlewares/autenticacao.js` (T3) e mantém o mock de teste em
    `tests/helpers/autenticacao.js` funcionando com o mesmo contrato.
11. **Origem (Q9):** a API serve `frontend/` como arquivos estáticos (`express.static`) fora de `/api`. Front e API
    ficam na mesma origem: sem CORS e com o cookie `sameSite: 'lax'` funcionando. Se o grupo preferir servir o front
    separado, a mudança é configurar `CORS_ORIGIN` com `credentials: true` (alteração de contrato, combinar antes).

## Variáveis de ambiente

Já no `.env.example`: `SESSION_SECRET`, `SESSION_TIMEOUT_MINUTES`. Nenhuma nova.

## Testes

- Unitários: `gerarHash`/`conferirSenha` (senha certa, errada, hash adulterado, dois hashes da mesma senha diferentes), contador de tentativas, `permitir`.
- Integração: login certo → cookie e `GET /api/auth/sessao` 200; senha errada e e-mail inexistente → 401 com a mesma mensagem; pendente → 403 `CONTA_PENDENTE`; inativo → 403; 6ª tentativa → 429; logout → 204 e a sessão seguinte → 401; **expiração**: com `SESSION_TIMEOUT_MINUTES` mínimo no teste, uma requisição depois do prazo → 401; usuário inativado no meio da sessão → 401 na próxima requisição; resposta nunca contém `senha_hash`; auditoria de login, falha e logout gravada.

## Critérios de sucesso

- [ ] O contrato da SPEC.md §7.6 funciona sem mudança nos módulos que já usavam o stub. Os testes deles continuam verdes.
- [ ] O stub não existe mais em `src/`.
- [ ] Sessão expira por inatividade (teste) e é renovada a cada uso.
- [ ] Nenhuma resposta, log ou linha de auditoria contém senha ou hash.

## Questões em aberto (para o Isaac)

| # | Questão | Proposta |
|---|---|---|
| AU1 | `express-session` + `connect-pg-simple` ou outra biblioteca? | Estas (são as mais usadas com Express e Postgres) |
| AU2 | Limite de 5 tentativas em 15 minutos está bom? | Sim |
| AU3 | Servir o front pela própria API (regra 11)? | Sim |
