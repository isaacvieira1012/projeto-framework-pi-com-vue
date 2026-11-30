const path = require('path');
const fs = require('fs');

const envLocal = path.resolve(process.cwd(), '.env');
const envBackend = path.resolve(__dirname, '..', '..', '.env');
if (fs.existsSync(envLocal)) {
  require('dotenv').config({ path: envLocal });
} else if (fs.existsSync(envBackend)) {
  require('dotenv').config({ path: envBackend });
} else {
  require('dotenv').config();
}

// Ponto único de leitura das variáveis de ambiente. Os outros arquivos
// importam daqui em vez de ler process.env diretamente.
module.exports = {
  port: Number(process.env.PORT) || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  databaseUrl: process.env.NODE_ENV === 'test'
    ? process.env.DATABASE_URL_TEST
    : process.env.DATABASE_URL,
  sessionSecret: process.env.SESSION_SECRET,
  sessionTimeoutMinutes: Number(process.env.SESSION_TIMEOUT_MINUTES) || 30,
  resetTokenExpiresMinutes: Number(process.env.RESET_TOKEN_EXPIRES_MINUTES) || 60,
  // Endereço público do sistema, usado no link de recuperação de senha.
  appUrl: (process.env.APP_URL || `http://localhost:${Number(process.env.PORT) || 3000}`).replace(/\/$/, ''),
  // Pasta do front servida pela API (mesma origem): o build do Vue (cd frontend && npm run build).
  // Relativa à pasta backend/ ou absoluta.
  frontendDir: path.resolve(__dirname, '..', '..', process.env.FRONTEND_DIR || '../frontend/dist'),
  // Usados só pelo script `npm run criar-admin` (I1).
  admin: {
    nome: process.env.ADMIN_NOME,
    email: process.env.ADMIN_EMAIL,
    senha: process.env.ADMIN_SENHA,
  },
};
