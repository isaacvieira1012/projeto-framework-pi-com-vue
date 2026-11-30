-- 003: status do usuário (P4, fase "expandir"). A coluna booleana `ativo` deixa de ser usada pelo código
-- e é removida na migration 014 (fase "contrair").
BEGIN;

ALTER TABLE usuario ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT 'ativo';
UPDATE usuario SET status = CASE WHEN ativo THEN 'ativo' ELSE 'inativo' END;
ALTER TABLE usuario ADD CONSTRAINT usuario_status_check CHECK (status IN ('ativo', 'inativo', 'pendente'));

COMMIT;
