-- 011: status das utilizações de espaço (P9) com `cancelada` (P18: sem ela não há como desfazer uma reserva)
-- e valores fixos para situação e tipo de espaço (P18).
SET client_encoding = 'UTF8';

BEGIN;

ALTER TABLE utilizacao_espaco ADD COLUMN status VARCHAR(20);
UPDATE utilizacao_espaco SET status = CASE WHEN data <= CURRENT_DATE THEN 'realizada' ELSE 'confirmada' END WHERE status IS NULL;
ALTER TABLE utilizacao_espaco ALTER COLUMN status SET NOT NULL;
ALTER TABLE utilizacao_espaco ALTER COLUMN status SET DEFAULT 'confirmada';
ALTER TABLE utilizacao_espaco ADD CONSTRAINT utilizacao_espaco_status_check CHECK (status IN ('confirmada', 'realizada', 'cancelada'));

-- Espaços que já existam com valores fora da lista recebem os padrões antes do CHECK.
UPDATE espaco SET situacao = 'disponivel' WHERE situacao NOT IN ('disponivel', 'em_manutencao', 'inativo');
UPDATE espaco SET tipo = 'outro' WHERE tipo NOT IN ('sala', 'auditorio', 'quadra', 'cozinha', 'refeitorio', 'outro');
ALTER TABLE espaco ADD CONSTRAINT espaco_situacao_check CHECK (situacao IN ('disponivel', 'em_manutencao', 'inativo'));
ALTER TABLE espaco ADD CONSTRAINT espaco_tipo_check CHECK (tipo IN ('sala', 'auditorio', 'quadra', 'cozinha', 'refeitorio', 'outro'));

COMMIT;
