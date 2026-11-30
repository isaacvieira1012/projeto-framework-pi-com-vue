-- 018: quilos de comida produzidos na refeição, base do "Desperdício (%)" do Dashboard Refeições
-- (desperdício % = soma de desperdicio_kg ÷ soma de producao_kg, só nos registros com os dois campos).
-- Opcional, como os campos da 010: NULL = não informado, nunca 0 (RNF16).
BEGIN;

ALTER TABLE refeicao ADD COLUMN IF NOT EXISTS producao_kg DECIMAL(8,2);
ALTER TABLE refeicao ADD CONSTRAINT refeicao_producao_kg_check CHECK (producao_kg IS NULL OR producao_kg > 0);
ALTER TABLE refeicao ADD CONSTRAINT refeicao_desperdicio_menor_que_producao_check
  CHECK (producao_kg IS NULL OR desperdicio_kg IS NULL OR desperdicio_kg <= producao_kg);

COMMIT;
