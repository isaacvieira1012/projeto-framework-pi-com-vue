-- 009: tipo e status da visita (P7, D10). Valores em minúsculas, como no CONTRIBUTING.
-- Substitui o que o script.sql.sql da raiz tentava fazer com a tabela visita (que usava maiúsculas).
BEGIN;

-- Visitas que já existem: tipo genérico, e status pela data (passada = realizada; futura = agendada).
ALTER TABLE visita ADD COLUMN tipo VARCHAR(40);
ALTER TABLE visita ADD COLUMN status VARCHAR(20);
UPDATE visita SET tipo = 'institucional' WHERE tipo IS NULL;
UPDATE visita SET status = CASE WHEN data <= CURRENT_DATE THEN 'realizada' ELSE 'agendada' END WHERE status IS NULL;

ALTER TABLE visita ALTER COLUMN tipo SET NOT NULL;
ALTER TABLE visita ALTER COLUMN status SET NOT NULL;
ALTER TABLE visita ALTER COLUMN status SET DEFAULT 'agendada';
ALTER TABLE visita ADD CONSTRAINT visita_tipo_check CHECK (tipo IN ('domiciliar', 'institucional', 'tecnica'));
ALTER TABLE visita ADD CONSTRAINT visita_status_check CHECK (status IN ('agendada', 'realizada', 'cancelada'));

COMMIT;
