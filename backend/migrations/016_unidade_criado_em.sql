-- 016: data de cadastro da unidade, para o gráfico "Evolução de unidades" do Dashboard Unidades.
-- Unidades que já existiam recebem a data em que esta migration rodar (não há como saber a data real).
-- Numeração: 012–015 já estão reservadas no plano (tasks/todo.md, E2).
BEGIN;

ALTER TABLE unidade ADD COLUMN IF NOT EXISTS criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP;

COMMIT;
