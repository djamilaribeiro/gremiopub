/* efeitos.js · SITE PÚBLICO · camada visual (não toca no back end nem no app.js)
   - Fundo em perspectiva real: uma câmera olha um chão que vai até o horizonte.
     No hero, o chão é um favo de plataformas hexagonais; no resto do site, linhas de voz deitadas no mesmo chão.
   - Profundidade: névoa quente no horizonte, desfoque que aumenta com a distância (o foco acompanha o ponteiro no hero),
     parallax de verdade (o que está perto anda mais que o que está longe) e textura nas plataformas.
   - Leitura em primeiro lugar: o fundo nunca fica nítido atrás do texto. */
(() => {
  'use strict';
  const d = document, root = d.documentElement, $ = s => d.querySelector(s);
  const rm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  let mx = -9999, my = -9999, tx = 0, ty = 0;
  const off = () => { mx = my = -9999; manda(); };
  const hr = $('.hero'), par = [...d.querySelectorAll('.hvoz,.hslot')];
  const pv = (k, v) => { for (const el of par) el.style.setProperty(k, v); };   /* só o título e a foto usam: mudar no <html> recalcularia o estilo da página inteira */
  let hFora = false;   /* hero já saiu da tela: não precisa mais mexer no parallax dele */
  /* o fundo (fundo.js) recebe ponteiro e rolagem no máximo uma vez por quadro */
  let envia = null, pend = false;
  const S = { mx: -9999, my: -9999, tx: 0, ty: 0, sy: scrollY, hb: 0, hh: 0, W: innerWidth, H: innerHeight, dpr: devicePixelRatio || 1, rm };
  const manda = () => {
    if (pend || !envia) return; pend = true;
    requestAnimationFrame(() => { pend = false; S.mx = mx; S.my = my; S.tx = tx; S.ty = ty; S.sy = scrollY; envia({ mx, my, tx, ty, sy: S.sy }); });
  };

  /* ---------- ponteiro e dedo ---------- */
  addEventListener('pointermove', e => {
    mx = e.clientX; my = e.clientY;
    tx = e.clientX / innerWidth * 2 - 1; ty = e.clientY / innerHeight * 2 - 1;
    if (!hFora) pv('--px', tx.toFixed(3));
    manda();
  }, { passive: true });
  addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') off(); });
  addEventListener('pointercancel', off);
  root.addEventListener('mouseleave', off);
  const tp = e => { const t = e.touches[0]; if (t) { mx = t.clientX; my = t.clientY; manda(); } };
  addEventListener('touchstart', tp, { passive: true });
  addEventListener('touchmove', tp, { passive: true });
  addEventListener('touchend', off, { passive: true });
  addEventListener('touchcancel', off, { passive: true });

  /* ---------- data de hoje no cabeçalho do hero, como num jornal ---------- */
  const hj = $('[data-hoje]');
  if (hj) { const s = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }); hj.textContent = s.charAt(0).toUpperCase() + s.slice(1); }

  /* ---------- rolagem: menu compacto e variável --sy para o parallax do CSS ---------- */
  let sk = false, lastTop = scrollY, sFora = false;
  const ABSY = Math.abs;
  const onScroll = () => {
    if (sk) return; sk = true;
    requestAnimationFrame(() => {
      sk = false;
      const y = scrollY;
      hFora = y > 1000; if (!hFora || !sFora) pv('--sy', Math.round(Math.min(y, 1000)));   /* o CSS limita em 900 */
      sFora = hFora; manda();
      root.classList.toggle('rolou', y > 40);
      /* celular: esconde o topo ao descer lendo, mostra ao subir */
      if (ABSY(y - lastTop) > 8) { root.classList.toggle('desce', y > lastTop && y > 160 && !d.querySelector('#menu.on')); lastTop = y; }
    });
  };
  addEventListener('scroll', onScroll, { passive: true }); onScroll();

  /* ---------- revelação ao rolar: texto sobe de leve, imagem abre como cortina ---------- */
  const SEL = '.pn,.fixo,.linha,.mast,.chips,main section>h2,.vazio,.casa .rv-i';
  const io = !rm && 'IntersectionObserver' in window ? new IntersectionObserver(es => {
    let k = 0;
    for (const en of es) if (en.isIntersecting) {
      en.target.style.setProperty('--d', Math.min(k++, 5) * .09 + 's'); en.target.classList.add('in'); io.unobserve(en.target);
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: .04 }) : null;
  const tag = n => {
    if (!io) return;
    const ok = el => !el.classList.contains('rv') && !(el.parentElement && el.parentElement.closest('.rv'));
    if (n.matches && n.matches(SEL) && ok(n)) { n.classList.add('rv'); io.observe(n); }
    n.querySelectorAll(SEL).forEach(el => { if (ok(el)) { el.classList.add('rv'); io.observe(el); } });
  };
  if (io) {
    tag(d.body);
    const mo = new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) tag(n); });
    ['#feed', '#lado'].map($).filter(Boolean).forEach(h => mo.observe(h, { childList: true, subtree: true }));
  }


  /* =====================================================================
     FUNDO 3D: o desenho fica em fundo.js. Onde dá, ele roda numa linha separada (Worker),
     então rolar, tocar e clicar nunca esperam o desenho do favo. Senão, roda aqui mesmo.
     ===================================================================== */
  const tela = id => { const c = d.createElement('canvas'); c.id = id; c.setAttribute('aria-hidden', 'true'); return c; };
  let cv = tela('gl'), cv2 = tela('gl2');   /* gl: céu e favo · gl2: ondas de voz (desfoque leve pelo CSS) */
  d.body.prepend(cv, cv2);
  const fora = v => { if (v !== root.classList.contains('fora')) root.classList.toggle('fora', v); };
  const heroPos = () => { if (!hr) return; const r = hr.getBoundingClientRect(); S.hb = r.bottom + scrollY; S.hh = r.height; };
  heroPos();
  let usouAqui = false;
  const aqui = () => {   /* plano B: desenha na própria página */
    if (usouAqui) return; usouAqui = true;
    if (cv.dataset.w) { const n = tela('gl'), n2 = tela('gl2'); cv.replaceWith(n); cv2.replaceWith(n2); cv = n; cv2 = n2; }
    const sc = d.createElement('script'); sc.src = 'fundo.js';
    sc.onload = () => {
      try {
        const api = window.GremioFundo(cv, cv2, () => d.createElement('canvas'), S, m => { if ('fora' in m) fora(m.fora); });
        envia = m => { Object.assign(S, m); if (m.W) api.tamanho(); else api.quadro(); };
      } catch (e) {}
    };
    d.head.appendChild(sc);
  };
  if (window.Worker && cv.transferControlToOffscreen && window.OffscreenCanvas) {
    try {
      const w = new Worker('fundo.js'), off = cv.transferControlToOffscreen(), off2 = cv2.transferControlToOffscreen(); cv.dataset.w = '1';
      let ok = false;
      w.onmessage = e => { const m = e.data; if (m.pronto) { ok = true; envia = x => w.postMessage(x); envia({ hb: S.hb, hh: S.hh, W0: 1 }); manda(); } else if (m.falhou) { w.terminate(); aqui(); } else if ('fora' in m) fora(m.fora); };
      w.onerror = () => { if (!ok) { w.terminate(); aqui(); } };
      w.postMessage({ cv: off, cv2: off2, s: S }, [off, off2]);   /* tamanho da tela vai junto; se mudar antes de ficar pronto, o resize abaixo reenvia */
    } catch (e) { aqui(); }
  } else aqui();

  let rt, tw = innerWidth, th = innerHeight;
  addEventListener('resize', () => {
    clearTimeout(rt);
    rt = setTimeout(() => {
      heroPos();
      if (innerWidth !== tw || Math.abs(innerHeight - th) > 120) { tw = innerWidth; th = innerHeight; S.W = tw; S.H = th; S.dpr = devicePixelRatio || 1; envia && envia({ W: tw, H: th, dpr: S.dpr, hb: S.hb, hh: S.hh }); }
      else envia && envia({ hb: S.hb, hh: S.hh });
    }, 150);
  });
  /* a altura do hero muda quando as fontes e a foto chegam: avisa o fundo */
  if (hr && 'ResizeObserver' in window) new ResizeObserver(() => { heroPos(); envia && envia({ hb: S.hb, hh: S.hh }); }).observe(hr);
})();

/* guarda fontes e fotos no aparelho para a próxima visita (ver sw.js). Só no site publicado (https):
   no computador do Tião (arquivo local ou localhost) não liga, para a edição ao vivo continuar aparecendo na hora. */
if ('serviceWorker' in navigator && location.protocol === 'https:') addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
