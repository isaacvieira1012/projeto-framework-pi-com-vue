let tratadorSemSessao = () => {};

export function aoPerderSessao(funcao) {
  tratadorSemSessao = funcao;
}

const ROTA_PUBLICA = /^\/auth\/(login|cadastro|recuperar-senha|redefinir-senha)\b/;

export async function api(caminho, { metodo = 'GET', corpo, formulario, sinal } = {}) {
  let resposta;
  try {
    resposta = await fetch(`/api${caminho}`, {
      method: metodo,
      headers: corpo ? { 'Content-Type': 'application/json' } : {},
      body: formulario || (corpo ? JSON.stringify(corpo) : undefined),
      credentials: 'same-origin',
      signal: sinal,
    });
  } catch (falha) {
    if (falha && falha.name === 'AbortError') {
      throw { codigo: 'CANCELADA', cancelada: true, mensagem: 'Requisição cancelada' };
    }
    throw { codigo: 'SEM_CONEXAO', mensagem: 'Não foi possível falar com o servidor. Ele está rodando?' };
  }

  if (resposta.status === 401 && !ROTA_PUBLICA.test(caminho)) {
    tratadorSemSessao();
    throw { codigo: 'NAO_AUTENTICADO', semSessao: true, mensagem: 'Sua sessão terminou. Entre novamente.' };
  }
  if (resposta.status === 202 || resposta.status === 204) return null;

  const json = await resposta.json().catch(() => ({}));
  if (!resposta.ok) {
    throw json.erro || { codigo: 'ERRO', mensagem: `Erro ${resposta.status}` };
  }
  return json;
}

export function descreverErro(erro, rotulos = {}) {
  if (!erro) return 'Erro inesperado.';
  const campos = Object.entries(erro.campos || {}).map(([campo, problema]) => `${rotulos[campo] || campo}: ${problema}`);
  return campos.length ? `${erro.mensagem}. ${campos.join('; ')}.` : erro.mensagem;
}
