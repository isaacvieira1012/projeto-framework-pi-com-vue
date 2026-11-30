-- 010: beneficiários atendidos e desperdício da refeição (P8). Desperdício em quilos.
-- Os dois campos são OPCIONAIS (NULL = não informado). Diferente do script.sql.sql da raiz, que punha DEFAULT 0:
-- com zero no lugar de "não informado", o dashboard somaria um valor inventado (RNF16).
BEGIN;

ALTER TABLE refeicao ADD COLUMN beneficiarios_atendidos INTEGER;
ALTER TABLE refeicao ADD COLUMN desperdicio_kg DECIMAL(8,2);
ALTER TABLE refeicao ADD CONSTRAINT refeicao_beneficiarios_atendidos_check CHECK (beneficiarios_atendidos IS NULL OR beneficiarios_atendidos >= 0);
ALTER TABLE refeicao ADD CONSTRAINT refeicao_desperdicio_kg_check CHECK (desperdicio_kg IS NULL OR desperdicio_kg >= 0);

COMMIT;
