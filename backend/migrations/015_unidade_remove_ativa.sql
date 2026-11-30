-- 015: remove a coluna booleana legada `unidade.ativa` (P6, fase "contrair"; substituída por `status` na 005).
SET client_encoding = 'UTF8';

BEGIN;

ALTER TABLE unidade DROP COLUMN IF EXISTS ativa;

COMMIT;
