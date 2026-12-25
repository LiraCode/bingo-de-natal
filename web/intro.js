/* Vídeo de abertura (assets/intro.webm). Toca uma vez ao abrir o jogo; qualquer tecla ou clique pula.
 * Sem o arquivo, o jogo abre direto na tela inicial. window.introFim termina quando a tela inicial pode aparecer. */
window.introFim = new Promise((pronto) => {
  const q = new URLSearchParams(location.search);
  if (q.has('debug') && !q.has('intro')) { pronto(); return; }
  const tela = document.createElement('div'), v = document.createElement('video'), dica = document.createElement('p');
  tela.id = 'intro'; v.src = '../assets/intro.webm'; v.preload = 'auto'; v.playsInline = true;
  dica.textContent = 'Qualquer tecla pula';
  tela.append(v, dica); document.body.append(tela);
  let acabou = false, esperandoToque = false;
  const eventos = ['keydown', 'pointerdown'];
  function terminar(clarao) {
    if (acabou) return;
    acabou = true;
    v.pause();
    eventos.forEach(e => removeEventListener(e, toque, true));
    pronto();
    if (!clarao) { tela.remove(); return; }
    v.remove(); dica.remove(); tela.className = 'clarao';        // clarão que revela a tela inicial
    setTimeout(() => tela.remove(), 950);
  }
  function toque(e) {
    if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return;
    e.preventDefault(); e.stopImmediatePropagation();            // a tecla que pula não escolhe o modo
    if (esperandoToque) { esperandoToque = false; dica.textContent = 'Qualquer tecla pula'; v.play().catch(() => terminar(false)); } else terminar(true);
  }
  eventos.forEach(e => addEventListener(e, toque, true));
  v.onended = () => terminar(true);
  v.onerror = () => terminar(false);
  v.play().catch((err) => {
    if (acabou) return;
    if (err.name !== 'NotAllowedError') { terminar(false); return; }
    esperandoToque = true; dica.textContent = 'Aperte qualquer tecla para começar';   // navegador que só libera o som depois de um toque
  });
});
