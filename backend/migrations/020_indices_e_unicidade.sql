-- 020: índices adicionais de performance (FKs, filtros de dashboards, sessões e tokens) e índices UNIQUE
-- que eliminam condições de corrida (TOCTOU) sob isolamento READ COMMITTED.
SET client_encoding = 'UTF8';

BEGIN;

-- Autenticação, sessões e recuperação de senha
CREATE INDEX IF NOT EXISTS recuperacao_senha_token_hash_idx ON recuperacao_senha (token_hash);
CREATE INDEX IF NOT EXISTS recuperacao_senha_usuario_idx ON recuperacao_senha (usuario_id);
CREATE INDEX IF NOT EXISTS sessao_usuario_id_idx ON sessao ((sess->>'usuarioId'));

-- Consultas frequentes em módulos e dashboards
CREATE INDEX IF NOT EXISTS participacao_voluntario_voluntario_data_idx ON participacao_voluntario (voluntario_id, data);
CREATE INDEX IF NOT EXISTS participacao_voluntario_data_idx ON participacao_voluntario (data);
CREATE INDEX IF NOT EXISTS beneficiario_projeto_beneficiario_entrada_idx ON beneficiario_projeto (beneficiario_id, data_entrada);
CREATE INDEX IF NOT EXISTS historico_projeto_projeto_data_idx ON historico_projeto (projeto_id, data_hora DESC);
CREATE INDEX IF NOT EXISTS atendimento_projeto_idx ON atendimento (projeto_id);
CREATE INDEX IF NOT EXISTS espaco_unidade_situacao_idx ON espaco (unidade_id, situacao);
CREATE INDEX IF NOT EXISTS utilizacao_espaco_data_status_idx ON utilizacao_espaco (data, status);
CREATE INDEX IF NOT EXISTS visita_data_idx ON visita (data);
CREATE INDEX IF NOT EXISTS refeicao_data_idx ON refeicao (data);
CREATE INDEX IF NOT EXISTS importacao_csv_usuario_data_idx ON importacao_csv (usuario_id, data_hora DESC);
CREATE INDEX IF NOT EXISTS importacao_csv_data_hora_idx ON importacao_csv (data_hora DESC);
CREATE INDEX IF NOT EXISTS projeto_categoria_categoria_idx ON projeto_categoria (categoria_id);
CREATE INDEX IF NOT EXISTS beneficiario_criado_em_idx ON beneficiario (criado_em);

-- Unicidade garantida pelo banco contra concorrência (READ COMMITTED)
CREATE UNIQUE INDEX IF NOT EXISTS refeicao_unidade_data_tipo_unico ON refeicao (unidade_id, data, tipo_refeicao);
CREATE UNIQUE INDEX IF NOT EXISTS espaco_unidade_nome_unico ON espaco (unidade_id, lower(nome));
CREATE UNIQUE INDEX IF NOT EXISTS participacao_voluntario_par_unico ON participacao_voluntario (voluntario_id, atividade_id);
CREATE UNIQUE INDEX IF NOT EXISTS unidade_nome_lower_unico ON unidade (lower(nome));
CREATE UNIQUE INDEX IF NOT EXISTS categoria_nome_lower_unico ON categoria (lower(nome));
CREATE UNIQUE INDEX IF NOT EXISTS projeto_codigo_upper_unico ON projeto (upper(codigo));
CREATE UNIQUE INDEX IF NOT EXISTS usuario_email_lower_unico ON usuario (lower(email));

COMMIT;
