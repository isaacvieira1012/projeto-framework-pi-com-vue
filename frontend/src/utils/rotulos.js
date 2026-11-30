export const SITUACOES = {
  concluido: ['Concluído', 'etiqueta--verde'],
  em_andamento: ['Em andamento', 'etiqueta--amarelo'],
  pendente: ['Pendente', 'etiqueta--cinza'],
  cancelado: ['Cancelado', 'etiqueta--vermelho'],
  em_uso: ['Em uso', 'etiqueta--verde'],
  em_manutencao: ['Em manutenção', 'etiqueta--amarelo'],
  inativo: ['Inativo', 'etiqueta--cinza'],
  confirmada: ['Confirmada', 'etiqueta--amarelo'],
  realizada: ['Realizada', 'etiqueta--verde'],
  agendada: ['Agendada', 'etiqueta--cinza'],
  cancelada: ['Cancelada', 'etiqueta--vermelho'],
  ativo: ['Ativo', 'etiqueta--verde'],
  em_validacao: ['Em validação', 'etiqueta--amarelo'],
  ativa: ['Ativa', 'etiqueta--verde'],
  inativa: ['Inativa', 'etiqueta--cinza'],
};

export const CORES = ['#2f80ed', '#14b8a6', '#f5b400', '#a855f7', '#ec4899', '#5aa2f2', '#57a773', '#94a3b8'];

export const corDaVez = (i) => CORES[i % CORES.length];

export const PERFIS = { admin: 'Admin', supervisor: 'Supervisor', operador: 'Operador', visualizador: 'Visualizador' };

export const PERFIS_IMPORTACAO = ['admin', 'supervisor'];
