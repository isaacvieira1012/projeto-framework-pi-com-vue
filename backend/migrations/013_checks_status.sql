-- 013: restrições CHECK nas colunas de status, situação e tipo que faltavam no esquema inicial (P12).
-- Saneia eventuais valores legados antes de adicionar cada constraint para não falhar em bancos já povoados.
SET client_encoding = 'UTF8';

BEGIN;

UPDATE projeto SET status = 'pendente'
 WHERE status NOT IN ('pendente', 'em_andamento', 'concluido', 'cancelado');
ALTER TABLE projeto ADD CONSTRAINT projeto_status_check
  CHECK (status IN ('pendente', 'em_andamento', 'concluido', 'cancelado'));

UPDATE atendimento SET situacao = 'pendente'
 WHERE situacao NOT IN ('pendente', 'em_andamento', 'concluido', 'cancelado');
ALTER TABLE atendimento ADD CONSTRAINT atendimento_situacao_check
  CHECK (situacao IN ('pendente', 'em_andamento', 'concluido', 'cancelado'));

UPDATE atendimento SET tipo = 'outro'
 WHERE tipo NOT IN ('social', 'psicologico', 'pedagogico', 'saude', 'juridico', 'outro');
ALTER TABLE atendimento ADD CONSTRAINT atendimento_tipo_check
  CHECK (tipo IN ('social', 'psicologico', 'pedagogico', 'saude', 'juridico', 'outro'));

UPDATE frequencia SET status = 'presente'
 WHERE status NOT IN ('presente', 'falta', 'falta_justificada');
ALTER TABLE frequencia ADD CONSTRAINT frequencia_status_check
  CHECK (status IN ('presente', 'falta', 'falta_justificada'));

UPDATE patrimonio SET situacao = 'em_uso'
 WHERE situacao NOT IN ('em_uso', 'em_manutencao', 'inativo');
ALTER TABLE patrimonio ADD CONSTRAINT patrimonio_situacao_check
  CHECK (situacao IN ('em_uso', 'em_manutencao', 'inativo'));

UPDATE patrimonio SET estado_conservacao = 'bom'
 WHERE estado_conservacao NOT IN ('novo', 'bom', 'regular', 'ruim');
ALTER TABLE patrimonio ADD CONSTRAINT patrimonio_estado_conservacao_check
  CHECK (estado_conservacao IN ('novo', 'bom', 'regular', 'ruim'));

UPDATE movimentacao_patrimonio SET tipo = 'manutencao'
 WHERE tipo NOT IN ('transferencia', 'manutencao', 'retorno_manutencao', 'baixa');
ALTER TABLE movimentacao_patrimonio ADD CONSTRAINT movimentacao_patrimonio_tipo_check
  CHECK (tipo IN ('transferencia', 'manutencao', 'retorno_manutencao', 'baixa'));

UPDATE voluntario SET situacao = 'ativo'
 WHERE situacao NOT IN ('ativo', 'inativo', 'em_validacao');
ALTER TABLE voluntario ADD CONSTRAINT voluntario_situacao_check
  CHECK (situacao IN ('ativo', 'inativo', 'em_validacao'));

UPDATE refeicao SET tipo_refeicao = 'almoco'
 WHERE tipo_refeicao NOT IN ('cafe_da_manha', 'almoco', 'lanche', 'jantar');
ALTER TABLE refeicao ADD CONSTRAINT refeicao_tipo_refeicao_check
  CHECK (tipo_refeicao IN ('cafe_da_manha', 'almoco', 'lanche', 'jantar'));

UPDATE refeicao SET quantidade_servida = 1
 WHERE quantidade_servida <= 0;
ALTER TABLE refeicao ADD CONSTRAINT refeicao_quantidade_servida_check
  CHECK (quantidade_servida > 0);

UPDATE relatorio SET status = 'concluido'
 WHERE status NOT IN ('concluido');
ALTER TABLE relatorio ADD CONSTRAINT relatorio_status_check
  CHECK (status IN ('concluido'));

UPDATE importacao_csv SET status = 'falhou'
 WHERE status NOT IN ('concluida', 'falhou');
ALTER TABLE importacao_csv ADD CONSTRAINT importacao_csv_status_check
  CHECK (status IN ('concluida', 'falhou'));

COMMIT;
