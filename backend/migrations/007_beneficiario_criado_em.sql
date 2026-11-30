-- 007: data de cadastro do beneficiário (P13), para o KPI "novos beneficiários no período".
-- Beneficiários que já existiam recebem a data em que esta migration rodar (não há como saber a data real).
BEGIN;

ALTER TABLE beneficiario ADD COLUMN criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP;

COMMIT;
