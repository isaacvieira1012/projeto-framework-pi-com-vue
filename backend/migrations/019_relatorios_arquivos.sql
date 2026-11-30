-- 019: arquivos CSV guardados no banco (módulo relatorios: RF18, RF30, RF35–RF38, RF44).
-- relatorio: a tabela já existia sem uso (P5); passa a guardar o CSV gerado, para baixar de novo o MESMO arquivo
-- mesmo que os dados mudem depois. importacao_csv: guarda o arquivo original enviado, byte a byte.
-- Os registros antigos de importação ficam sem arquivo (NULL): não há como recuperá-los.
BEGIN;

ALTER TABLE relatorio ADD COLUMN IF NOT EXISTS conteudo TEXT;
ALTER TABLE relatorio ADD COLUMN IF NOT EXISTS linhas INTEGER;
ALTER TABLE relatorio ADD COLUMN IF NOT EXISTS tamanho_bytes INTEGER;
ALTER TABLE relatorio ADD CONSTRAINT relatorio_linhas_check CHECK (linhas IS NULL OR linhas >= 0);
CREATE INDEX IF NOT EXISTS relatorio_usuario_gerado_idx ON relatorio (usuario_id, gerado_em);

ALTER TABLE importacao_csv ADD COLUMN IF NOT EXISTS arquivo BYTEA;
ALTER TABLE importacao_csv ADD COLUMN IF NOT EXISTS tamanho_bytes INTEGER;

COMMIT;
