-- 012: índices para filtros e dashboards (P11, aprovada). O Postgres não cria índice para chave estrangeira
-- sozinho, e os dashboards filtram quase sempre por data e unidade. Meta de RNF06: ≤ 500 ms com 50 mil linhas.
-- Lista original da P11 + os acréscimos aprovados na reunião (SPEC.md, tabela de pendências).
-- Só cria índices: não muda dados nem colunas. IF NOT EXISTS deixa rodar de novo sem erro.
BEGIN;

-- Lista original
CREATE INDEX IF NOT EXISTS atendimento_data_idx ON atendimento (data);
CREATE INDEX IF NOT EXISTS atendimento_beneficiario_idx ON atendimento (beneficiario_id);
CREATE INDEX IF NOT EXISTS atendimento_unidade_data_idx ON atendimento (unidade_id, data);
CREATE INDEX IF NOT EXISTS frequencia_beneficiario_idx ON frequencia (beneficiario_id);
CREATE INDEX IF NOT EXISTS atividade_projeto_data_idx ON atividade (projeto_id, data);
CREATE INDEX IF NOT EXISTS movimentacao_patrimonio_bem_data_idx ON movimentacao_patrimonio (patrimonio_id, data);
CREATE INDEX IF NOT EXISTS patrimonio_unidade_situacao_idx ON patrimonio (unidade_id, situacao);
CREATE INDEX IF NOT EXISTS projeto_unidade_status_idx ON projeto (unidade_id, status);

-- Acréscimos aprovados
CREATE INDEX IF NOT EXISTS visita_unidade_data_idx ON visita (unidade_id, data);
CREATE INDEX IF NOT EXISTS refeicao_unidade_data_idx ON refeicao (unidade_id, data);
CREATE INDEX IF NOT EXISTS utilizacao_espaco_espaco_data_idx ON utilizacao_espaco (espaco_id, data);
CREATE INDEX IF NOT EXISTS participacao_voluntario_atividade_idx ON participacao_voluntario (atividade_id);
CREATE INDEX IF NOT EXISTS log_auditoria_entidade_idx ON log_auditoria (entidade, entidade_id);
CREATE INDEX IF NOT EXISTS log_auditoria_data_hora_idx ON log_auditoria (data_hora);

COMMIT;
