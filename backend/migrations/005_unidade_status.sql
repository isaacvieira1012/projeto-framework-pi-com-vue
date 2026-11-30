-- 005: status da unidade (P6, fase "expandir"). A coluna booleana `ativa` deixa de ser usada pelo código
-- e é removida na migration 015 (fase "contrair").
BEGIN;

ALTER TABLE unidade ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT 'ativa';
UPDATE unidade SET status = CASE WHEN ativa THEN 'ativa' ELSE 'inativa' END;
ALTER TABLE unidade ADD CONSTRAINT unidade_status_check CHECK (status IN ('ativa', 'em_manutencao', 'inativa'));

COMMIT;
