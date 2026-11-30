-- 002: os quatro perfis do sistema (Etapa 0, I1). Os nomes são os valores usados por permitir(...) (SPEC.md §7.6).
-- O primeiro admin é criado pelo script `npm run criar-admin`, nunca por SQL versionado (a senha não pode ficar no repositório).
-- O arquivo é UTF-8; sem esta linha, o psql no Windows grava os acentos corrompidos.
SET client_encoding = 'UTF8';

BEGIN;

INSERT INTO perfil (nome, descricao) VALUES
  ('admin', 'Acesso total, inclusive usuários e dados pessoais completos'),
  ('supervisor', 'Gestão: cria, edita, corrige e muda status'),
  ('operador', 'Registro do dia a dia: atendimentos, frequência, visitas, refeições'),
  ('visualizador', 'Acompanhamento: dashboards e cadastros sem dados pessoais')
ON CONFLICT (nome) DO UPDATE SET descricao = EXCLUDED.descricao WHERE perfil.descricao IS NULL;

COMMIT;
