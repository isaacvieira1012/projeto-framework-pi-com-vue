// Popula o banco de DESENVOLVIMENTO em um passo só:
//   1. aplica as migrations, se o banco estiver vazio (ou recria tudo com --recriar);
//   2. cria (ou reativa) o admin padrão;
//   3. carrega os dados de exemplo e os usuários de demonstração;
//   4. garante os registros que aparecem nos protótipos das telas (scripts/dados-telas.js).
//
//   npm run popular                    → banco novo ou vazio: faz tudo; banco que já tem dados: só garante o admin
//   npm run popular -- --limpar        → apaga os dados de negócio e carrega de novo (usuários ficam)
//   npm run popular -- --recriar       → APAGA O BANCO INTEIRO, reaplica as migrations e carrega tudo
//   npm run popular -- --so-admin      → só cria/reativa o admin padrão
//
// Nunca roda com NODE_ENV=production: o admin padrão tem senha conhecida.
const fs = require('fs');
const path = require('path');
const { nodeEnv, databaseUrl } = require('../src/config/env');
const { pool, comTransacao, encerrar } = require('../src/config/database');
const { gerarHash } = require('../src/utils/senha');
const { popularDadosExemplo, descreverResumo, USUARIOS_DEMO } = require('./dados-exemplo');
const { popularDadosTelas } = require('./dados-telas');

const PASTA_MIGRATIONS = path.join(__dirname, '..', 'migrations');

// Conta admin padrão (só para desenvolvimento e demonstração). Troque a senha depois de entrar.
const ADMIN_PADRAO = Object.freeze({
  nome: 'Administrador',
  email: 'admin@gestao.local',
  senha: 'Admin@2026',
});
const SENHA_DEMO_PADRAO = 'Demo2026x';

function listarMigrations() {
  return fs.readdirSync(PASTA_MIGRATIONS).filter((a) => /^\d{3}_.+\.sql$/.test(a)).sort();
}

async function bancoTemEsquema() {
  const { rows } = await pool.query("SELECT to_regclass('public.perfil') IS NOT NULL AS existe");
  return rows[0].existe;
}

/** Aplica todas as migrations em ordem. Com `recriar`, apaga o schema public antes. */
async function aplicarMigrations({ recriar = false } = {}) {
  const client = await pool.connect();
  try {
    if (recriar) {
      await client.query('DROP SCHEMA IF EXISTS public CASCADE');
      await client.query('CREATE SCHEMA public');
    }
    for (const arquivo of listarMigrations()) {
      const sql = fs.readFileSync(path.join(PASTA_MIGRATIONS, arquivo), 'utf8');
      try {
        await client.query(sql);
      } catch (erro) {
        throw new Error(`Falha ao aplicar a migration ${arquivo}: ${erro.message}`);
      }
    }
  } finally {
    client.release();
  }
  return listarMigrations().length;
}

/** Cria o admin padrão; se o e-mail já existe, garante perfil admin, status ativo e a senha padrão. */
async function garantirAdminPadrao() {
  if (!['development', 'test'].includes(nodeEnv)) {
    throw new Error(`Este script só pode rodar em development ou test (atual: ${nodeEnv}).`);
  }
  const hash = await gerarHash(ADMIN_PADRAO.senha);
  return comTransacao(async (c) => {
    const { rows } = await c.query(
      `INSERT INTO usuario (perfil_id, nome, email, senha_hash, status)
       SELECT id, $1, $2, $3, 'ativo' FROM perfil WHERE nome = 'admin'
       ON CONFLICT (email) DO UPDATE
         SET perfil_id = EXCLUDED.perfil_id, senha_hash = EXCLUDED.senha_hash, status = 'ativo'
       RETURNING id, (xmax = 0) AS criado`,
      [ADMIN_PADRAO.nome, ADMIN_PADRAO.email, hash],
    );
    if (rows.length === 0) throw new Error('Perfil "admin" não encontrado: as migrations foram aplicadas?');
    return rows[0];
  });
}

async function contarProjetos() {
  const { rows } = await pool.query('SELECT count(*)::int AS total FROM projeto');
  return rows[0].total;
}

async function principal() {
  if (!['development', 'test'].includes(nodeEnv)) {
    throw new Error(`Este script só pode rodar em development ou test (atual: ${nodeEnv}).`);
  }
  const args = process.argv.slice(2);
  const recriar = args.includes('--recriar');
  const limpar = args.includes('--limpar');
  const soAdmin = args.includes('--so-admin');
  const senhaDemo = process.env.SENHA_DEMO || SENHA_DEMO_PADRAO;

  const banco = new URL(databaseUrl).pathname.replace(/^\//, '');
  console.log(`Banco: ${banco}`);

  // 1. Esquema
  if (recriar) {
    console.log(`Recriando o banco e aplicando ${await aplicarMigrations({ recriar: true })} migrations...`);
  } else if (!(await bancoTemEsquema())) {
    console.log(`Banco vazio: aplicando ${await aplicarMigrations()} migrations...`);
  } else {
    console.log('Esquema já existe (use --recriar para apagar tudo e começar do zero).');
  }

  // 2. Admin padrão
  const admin = await garantirAdminPadrao();
  console.log(admin.criado ? 'Admin padrão criado.' : 'Admin padrão já existia: reativado e com a senha padrão.');

  // 3. Dados de exemplo
  let resumo = null;
  if (soAdmin) {
    console.log('Dados de exemplo: pulados (--so-admin).');
  } else if (!recriar && !limpar && (await contarProjetos()) > 0) {
    console.log('Dados de exemplo: o banco já tem dados (use --limpar para recarregar).');
  } else {
    resumo = await popularDadosExemplo({ senha: senhaDemo, limpar: limpar && !recriar });
    console.log(`Dados de exemplo criados: ${descreverResumo(resumo)}.`);
  }

  // 4. Registros dos protótipos de todas as telas. Não duplica ao rodar de novo.
  if (!soAdmin) {
    const telas = await popularDadosTelas({ senha: senhaDemo });
    console.log(`Dados das telas (novos; os demais já existiam): ${telas.usuarios} usuários, ${telas.unidades} unidades, `
      + `${telas.visitas} visitas, ${telas.movimentacoes} movimentações de unidade, ${telas.projetos} projetos, `
      + `${telas.beneficiarios} beneficiários, ${telas.atendimentos} atendimentos, ${telas.chamadas} chamadas, `
      + `${telas.voluntarios} voluntários, ${telas.espacos} espaços, ${telas.reservas} reservas, `
      + `${telas.refeicoes} refeições, ${telas.patrimonios} patrimônios e ${telas.movimentacoes_patrimonio} movimentações de patrimônio.`);
  }

  console.log('\nPronto. Contas para entrar:');
  console.log(`  admin        ${ADMIN_PADRAO.email.padEnd(26)} senha: ${ADMIN_PADRAO.senha}`);
  if (resumo) {
    for (const email of USUARIOS_DEMO) console.log(`  ${email.split('@')[0].padEnd(12)} ${email.padEnd(26)} senha: ${senhaDemo}`);
    console.log('  (pendente@demo.local aguarda aprovação na tela Usuários)');
  }
}

module.exports = { ADMIN_PADRAO, SENHA_DEMO_PADRAO, aplicarMigrations, garantirAdminPadrao };

if (require.main === module) {
  principal()
    .catch((erro) => {
      console.error(`Não foi possível popular o banco: ${erro.message}`);
      process.exitCode = 1;
    })
    .finally(() => encerrar());
}
