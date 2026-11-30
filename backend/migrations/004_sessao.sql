-- 004: sessões de login (P3), no formato exigido pelo connect-pg-simple (por isso a coluna se chama `expire`).
-- A sessão expira por inatividade (RNF12): o prazo é renovado a cada requisição (SPEC-auth, regra 5).
BEGIN;

CREATE TABLE IF NOT EXISTS "sessao" (
  "sid" VARCHAR NOT NULL COLLATE "default",
  "sess" JSON NOT NULL,
  "expire" TIMESTAMP(6) NOT NULL,
  PRIMARY KEY ("sid")
);

CREATE INDEX IF NOT EXISTS "sessao_expire_idx" ON "sessao" ("expire");

COMMIT;
