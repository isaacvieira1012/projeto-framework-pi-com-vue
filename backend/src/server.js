const app = require('./app');
const { port } = require('./config/env');
const { verificarConexao, encerrar } = require('./config/database');

async function iniciar() {
  try {
    await verificarConexao();
  } catch (erro) {
    // Conexão recusada chega como AggregateError, sem message, mas com code (ex.: ECONNREFUSED).
    console.error('Não foi possível conectar ao banco:', erro.message || erro.code || String(erro));
    process.exit(1);
  }

  const servidor = app.listen(port, () => {
    console.log(`API rodando em http://localhost:${port}`);
  });

  let encerrando = false;
  const desligar = (sinal) => {
    if (encerrando) return;
    encerrando = true;
    console.log(`Sinal ${sinal} recebido: encerrando servidor HTTP e pool do banco...`);

    const limite = setTimeout(() => {
      console.error('Tempo esgotado no encerramento gracioso; forçando saída.');
      process.exit(1);
    }, 10000);
    limite.unref();

    servidor.close(async () => {
      try {
        await encerrar();
      } catch (erro) {
        console.error('Erro ao encerrar conexões do banco:', erro.message);
      } finally {
        clearTimeout(limite);
        process.exit(0);
      }
    });
  };

  process.on('SIGINT', () => desligar('SIGINT'));
  process.on('SIGTERM', () => desligar('SIGTERM'));
}

iniciar();
