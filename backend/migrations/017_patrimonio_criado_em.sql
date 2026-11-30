-- 017: data de cadastro do bem, para o gráfico "Evolução do total de patrimônios" do Dashboard Patrimônio
-- e para a linha "Novo patrimônio cadastrado" da tabela de movimentações.
-- Bens que já existiam recebem a data em que esta migration rodar (não há como saber a data real), como na 016.
BEGIN;

ALTER TABLE patrimonio ADD COLUMN IF NOT EXISTS criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP;

COMMIT;
