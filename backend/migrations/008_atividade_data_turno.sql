-- 008: atividade com data obrigatória (P15) e turno (P17, gráfico "Distribuição por Período" da tela de Frequência).
-- Numeração combinada na E2 (tasks/todo.md). Não depende das migrations 002–007.
BEGIN;

-- P15: atividades antigas sem data recebem a data de início do projeto antes de a coluna virar obrigatória.
UPDATE atividade a
   SET data = p.data_inicio
  FROM projeto p
 WHERE a.projeto_id = p.id
   AND a.data IS NULL;

ALTER TABLE atividade ALTER COLUMN data SET NOT NULL;

-- P17: turno opcional; atividade sem turno aparece como "Não informado" nos dashboards.
ALTER TABLE atividade ADD COLUMN turno VARCHAR(10);
ALTER TABLE atividade ADD CONSTRAINT atividade_turno_check CHECK (turno IN ('manha', 'tarde', 'noite'));

COMMIT;
