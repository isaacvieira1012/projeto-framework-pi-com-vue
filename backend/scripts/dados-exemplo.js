// Popula o banco de DESENVOLVIMENTO com dados fictícios para demonstração (E5).
//
//   SENHA_DEMO=Demo2026x npm run dados-exemplo            → só roda num banco sem projetos
//   SENHA_DEMO=Demo2026x npm run dados-exemplo -- --limpar → apaga os dados de negócio antes (mantém usuários e perfis)
//
// Nomes inventados; CPFs gerados pela regra dos dígitos verificadores (nunca de pessoas reais).
// O gerador de números tem semente fixa: rodar de novo produz os mesmos dados.
const { nodeEnv } = require('../src/config/env');
const { pool, comTransacao, encerrar } = require('../src/config/database');
const { gerarHash, problemaNaSenha } = require('../src/utils/senha');
const { completarCpf } = require('../src/utils/cpf');
const { dataDeHoje } = require('../src/utils/validacao');

// ---------------------------------------------------------------------------------------------
// Utilitários

let semente = 20261112;
function aleatorio() {
  semente = (semente * 1103515245 + 12345) % 2147483648;
  return semente / 2147483648;
}
const inteiro = (min, max) => Math.floor(aleatorio() * (max - min + 1)) + min;
const escolher = (lista) => lista[Math.floor(aleatorio() * lista.length)];
const sorteio = (chance) => aleatorio() < chance;

const HOJE = dataDeHoje();
function somarDias(data, dias) {
  const d = new Date(`${data}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}
const INICIO = somarDias(HOJE, -180);

const NOMES = ['Ana', 'Bruno', 'Carla', 'Daniel', 'Eduarda', 'Felipe', 'Gabriela', 'Heitor', 'Isabela', 'João', 'Larissa', 'Lucas',
  'Mariana', 'Mateus', 'Natália', 'Otávio', 'Paula', 'Rafael', 'Sofia', 'Thiago', 'Valentina', 'Vinícius', 'Yasmin', 'Davi', 'Lívia'];
const SOBRENOMES = ['Alves', 'Barbosa', 'Cardoso', 'Duarte', 'Esteves', 'Farias', 'Gomes', 'Holanda', 'Lima', 'Macedo', 'Nogueira',
  'Oliveira', 'Pereira', 'Queiroz', 'Rocha', 'Sales', 'Teixeira', 'Vasconcelos'];
const FAMILIAS = ['Família Souza', 'Família Lima', 'Família Rocha', 'Escola Municipal Sol Nascente', 'UBS Vila Nova', 'Centro Comunitário Esperança',
  'Família Teixeira', 'Creche Pequeno Príncipe', 'Associação de Moradores do Centro', 'Família Gomes'];

// ---------------------------------------------------------------------------------------------

/** 15 voluntários (12 ativos, 2 em validação, 1 inativo) e participações em atividades já realizadas. */
async function criarVoluntarios(c, projetos) {
  const AREAS = ['Educação', 'Saúde', 'Cozinha', 'Esporte', 'Música', 'Administração', null];
  const DISPONIBILIDADES = ['Sábados pela manhã', 'Dias úteis à tarde', 'Noites de terça e quinta', 'Fins de semana', null];
  const atividades = projetos.filter((p) => p.status !== 'cancelado').flatMap((p) => p.atividades.filter((a) => a.data <= HOJE));
  let total = 0;
  for (let i = 0; i < 15; i += 1) {
    const nome = `${escolher(NOMES)} ${escolher(SOBRENOMES)}`;
    const situacao = i < 12 ? 'ativo' : (i < 14 ? 'em_validacao' : 'inativo');
    const cpf = sorteio(0.6) ? completarCpf(String(inteiro(100000000, 999999999))) : null;
    const { rows } = await c.query(
      `INSERT INTO voluntario (nome, cpf, telefone, email, area_atuacao, disponibilidade, situacao, data_cadastro)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (cpf) DO NOTHING RETURNING id`,
      [nome, cpf, `(88) 9${inteiro(1000, 9999)}-${inteiro(1000, 9999)}`, `voluntario${i + 1}@exemplo.org`, escolher(AREAS), escolher(DISPONIBILIDADES), situacao, somarDias(INICIO, inteiro(-60, 120))],
    );
    if (!rows.length || situacao === 'em_validacao' || !atividades.length) continue;
    const feitas = new Set();
    const quantidade = inteiro(3, 14);
    for (let j = 0; j < quantidade; j += 1) {
      const atividade = escolher(atividades);
      if (feitas.has(atividade.id)) continue;
      feitas.add(atividade.id);
      await c.query('INSERT INTO participacao_voluntario (voluntario_id, atividade_id, data, horas) VALUES ($1, $2, $3, $4)',
        [rows[0].id, atividade.id, atividade.data, escolher([1, 1.5, 2, 2, 3, 4])]);
      total += 1;
    }
  }
  return total;
}

/**
 * Cria os dados de exemplo. Usado pela linha de comando (abaixo) e pelo scripts/popular.js.
 * Devolve o resumo do que foi criado.
 */
async function popularDadosExemplo({ senha, limpar = false }) {
  if (!['development', 'test'].includes(nodeEnv)) {
    throw new Error(`Este script só pode rodar em development ou test (atual: ${nodeEnv}).`);
  }
  const problema = problemaNaSenha(senha);
  if (problema) throw new Error(`Defina SENHA_DEMO (senha dos usuários de demonstração): ${problema}`);

  const { rows: [{ total: projetos }] } = await pool.query('SELECT count(*)::int AS total FROM projeto');
  if (projetos > 0 && !limpar) {
    throw new Error('O banco já tem projetos. Use -- --limpar para apagar os dados de negócio antes (usuários e perfis ficam).');
  }
  const { rows: admins } = await pool.query(
    "SELECT u.id FROM usuario u JOIN perfil p ON p.id = u.perfil_id WHERE p.nome = 'admin' AND u.status = 'ativo' ORDER BY u.id LIMIT 1",
  );
  if (admins.length === 0) throw new Error('Crie o admin antes: npm run popular (ou npm run criar-admin)');

  const hash = await gerarHash(senha);

  return comTransacao(async (c) => {
    if (limpar) {
      await c.query(`TRUNCATE frequencia, atendimento, beneficiario_projeto, participacao_voluntario, voluntario, utilizacao_espaco,
        movimentacao_patrimonio, patrimonio, espaco, atividade, historico_projeto, projeto_categoria, projeto, categoria,
        beneficiario, visita, refeicao, log_auditoria, importacao_csv, recuperacao_senha, unidade RESTART IDENTITY CASCADE`);
    }

    // Usuários de demonstração (um por perfil, além do admin que já existe)
    const usuarios = { admin: admins[0].id };
    for (const [perfil, nome] of [['supervisor', 'Sara Supervisora'], ['operador', 'Otávio Operador'], ['visualizador', 'Vera Visualizadora']]) {
      const email = `${perfil}@demo.local`;
      const { rows } = await c.query(
        `INSERT INTO usuario (perfil_id, nome, email, senha_hash, status)
         SELECT id, $2, $3, $4, 'ativo' FROM perfil WHERE nome = $1
         ON CONFLICT (email) DO UPDATE SET senha_hash = EXCLUDED.senha_hash, status = 'ativo'
         RETURNING id`,
        [perfil, nome, email, hash],
      );
      usuarios[perfil] = rows[0].id;
    }
    await c.query(
      `INSERT INTO usuario (perfil_id, nome, email, senha_hash, status)
       SELECT id, 'Pedro Pendente', 'pendente@demo.local', $1, 'pendente' FROM perfil WHERE nome = 'visualizador'
       ON CONFLICT (email) DO NOTHING`,
      [hash],
    );
    const equipe = [usuarios.supervisor, usuarios.operador, usuarios.operador];

    // Unidades e espaços
    const unidades = [];
    for (const [nome, endereco] of [['Unidade Centro', 'Rua São Pedro, 120 — Centro'], ['Unidade Norte', 'Av. Leão Sampaio, 890 — Triângulo'], ['Unidade Sul', 'Rua Padre Cícero, 45 — Romeirão']]) {
      unidades.push((await c.query('INSERT INTO unidade (nome, endereco) VALUES ($1, $2) RETURNING id', [nome, endereco])).rows[0].id);
    }
    const espacos = [];
    for (const unidade of unidades) {
      for (const [nome, tipo, capacidade] of [['Sala 1', 'sala', 25], ['Auditório', 'auditorio', 80], ['Refeitório', 'refeitorio', 60]]) {
        espacos.push({ unidade, id: (await c.query("INSERT INTO espaco (unidade_id, nome, tipo, capacidade, situacao) VALUES ($1, $2, $3, $4, 'disponivel') RETURNING id", [unidade, nome, tipo, capacidade])).rows[0].id });
      }
    }

    // Categorias e projetos
    const categorias = {};
    for (const nome of ['Educação', 'Saúde', 'Assistência Social', 'Cultura', 'Esporte']) {
      categorias[nome] = (await c.query('INSERT INTO categoria (nome) VALUES ($1) RETURNING id', [nome])).rows[0].id;
    }
    const definicoes = [
      { codigo: 'PRJ-2026-01', nome: 'Reforço Escolar', unidade: 0, categoria: ['Educação'], status: 'em_andamento', inicio: INICIO, fim: somarDias(HOJE, 60), turno: 'tarde', dia: 1 },
      { codigo: 'PRJ-2026-02', nome: 'Saúde na Comunidade', unidade: 1, categoria: ['Saúde', 'Assistência Social'], status: 'em_andamento', inicio: somarDias(INICIO, 14), fim: null, turno: 'manha', dia: 3 },
      { codigo: 'PRJ-2026-03', nome: 'Oficina de Música', unidade: 2, categoria: ['Cultura'], status: 'em_andamento', inicio: somarDias(INICIO, 30), fim: somarDias(HOJE, 90), turno: 'noite', dia: 2 },
      { codigo: 'PRJ-2026-04', nome: 'Esporte e Cidadania', unidade: 0, categoria: ['Esporte', 'Educação'], status: 'em_andamento', inicio: somarDias(INICIO, 45), fim: null, turno: 'manha', dia: 5 },
      { codigo: 'PRJ-2025-09', nome: 'Horta Comunitária', unidade: 1, categoria: ['Assistência Social'], status: 'concluido', inicio: somarDias(INICIO, -60), fim: somarDias(INICIO, 40), turno: null, dia: 4 },
      { codigo: 'PRJ-2026-05', nome: 'Inclusão Digital', unidade: 2, categoria: ['Educação'], status: 'pendente', inicio: somarDias(HOJE, 20), fim: somarDias(HOJE, 200), turno: 'tarde', dia: 1 },
    ];
    const projetos = [];
    for (const p of definicoes) {
      const { rows } = await c.query(
        `INSERT INTO projeto (codigo, nome, descricao, objetivos, unidade_id, responsavel_id, data_inicio, data_fim, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [p.codigo, p.nome, `Projeto ${p.nome.toLowerCase()} da SESFA.`, 'Ampliar o atendimento e acompanhar a evolução dos participantes.',
          unidades[p.unidade], escolher([usuarios.supervisor, usuarios.admin]), p.inicio, p.fim, p.status],
      );
      const id = rows[0].id;
      for (const nome of p.categoria) await c.query('INSERT INTO projeto_categoria (projeto_id, categoria_id) VALUES ($1, $2)', [id, categorias[nome]]);
      await c.query('INSERT INTO historico_projeto (projeto_id, usuario_id, descricao) VALUES ($1, $2, $3)', [id, usuarios.admin, 'Projeto criado (status: pendente)']);
      if (p.status !== 'pendente') await c.query('INSERT INTO historico_projeto (projeto_id, usuario_id, descricao) VALUES ($1, $2, $3)', [id, usuarios.supervisor, 'status: pendente → em_andamento']);
      if (p.status === 'concluido') await c.query('INSERT INTO historico_projeto (projeto_id, usuario_id, descricao) VALUES ($1, $2, $3)', [id, usuarios.supervisor, 'status: em_andamento → concluido']);
      projetos.push({ ...p, id, atividades: [], participantes: [] });
    }

    // Atividades semanais (até hoje; as futuras ficam marcadas para o calendário)
    for (const p of projetos.filter((x) => x.status !== 'pendente')) {
      let data = p.inicio;
      while (new Date(`${data}T12:00:00Z`).getUTCDay() !== p.dia) data = somarDias(data, 1);
      let numero = 1;
      const limite = p.fim && p.fim < somarDias(HOJE, 21) ? p.fim : somarDias(HOJE, 21);
      while (data <= limite) {
        const { rows } = await c.query(
          'INSERT INTO atividade (projeto_id, nome, data, turno, concluida) VALUES ($1, $2, $3, $4, $5) RETURNING id',
          [p.id, `Encontro ${numero}`, data, p.turno, data <= HOJE],
        );
        p.atividades.push({ id: rows[0].id, data });
        numero += 1;
        data = somarDias(data, 7);
      }
    }

    // Beneficiários com vínculos
    const beneficiarios = [];
    for (let i = 0; i < 40; i += 1) {
      const nome = `${escolher(NOMES)} ${escolher(SOBRENOMES)} ${escolher(SOBRENOMES)}`;
      const idade = escolher([inteiro(6, 11), inteiro(12, 17), inteiro(12, 17), inteiro(18, 29), inteiro(30, 59), inteiro(60, 80)]);
      const nascimento = sorteio(0.9) ? `${Number(HOJE.slice(0, 4)) - idade}-${String(inteiro(1, 12)).padStart(2, '0')}-${String(inteiro(1, 28)).padStart(2, '0')}` : null;
      const cpf = sorteio(0.75) ? completarCpf(String(inteiro(100000000, 999999999))) : null;
      const criado = somarDias(INICIO, inteiro(-30, 170));
      const { rows } = await c.query(
        'INSERT INTO beneficiario (nome, data_nascimento, cpf, contato, ativo, criado_em) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (cpf) DO NOTHING RETURNING id',
        [nome, nascimento, cpf, `(88) 9${inteiro(1000, 9999)}-${inteiro(1000, 9999)}`, i < 37, criado],
      );
      if (rows[0]) beneficiarios.push({ id: rows[0].id, ativo: i < 37, projetos: [] });
    }
    const ativosOuConcluidos = projetos.filter((p) => p.status !== 'pendente');
    for (const b of beneficiarios) {
      const quantos = sorteio(0.3) ? 2 : 1;
      const escolhidos = new Set();
      while (escolhidos.size < quantos) escolhidos.add(escolher(ativosOuConcluidos));
      for (const p of escolhidos) {
        const entrada = somarDias(p.inicio, inteiro(0, 20));
        const saida = p.status === 'concluido' ? p.fim : null;
        await c.query('INSERT INTO beneficiario_projeto (beneficiario_id, projeto_id, data_entrada, data_saida) VALUES ($1, $2, $3, $4)', [b.id, p.id, entrada, saida]);
        b.projetos.push({ projeto: p, entrada });
        p.participantes.push({ beneficiario: b, entrada });
      }
    }

    // Frequência das atividades passadas
    let frequencias = 0;
    for (const p of ativosOuConcluidos) {
      for (const atividade of p.atividades.filter((a) => a.data <= HOJE)) {
        for (const { beneficiario, entrada } of p.participantes) {
          if (entrada > atividade.data) continue;
          const sorte = aleatorio();
          const status = sorte < 0.8 ? 'presente' : sorte < 0.93 ? 'falta' : 'falta_justificada';
          await c.query(
            'INSERT INTO frequencia (atividade_id, beneficiario_id, registrado_por, status, justificativa, registrado_em) VALUES ($1, $2, $3, $4, $5, $6)',
            [atividade.id, beneficiario.id, escolher(equipe), status, status === 'falta_justificada' ? escolher(['Atestado médico', 'Viagem com a família', 'Consulta']) : null, `${atividade.data} 18:00`],
          );
          frequencias += 1;
        }
      }
    }

    // Atendimentos espalhados pelos últimos 6 meses
    const tipos = ['social', 'psicologico', 'pedagogico', 'saude', 'juridico', 'outro'];
    let atendimentos = 0;
    for (let i = 0; i < 230; i += 1) {
      const b = escolher(beneficiarios);
      const vinculo = b.projetos.length && sorteio(0.7) ? escolher(b.projetos) : null;
      const desde = vinculo ? vinculo.entrada : INICIO;
      const dias = Math.max(0, Math.round((new Date(HOJE) - new Date(desde)) / 86400000));
      const data = somarDias(desde, inteiro(0, dias));
      if (vinculo && vinculo.projeto.fim && data > vinculo.projeto.fim) continue;
      const sorte = aleatorio();
      const situacao = sorte < 0.78 ? 'concluido' : sorte < 0.88 ? 'em_andamento' : sorte < 0.95 ? 'pendente' : 'cancelado';
      await c.query(
        `INSERT INTO atendimento (beneficiario_id, projeto_id, unidade_id, responsavel_id, data, tipo, situacao, observacoes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [b.id, vinculo ? vinculo.projeto.id : null, vinculo ? unidades[vinculo.projeto.unidade] : escolher(unidades), escolher(equipe), data, escolher(tipos), situacao, sorteio(0.4) ? 'Acompanhamento de rotina.' : null],
      );
      atendimentos += 1;
    }

    // Visitas (passadas realizadas/canceladas; algumas futuras agendadas)
    for (let i = 0; i < 70; i += 1) {
      const futura = i >= 62;
      const data = futura ? somarDias(HOJE, inteiro(1, 25)) : somarDias(INICIO, inteiro(0, 179));
      const status = futura ? 'agendada' : sorteio(0.88) ? 'realizada' : 'cancelada';
      await c.query(
        `INSERT INTO visita (unidade_id, responsavel_id, data, tipo, status, visitado, finalidade, resultado)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [escolher(unidades), escolher(equipe), data, escolher(['domiciliar', 'domiciliar', 'institucional', 'tecnica']), status, escolher(FAMILIAS),
          escolher(['Acompanhamento familiar', 'Entrega de cesta básica', 'Visita técnica', 'Articulação com a rede']), status === 'realizada' ? 'Família orientada e encaminhada.' : null],
      );
    }

    // Refeições nos dias úteis dos últimos 3 meses
    let refeicoes = 0;
    for (let d = somarDias(HOJE, -90); d <= HOJE; d = somarDias(d, 1)) {
      const dia = new Date(`${d}T12:00:00Z`).getUTCDay();
      if (dia === 0 || dia === 6) continue;
      for (const unidade of unidades) {
        for (const [tipo, base] of [['almoco', 110], ['lanche', 60]]) {
          const quantidade = base + inteiro(-20, 25);
          const informado = sorteio(0.85);
          // Produção: ~450 g por refeição servida (base do "Desperdício %"); fica maior que o desperdício (até 6 kg).
          const producao = informado ? Math.round(quantidade * 45) / 100 : null;
          await c.query(
            `INSERT INTO refeicao (unidade_id, responsavel_id, data, tipo_refeicao, quantidade_servida, beneficiarios_atendidos, desperdicio_kg, producao_kg)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [unidade, escolher(equipe), d, tipo, quantidade, informado ? quantidade - inteiro(5, 25) : null, informado ? (inteiro(5, 60) / 10) : null, producao],
          );
          refeicoes += 1;
        }
      }
    }

    // Patrimônio com algumas movimentações
    const bens = [['Notebook', 'informatica'], ['Computador', 'informatica'], ['Projetor', 'informatica'], ['Impressora', 'informatica'], ['Cadeira', 'mobiliario'],
      ['Mesa', 'mobiliario'], ['Armário', 'mobiliario'], ['Violão', 'instrumentos'], ['Teclado musical', 'instrumentos'], ['Geladeira', 'cozinha'], ['Fogão industrial', 'cozinha'], ['Bola de futebol', 'esporte']];
    let numeroBem = 1;
    for (const espaco of espacos) {
      for (let i = 0; i < 3; i += 1) {
        const [nome, categoria] = escolher(bens);
        const { rows } = await c.query(
          // Cadastrado na data de aquisição (migration 017): senão todo bem de exemplo apareceria "cadastrado hoje".
          `INSERT INTO patrimonio (codigo, nome, categoria, estado_conservacao, situacao, data_aquisicao, unidade_id, espaco_id, criado_em)
           VALUES ($1, $2, $3, $4, 'em_uso', $5::date, $6, $7, $5::date) RETURNING id`,
          [`PAT-${String(numeroBem).padStart(5, '0')}`, nome, categoria, escolher(['novo', 'bom', 'bom', 'regular', 'ruim']), somarDias(INICIO, -inteiro(30, 700)), espaco.unidade, espaco.id],
        );
        numeroBem += 1;
        const bem = rows[0].id;
        const sorte = aleatorio();
        if (sorte < 0.15) {
          await c.query("INSERT INTO movimentacao_patrimonio (patrimonio_id, usuario_id, tipo, data, motivo) VALUES ($1, $2, 'manutencao', $3, 'Revisão preventiva')", [bem, usuarios.supervisor, somarDias(HOJE, -inteiro(5, 40))]);
          await c.query("UPDATE patrimonio SET situacao = 'em_manutencao' WHERE id = $1", [bem]);
        } else if (sorte < 0.25) {
          const destino = escolher(espacos.filter((e) => e.id !== espaco.id));
          await c.query("INSERT INTO movimentacao_patrimonio (patrimonio_id, espaco_destino_id, usuario_id, tipo, data, motivo) VALUES ($1, $2, $3, 'transferencia', $4, 'Remanejamento entre unidades')", [bem, destino.id, usuarios.supervisor, somarDias(HOJE, -inteiro(5, 120))]);
          await c.query('UPDATE patrimonio SET espaco_id = $1, unidade_id = $2 WHERE id = $3', [destino.id, destino.unidade, bem]);
        } else if (sorte < 0.3) {
          await c.query("INSERT INTO movimentacao_patrimonio (patrimonio_id, usuario_id, tipo, data, motivo) VALUES ($1, $2, 'baixa', $3, 'Equipamento sem conserto')", [bem, usuarios.admin, somarDias(HOJE, -inteiro(5, 150))]);
          await c.query("UPDATE patrimonio SET situacao = 'inativo' WHERE id = $1", [bem]);
        }
      }
    }

    // Reservas de espaços: horários fixos por dia, sem sobreposição; passadas realizadas (algumas canceladas), futuras confirmadas
    const HORARIOS = [['08:00', '10:00'], ['10:00', '12:00'], ['14:00', '16:00'], ['16:00', '17:30'], ['19:00', '21:00']];
    const ATIVIDADES = ['Reunião de equipe', 'Oficina de leitura', 'Palestra para famílias', 'Treino', 'Ensaio', 'Capacitação de voluntários', 'Roda de conversa'];
    const ocupados = new Set();
    let reservas = 0;
    for (const espaco of espacos) {
      for (let i = 0; i < 22; i += 1) {
        const data = somarDias(INICIO, inteiro(0, 200)); // até ~20 dias à frente
        const [inicio, fim] = escolher(HORARIOS);
        const chave = `${espaco.id}|${data}|${inicio}`;
        if (ocupados.has(chave)) continue;
        ocupados.add(chave);
        const projeto = sorteio(0.5) ? escolher(projetos.filter((p) => p.status === 'em_andamento')) : null;
        const passada = data <= HOJE;
        const status = !passada ? 'confirmada' : (sorteio(0.1) ? 'cancelada' : 'realizada');
        await c.query(
          `INSERT INTO utilizacao_espaco (espaco_id, projeto_id, responsavel_id, data, hora_inicio, hora_fim, atividade, qtd_participantes, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [espaco.id, projeto ? projeto.id : null, escolher(equipe), data, inicio, fim, projeto ? null : escolher(ATIVIDADES),
            status === 'realizada' ? inteiro(5, 25) : null, status],
        );
        reservas += 1;
      }
    }

    const participacoes = await criarVoluntarios(c, projetos);

    return {
      unidades: unidades.length, projetos: projetos.length, beneficiarios: beneficiarios.length, frequencias, atendimentos,
      visitas: 70, refeicoes, bens: numeroBem - 1, reservas, voluntarios: 15, participacoes,
    };
  });
}

function descreverResumo(r) {
  return `${r.unidades} unidades, ${r.projetos} projetos, ${r.beneficiarios} beneficiários, ${r.frequencias} registros de frequência, `
    + `${r.atendimentos} atendimentos, ${r.visitas} visitas, ${r.refeicoes} refeições, ${r.bens} bens, ${r.reservas} reservas de espaços, `
    + `${r.voluntarios} voluntários com ${r.participacoes} participações`;
}

const USUARIOS_DEMO = ['supervisor@demo.local', 'operador@demo.local', 'visualizador@demo.local'];

module.exports = { popularDadosExemplo, descreverResumo, USUARIOS_DEMO };

if (require.main === module) {
  popularDadosExemplo({ senha: process.env.SENHA_DEMO, limpar: process.argv.includes('--limpar') })
    .then((resumo) => {
      console.log(`Dados de exemplo criados: ${descreverResumo(resumo)}.`);
      console.log(`Usuários de demonstração (senha = SENHA_DEMO): ${USUARIOS_DEMO.join(', ')}; pendente@demo.local aguarda aprovação.`);
    })
    .catch((erro) => {
      console.error(`Não foi possível criar os dados de exemplo: ${erro.message}`);
      process.exitCode = 1;
    })
    .finally(() => encerrar());
}
