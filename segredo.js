/* Segredo: 67 cliques no punho do canto superior esquerdo abrem uma foto num fundo 100% preto.
   A foto fica em img/segredo.jpg (também aceita .jpeg, .png ou .webp com o mesmo nome).
   Fecha com um clique/toque em qualquer lugar ou com Esc. */
(() => {
  const ALVO = 67, NOMES = ['img/segredo.jpg', 'img/segredo.jpeg', 'img/segredo.png', 'img/segredo.webp'];
  let n = 0, aberto = null;

  function fechar() {
    if (!aberto) return;
    aberto.remove(); aberto = null;
    document.documentElement.style.overflow = '';
    removeEventListener('keydown', tecla);
  }
  function tecla(e) { if (e.key === 'Escape') fechar(); }

  function abrir() {
    if (aberto) return;
    const tela = document.createElement('div');
    tela.setAttribute('role', 'dialog'); tela.setAttribute('aria-label', 'Foto secreta');
    tela.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#000;display:grid;place-items:center;cursor:zoom-out;touch-action:manipulation';
    const img = new Image();
    img.alt = '';
    img.style.cssText = 'display:block;max-width:100vw;max-height:100vh;max-height:100dvh;width:auto;height:auto;object-fit:contain;user-select:none;-webkit-user-select:none';
    let i = 0;
    img.onerror = () => { if (++i < NOMES.length) img.src = NOMES[i]; else img.remove(); };
    img.src = NOMES[0];
    tela.append(img);
    tela.addEventListener('click', fechar);
    document.body.append(tela);
    document.documentElement.style.overflow = 'hidden';
    addEventListener('keydown', tecla);
    aberto = tela;
  }

  /* só o punho do topo (celular) e o do menu lateral (computador); o do rodapé não conta */
  document.querySelectorAll('.topo .kanji, .menu .kanji').forEach(p => {
    p.style.touchAction = 'manipulation';   /* toques rápidos no celular não viram zoom */
    p.addEventListener('click', () => { if (++n >= ALVO) { n = 0; abrir(); } });
  });
})();
