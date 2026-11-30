-- 014: remove a coluna booleana legada `usuario.ativo` (P4, fase "contrair"; substituída por `status` na 003).
SET client_encoding = 'UTF8';

BEGIN;

ALTER TABLE usuario DROP COLUMN IF EXISTS ativo;

COMMIT;
