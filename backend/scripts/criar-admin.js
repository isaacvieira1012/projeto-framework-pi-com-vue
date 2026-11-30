// Cria o primeiro administrador (I1). Uso:
//   1. Preencha ADMIN_NOME, ADMIN_EMAIL e ADMIN_SENHA no .env (nunca no código nem em SQL versionado).
//   2. npm run criar-admin
//   3. Apague ADMIN_SENHA do .env depois de entrar a primeira vez.
const { admin } = require('../src/config/env');
const { pool, encerrar } = require('../src/config/database');
const { gerarHash, problemaNaSenha } = require('../src/utils/senha');
const { Validador } = require('../src/utils/validacao');
const repo = require('../src/repositories/usuarios');

async function principal() {
  const v = new Validador({ nome: admin.nome, email: admin.email });
  const nome = v.texto('nome', { obrigatorio: true, max: 120 });
  const email = v.email('email', { obrigatorio: true });
  const problema = problemaNaSenha(admin.senha);
  if (problema) v.erro('senha', problema);
  if (v.temErros) {
    const detalhes = Object.entries(v.erros).map(([campo, erro]) => `ADMIN_${campo.toUpperCase()}: ${erro}`).join('; ');
    throw new Error(`Configure no .env: ${detalhes}`);
  }

  if (await repo.existeEmail(pool, email)) {
    throw new Error(`Já existe um usuário com o e-mail ${email}`);
  }
  const perfil = await repo.buscarPerfil(pool, 'admin');
  if (!perfil) {
    throw new Error('Perfil "admin" não encontrado: aplique a migration 002 antes');
  }

  const criado = await repo.inserir(pool, {
    perfilId: perfil.id, nome, email, senhaHash: await gerarHash(admin.senha), status: 'ativo',
  });
  console.log(`Admin criado: id ${criado.id}, ${criado.email}. Agora apague ADMIN_SENHA do .env.`);
}

principal()
  .catch((erro) => {
    console.error(`Não foi possível criar o admin: ${erro.message}`);
    process.exitCode = 1;
  })
  .finally(() => encerrar());
