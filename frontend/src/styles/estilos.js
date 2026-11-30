import publicoCss from './publico.css?inline';
import painelCss from './painel.css?inline';

const FOLHAS = { publico: publicoCss, painel: painelCss };
let atual = null;

export function aplicarEstilo(layout = 'publico', classeBody = '') {
  document.body.className = classeBody;
  if (layout === atual) return;
  let elemento = document.getElementById('estilo-layout');
  if (!elemento) {
    elemento = document.createElement('style');
    elemento.id = 'estilo-layout';
    document.head.append(elemento);
  }
  elemento.textContent = FOLHAS[layout] || FOLHAS.publico;
  atual = layout;
}
