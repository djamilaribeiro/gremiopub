/* fundo.js · SITE PÚBLICO · o fundo 3D (favo no hero, ondas de voz no resto)
   Roda numa linha separada do navegador (Worker + OffscreenCanvas): o desenho pesado não trava rolagem, toque nem cliques,
   mesmo em celular ou computador fraco. Onde o navegador não tem isso, efeitos.js carrega este mesmo arquivo e desenha na página.
   Recebe de efeitos.js só números: ponteiro, rolagem, tamanho da tela e posição do hero. Devolve só {fora} (véu de leitura). */
'use strict';
function GremioFundo(cv, cvOndas, novo, S, avisa) {
  let mx = -9999, my = -9999, tx = 0, ty = 0, rm = !!S.rm;
  /* =====================================================================
     FUNDO
     Câmera fixa a uma altura Hc, olhando para o horizonte (linha yH da tela).
     Um ponto do chão (x, z) com altura h aparece em:
       sx = W/2 + (x - camX) * F / z      sy = yH + (Hc - h) * F / z
     Quanto maior z, mais longe: menor, mais alto na tela, mais névoa, mais desfoque.
     ===================================================================== */
  const g = cv.getContext('2d', { alpha: false }); if (!g) throw new Error('sem canvas 2d');
  const mk = () => { const c = novo(); return [c, c.getContext('2d')]; };
  const [A, ga] = mk(), [B1, gb1] = mk(), [B2, gb2] = mk(), [B3, gb3] = mk(), [SK, gsk] = mk(), [FL, gfl] = mk();
  /* as ondas têm canvas próprio, por cima do fundo: fora do hero o céu desfocado fica parado e só a faixa das ondas é redesenhada */
  const g2 = cvOndas.getContext('2d'), [Lc, gl] = mk();
  let sujoY = 0, ondasLimpas = true;

  const SQ = Math.sqrt(3), PI = Math.PI, COS = Math.cos, SIN = Math.sin, EXP = Math.exp, ABS = Math.abs;
  const cl = (v, a, b) => v < a ? a : v > b ? b : v;
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const rgb = (a, al) => al == null ? `rgb(${a[0] | 0},${a[1] | 0},${a[2] | 0})` : `rgba(${a[0] | 0},${a[1] | 0},${a[2] | 0},${al})`;
  const BG = [26, 20, 26], SKY = [14, 10, 14], HAZE = [50, 34, 31], FLOOR = [11, 8, 11], TOP = [70, 58, 59], WALL_F = [46, 37, 40], WALL_S = [33, 26, 31],
    HOT = [229, 147, 18], GOLD = [244, 179, 21], WAVE = [255, 204, 72], WAVE_FAR = [240, 184, 64], LUME = '244,131,21', WAX = [92, 76, 72];
  /* vértices do hexágono (ponta para a frente) e normais das paredes */
  const VA = [0, 1, 2, 3, 4, 5].map(i => PI / 6 + i * PI / 3), VC = VA.map(COS), VS = VA.map(SIN);
  const TX = [0, 0, 0, 0, 0, 0], TY = TX.slice(), BX = TX.slice(), BY = TX.slice(), BORDA = [0, 1, 2, 3];
  let RV = new Float64Array(24 * 64), RC = [];   /* vértices da fileira atual (topo x, topo y, base y) */
  const NA = [0, 1, 2, 3, 4, 5].map(i => PI / 3 + i * PI / 3), NC = NA.map(COS), NS = NA.map(SIN);

  let W = 0, H = 0, dpr = 1, cap = 1, mob = false, yH = 0, F = 1, Hc = 1, zN = 1, zF = 1, cells = [], sky = null, grain = null;
  let wavesA = 0, lt = 0, slow = 0, hx = 1, ptr = 0, lx = 0, ly = 0, camX = 0, camY = 0, focusY = 0, travel = 0, scrollZ = 0, lines = [];

  /* textura de grão das plataformas (fica nítida só na faixa de foco) */
  function mkGrain() {
    const [c, x] = mk(); c.width = c.height = 160;
    const im = x.createImageData(160, 160);
    for (let i = 0; i < im.data.length; i += 4) { const v = Math.random() * 255; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 16; }
    x.putImageData(im, 0, 0); return ga.createPattern(c, 'repeat');
  }

  function build() {
    mob = W < 700;
    yH = Math.round(H * (mob ? .4 : .36));
    const below = H - yH, wNear = mob ? Math.max(64, W / 4.8) : cl(W / 13, 84, 128);
    F = below / .46; Hc = SQ * below / wNear;
    zN = Hc * F / (below + 60); zF = zN * (mob ? 3.6 : 4.8);
    /* favo: linhas de trás para frente; em cada linha, de fora para dentro */
    cells = [];
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let r = 0; ; r++) {
      const z = zN + 1.5 * r; if (z > zF) break;
      const half = (W / 2 + 140) * z / F + 2, c0 = Math.floor(-half / SQ), c1 = Math.ceil(half / SQ);
      for (let c = c0; c <= c1; c++) {
        const x = SQ * (c + (r & 1 ? .5 : 0));
        const n = .5 + .5 * SIN(x * .23 + 1.3) * SIN(z * .19 + .4) + .25 * SIN(x * .61 - z * .47);
        cells.push({ x, z, j: rnd() * 2 - 1, e: 0, b: .1 + .7 * Math.pow(cl(n, 0, 1), 3) + .1 * rnd() });
      }
    }
    cells.sort((a, b) => b.z - a.z || ABS(b.x) - ABS(a.x));
    { let mr = 1, run = 0, zp = NaN; for (const c of cells) { run = c.z === zp ? run + 1 : 1; zp = c.z; if (run > mr) mr = run; } RV = new Float64Array(24 * mr); RC = new Array(mr); }
    /* ondas de voz: linhas deitadas no mesmo chão, cada uma com sua "voz" */
    const NL = mob ? 18 : 30;
    lines = []; for (let i = 0; i < NL; i++) lines.push({ i, s: i * 1.618 % 1, amp: .55 + .9 * ((i * 7) % 5) / 4 });
    /* céu: escuro em cima, névoa quente na linha do horizonte, volta ao fundo embaixo */
    sky = ga.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, rgb(SKY)); sky.addColorStop(cl(yH / H - .2, 0, 1), rgb(mix(SKY, BG, .6)));
    sky.addColorStop(yH / H, rgb(HAZE)); sky.addColorStop(cl(yH / H + .16, 0, 1), rgb(mix(HAZE, BG, .7))); sky.addColorStop(1, rgb(BG));
    grain = mkGrain();
    /* céu e chão são fixos: pintados uma vez por tamanho de tela e só copiados a cada quadro */
    for (const c of [SK, FL, Lc, cvOndas]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    gsk.setTransform(dpr, 0, 0, dpr, 0, 0); gsk.fillStyle = sky; gsk.fillRect(0, 0, W, H);
    const glow = gsk.createRadialGradient(W * .5, yH, 0, W * .5, yH, Math.max(W, H) * .5);   /* sol baixo atrás da névoa */
    glow.addColorStop(0, `rgba(${LUME},.13)`); glow.addColorStop(.3, `rgba(${LUME},.035)`); glow.addColorStop(1, `rgba(${LUME},0)`);
    gsk.fillStyle = glow; gsk.fillRect(0, 0, W, H);
    serra(gsk);
    gfl.setTransform(dpr, 0, 0, dpr, 0, 0); gfl.drawImage(SK, 0, 0, W, H);
    const yFar = yH + Hc * F / zF, fl = gfl.createLinearGradient(0, yH, 0, H);   /* chão escuro lá embaixo: as frestas entre as plataformas ficam fundas */
    fl.addColorStop(0, rgb(HAZE)); fl.addColorStop(cl((yFar - yH) / (H - yH), 0, 1), rgb(HAZE)); fl.addColorStop(cl((yFar - yH) / (H - yH) + .22, 0, 1), rgb(mix(FLOOR, HAZE, .3))); fl.addColorStop(1, rgb(FLOOR));
    gfl.fillStyle = fl; gfl.fillRect(0, yH, W, H - yH);
    gfl.fillStyle = glow; gfl.fillRect(0, 0, W, H);
  }
  /* nas ondas (fora do hero) o fundo desfocado é sempre o mesmo céu: monta uma vez e reaproveita */
  let fxOk = false;
  function size() {
    fxOk = false;
    dpr = Math.min(S.dpr || 1, 1) * cap;   /* o fundo fica atrás e desfocado: 1 pixel por pixel CSS basta e economiza bateria */
    W = S.W; H = S.H;
    const w = Math.round(W * dpr), h = Math.round(H * dpr);
    cv.width = A.width = w; cv.height = A.height = h;
    B1.width = Math.max(1, w >> 1); B1.height = Math.max(1, h >> 1);
    B2.width = Math.max(1, w >> 2); B2.height = Math.max(1, h >> 2);
    B3.width = Math.max(1, w >> 3); B3.height = Math.max(1, h >> 3);
    focusY = H * .62;
    build();
  }
  const fogAt = z => Math.pow(cl((z - zN) / (zF * .97 - zN), 0, 1), .9);

  /* ---------- o favo ---------- */
  function drawHive(t, alpha, dt) {
    const x = ga, on = mx > -1000 && !rm;
    /* ponteiro projetado no chão */
    let pX = 0, pZ = -1;
    if (on && my > yH + 4) { const zz = Hc * F / (my - yH); pZ = zz + scrollZ; pX = (mx - W / 2) * zz / F + camX; }
    const ku = 1 - EXP(-dt * 9), kd = 1 - EXP(-dt * 2.6), s2 = 2 * 2.7 * 2.7;
    x.globalAlpha = alpha;

    x.drawImage(FL, 0, 0, W, H);
    /* luz que vem de baixo: brilho no chão entre as plataformas acesas */
    x.globalCompositeOperation = 'lighter';
    for (const c of cells) {
      let heat = 0;
      if (pZ > 0) { const u = c.x - pX, w = (c.z - pZ) * 1.15, q = (u * u + w * w) / s2; if (q < 9) heat = EXP(-q); }
      c.e += (heat - c.e) * (heat > c.e ? ku : kd); if (c.e < .004) c.e = 0;
      if (!c.e) continue;
      const z = c.z - scrollZ; if (z < zN * .7) continue;
      const k = F / z, sx = W / 2 + (c.x - camX) * k, sy = yH + (Hc + camY) * k, r = 1.7 * k * (1 + .6 * c.e);
      x.save(); x.translate(sx, sy); x.scale(1, Hc / z);
      const gr = x.createRadialGradient(0, 0, 0, 0, 0, r);
      gr.addColorStop(0, `rgba(${LUME},${.7 * c.e * c.e})`); gr.addColorStop(1, `rgba(${LUME},0)`);
      x.fillStyle = gr; x.beginPath(); x.arc(0, 0, r, 0, PI * 2); x.fill(); x.restore();
    }
    x.globalCompositeOperation = 'source-over';

    /* plataformas, de trás para frente, uma fileira por vez.
       Peças da mesma fileira nunca se encostam, então as paredes apagadas da fileira inteira saem num traço só
       (a cor delas só depende da distância e do lado), assim como a contraluz das bordas. Fica igual e custa bem menos. */
    const rr = .87, n = cells.length;
    for (let k0 = 0, k1; k0 < n; k0 = k1) {
      const zr = cells[k0].z; k1 = k0 + 1; while (k1 < n && cells[k1].z === zr) k1++;
      const z0 = zr - scrollZ; if (z0 < zN * .62) continue;
      const fog = fogAt(z0);
      let nv = 0;
      for (let q = k0; q < k1; q++) {
        const c = cells[q], e = c.e, o = nv * 24;
        const h = c.b + .07 * (SIN(c.x * .42 + t * .7) + SIN(c.z * .37 - t * .52 + 1.7)) + 1.5 * e * (1.15 - c.b);
        let vis = false;
        for (let i = 0; i < 6; i++) {
          const vx = c.x + rr * VC[i] - camX, vz = z0 + rr * VS[i], k = F / vz, X = W / 2 + vx * k, Y = yH + (Hc + camY - h) * k;
          RV[o + i] = X; RV[o + 6 + i] = Y; RV[o + 12 + i] = yH + (Hc + camY) * k;
          if (Y < H + 20 && X > -60 && X < W + 60) vis = true;
        }
        if (!vis) continue;
        RC[nv++] = c;
      }
      if (!nv) continue;
      /* paredes apagadas: até 6 lados, um preenchimento por lado */
      for (let i = 0; i < 6; i++) {
        const j = (i + 1) % 6; let any = false;
        for (let m = 0; m < nv; m++) {
          const c = RC[m], o = m * 24; if (c.e > .01 || RV[o] - RV[o + 2] <= 4) continue;
          const mxw = c.x + rr * (VC[i] + VC[j]) / 2 - camX, mzw = z0 + rr * (VS[i] + VS[j]) / 2;
          if (-(NC[i] * mxw + NS[i] * mzw) <= 0) continue;
          if (!any) { x.beginPath(); any = true; }
          x.moveTo(RV[o + i], RV[o + 12 + i]); x.lineTo(RV[o + j], RV[o + 12 + j]); x.lineTo(RV[o + j], RV[o + 6 + j]); x.lineTo(RV[o + i], RV[o + 6 + i]); x.closePath();
        }
        if (any) { x.fillStyle = rgb(mix(mix(WALL_S, WALL_F, cl(-NS[i], 0, 1)), HAZE, fog * .92)); x.fill(); }
      }
      /* topos e chanfros apagados: cada peça tem sua cor de cera */
      let anyS = false;
      for (let m = 0; m < nv; m++) {
        const c = RC[m], o = m * 24; if (c.e > .01) continue;
        const tint = 1 + .055 * c.j, sh = tint * (.82 + .4 * c.b), f5 = fog * .95, wpx = RV[o] - RV[o + 2];
        const t0 = TOP[0] * sh + (HAZE[0] - TOP[0] * sh) * f5, t1 = TOP[1] * sh + (HAZE[1] - TOP[1] * sh) * f5, t2 = TOP[2] * sh + (HAZE[2] - TOP[2] * sh) * f5;
        x.beginPath(); x.moveTo(RV[o], RV[o + 6]); for (let i = 1; i < 6; i++) x.lineTo(RV[o + i], RV[o + 6 + i]); x.closePath();
        x.fillStyle = `rgb(${t0 | 0},${t1 | 0},${t2 | 0})`; x.fill();
        if (wpx > 16) {
          const cx = (RV[o] + RV[o + 3]) / 2, cy = (RV[o + 7] + RV[o + 10]) / 2, s = .74;
          x.beginPath(); for (let i = 0; i < 6; i++) { const px = cx + (RV[o + i] - cx) * s, py = cy + (RV[o + 6 + i] - cy) * s; i ? x.lineTo(px, py) : x.moveTo(px, py); } x.closePath();
          const w0 = WAX[0] * tint, w1 = WAX[1] * tint, w2 = WAX[2] * tint;
          const a0 = w0 + (t0 - w0) * .45, a1 = w1 + (t1 - w1) * .45, a2 = w2 + (t2 - w2) * .45;
          x.fillStyle = `rgba(${(a0 + (HAZE[0] - a0) * fog) | 0},${(a1 + (HAZE[1] - a1) * fog) | 0},${(a2 + (HAZE[2] - a2) * fog) | 0},.55)`; x.fill();
          anyS = true;
        }
      }
      /* contraluz do horizonte nas bordas de trás, a fileira inteira de uma vez */
      if (anyS) {
        x.beginPath();
        for (let m = 0; m < nv; m++) {
          const c = RC[m], o = m * 24; if (c.e > .01 || RV[o] - RV[o + 2] <= 16) continue;
          x.moveTo(RV[o + 5], RV[o + 11]); for (const i of BORDA) x.lineTo(RV[o + i], RV[o + 6 + i]);
        }
        x.strokeStyle = `rgba(240,190,120,${.06 + .16 * (1 - fog)})`; x.lineWidth = 1; x.stroke();
      }
      /* peças acesas pelo ponteiro: uma por uma, com o brilho que sobe da base */
      for (let m = 0; m < nv; m++) {
        const c = RC[m], e = c.e; if (e <= .01) continue;
        const o = m * 24;
        for (let i = 0; i < 6; i++) { TX[i] = BX[i] = RV[o + i]; TY[i] = RV[o + 6 + i]; BY[i] = RV[o + 12 + i]; }
        const wpx = TX[0] - TX[2], tint = 1 + .055 * c.j;
        if (wpx > 4) for (let i = 0; i < 6; i++) {
          const j = (i + 1) % 6, mxw = c.x + rr * (VC[i] + VC[j]) / 2 - camX, mzw = z0 + rr * (VS[i] + VS[j]) / 2;
          if (-(NC[i] * mxw + NS[i] * mzw) <= 0) continue;
          const front = cl(-NS[i], 0, 1), base = mix(WALL_S, WALL_F, front);
          let col = mix(base, HAZE, fog * .92);
          col = mix(col, HOT, Math.min(1, e * .85));
          x.beginPath(); x.moveTo(BX[i], BY[i]); x.lineTo(BX[j], BY[j]); x.lineTo(TX[j], TY[j]); x.lineTo(TX[i], TY[i]); x.closePath();
          x.fillStyle = rgb(col); x.fill();
          if (e > .05) {   /* parede acesa por baixo: forte na base, some no topo */
            const gr = x.createLinearGradient(0, BY[i], 0, TY[i]);
            gr.addColorStop(0, `rgba(${LUME},${.9 * e})`); gr.addColorStop(1, `rgba(${LUME},${.06 * e})`);
            x.fillStyle = gr; x.fill();
          }
        }
        let top = mix(TOP.map(v => v * tint * (.82 + .4 * c.b)), HAZE, fog * .95);
        top = mix(top, HOT, Math.min(1, e * 1.1)); if (e > .6) top = mix(top, GOLD, (e - .6) / .4 * .6);
        x.beginPath(); x.moveTo(TX[0], TY[0]); for (let i = 1; i < 6; i++) x.lineTo(TX[i], TY[i]); x.closePath();
        x.fillStyle = rgb(top); x.fill();
        if (wpx > 16) {
          const cx = (TX[0] + TX[3]) / 2, cy = (TY[1] + TY[4]) / 2, s = .74;
          x.beginPath(); for (let i = 0; i < 6; i++) { const px = cx + (TX[i] - cx) * s, py = cy + (TY[i] - cy) * s; i ? x.lineTo(px, py) : x.moveTo(px, py); } x.closePath();
          x.fillStyle = rgb(mix(top, [255, 214, 120], e * .45), .55); x.fill();
          x.beginPath(); x.moveTo(TX[5], TY[5]); x.lineTo(TX[0], TY[0]); x.lineTo(TX[1], TY[1]); x.lineTo(TX[2], TY[2]); x.lineTo(TX[3], TY[3]);
          x.strokeStyle = `rgba(240,190,120,${(.06 + .16 * (1 - fog)) + .5 * e})`; x.lineWidth = 1; x.stroke();
        }
      }
    }
    /* grão de material só onde há plataforma */
    if (alpha > .05) { x.globalCompositeOperation = 'source-atop'; x.fillStyle = grain; x.globalAlpha = alpha * .9; x.fillRect(0, yH - 40, W, H - yH + 40); x.globalCompositeOperation = 'source-over'; }
    /* calor do ponteiro */
    if (ptr > .01 && pZ > 0) {
      x.globalCompositeOperation = 'lighter';
      const gr = x.createRadialGradient(mx, my, 0, mx, my, 260);
      gr.addColorStop(0, `rgba(${LUME},${.1 * ptr})`); gr.addColorStop(1, `rgba(${LUME},0)`);
      x.globalAlpha = alpha; x.fillStyle = gr; x.fillRect(mx - 260, my - 260, 520, 520);
      x.globalCompositeOperation = 'source-over';
    }
    x.globalAlpha = 1;
  }

  /* ---------- horizonte: sol nascendo atrás da névoa e a serra de Itabirito com o Pico ---------- */
  function serra(c) {
    const sx = W * (mob ? .62 : .66), sr = Math.max(W, H) * (mob ? .16 : .1), sy = yH + sr * .3;
    c.save(); c.beginPath(); c.rect(0, 0, W, yH + 2); c.clip();   /* nada passa da linha do horizonte */
    /* sol: disco mel bem macio, metade escondido atrás da serra */
    let gr = c.createRadialGradient(sx, sy, 0, sx, sy, sr * 2.6);
    gr.addColorStop(0, 'rgba(255,190,90,.2)'); gr.addColorStop(.3, `rgba(${LUME},.1)`); gr.addColorStop(.62, `rgba(${LUME},.03)`); gr.addColorStop(1, `rgba(${LUME},0)`);
    c.fillStyle = gr; c.fillRect(0, 0, W, yH + sr);
    gr = c.createRadialGradient(sx, sy, sr * .82, sx, sy, sr);
    gr.addColorStop(0, 'rgba(250,176,72,.22)'); gr.addColorStop(1, 'rgba(250,176,72,0)');
    c.fillStyle = gr; c.beginPath(); c.arc(sx, sy, sr, 0, Math.PI * 2); c.fill();
    /* serra: duas camadas, a mais distante mais clara (perspectiva do ar) */
    const pk = W * (mob ? .72 : .56), ph = H * (mob ? .1 : .135), pw = ph * 2.46;
    /* perfil do Pico do Itabirito tirado de uma foto (altura relativa, da esquerda para a direita):
       encosta esquerda longa, torre estreita de topo com dois dentes, lado direito mais íngreme com um ombro */
    const PERFIL = [.02, .1, .18, .2, .28, .3, .36, .4, .46, .54, .62, .72, .84, 1, .95, .92, 1, 1, .8, .54, .46, .3, .28, .18, .14, .08, .08, .04, .02, 0, 0];
    const perfil = u => { if (u <= 0 || u >= 1) return 0; const f = u * (PERFIL.length - 1), i = f | 0, r = f - i; return PERFIL[i] + (PERFIL[i + 1] - PERFIL[i]) * r; };
    const crista = (x, f, a) => a * (.55 + .25 * Math.sin(x * f * 1.7 + 1.3) + .14 * Math.sin(x * f * 4.1 + .4) + .06 * Math.sin(x * f * 11 + 2));
    const camada = (f, a, cor, pico) => {
      c.beginPath(); c.moveTo(-10, yH + 4);
      for (let x = -10; x <= W + 10; x += 4) {
        let h = crista(x / W, f, a);
        if (pico) {
          h = Math.max(h, h * .6 + perfil((x - pk) / pw + .5) * ph);
        }
        c.lineTo(x, yH - h);
      }
      c.lineTo(W + 10, yH + 4); c.closePath();
      const lg = c.createLinearGradient(0, yH - ph * 1.1, 0, yH + 2);
      lg.addColorStop(0, rgb(cor, .95)); lg.addColorStop(.7, rgb(cor, .85)); lg.addColorStop(1, rgb(HAZE, .9));   /* a base some na névoa */
      c.fillStyle = lg; c.fill();
    };
    camada(3.1, H * .07, mix(HAZE, BG, .3), false);
    camada(2.2, H * .04, mix(HAZE, SKY, .55), true);
    c.restore();
  }

  /* ---------- ondas de voz deitadas no chão, vindo devagar do horizonte ---------- */
  function drawWaves(t, alpha) {
    const NL = lines.length, z0 = zN * 1.25, z1 = zN * 7, span = z1 - z0, step = mob ? 7 : 6;
    let pX = 0, pZ = -1;
    if (ptr > .003 && ly > yH + 4) { pZ = Hc * F / (ly - yH); pX = (lx - W / 2) * pZ / F + camX; }
    const zFoc = z0 + span * .16;
    const order = lines.map(L => { let p = ((L.i / NL) * span - travel) % span; if (p < 0) p += span; return { L, z: z0 + p }; }).sort((a, b) => b.z - a.z);
    /* limpa só a faixa onde houve onda no quadro anterior */
    const x = gl; x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
    const y0 = Math.max(0, Math.floor(sujoY * dpr)); x.clearRect(0, y0, Lc.width, Lc.height - y0); x.setTransform(dpr, 0, 0, dpr, 0, 0);
    let topo = H, fundoAnt = -1e9;   /* fundoAnt: o ponto mais baixo das ondas já desenhadas (mais distantes) */
    x.lineJoin = x.lineCap = 'round';
    for (const { L, z } of order) {
      const k = F / z, fog = Math.pow((z - z0) / span, .55), near = 1 - fog;
      const appear = cl((z1 - z) / (span * .12), 0, 1) * Math.pow(cl((z - z0) / (span * .2), 0, 1), 1.3);   /* nasce no horizonte e some antes de chegar perto */
      if (appear <= 0) continue;
      const ys = [], hot = [];
      for (let sx = -step, n = 0; sx <= W + step; sx += step, n++) {
        const wx = (sx - W / 2) / k + camX, s = L.s * 40;
        const env = L.amp * (.3 + .7 * Math.pow(Math.max(0, SIN(wx * .16 + t * .22 + s)), 2)) * (.65 + .35 * SIN(wx * .045 - s));
        let el = env * (SIN(wx * 1.1 + t * 1.0 + s) + .35 * SIN(wx * 2.6 - t * 1.5 + s * 2)), lit = 0;
        if (pZ > 0) {
          const u = wx - pX, w = (z - pZ) * .7; lit = EXP(-(u * u + w * w) / 9) * ptr;
          if (lit > .01) el += lit * (1 + env) * SIN(wx * 3.4 - t * 7 + L.i);
        }
        ys.push(yH + (Hc + camY - el) * k); hot.push(lit);
      }
      /* o que está na frente esconde o que está atrás (terreno), com a mesma cor do céu */
      /* (só apaga até onde as ondas de trás chegam: abaixo disso não há nada, e o resultado é o mesmo) */
      let lo = H, hi = -1e9; for (let n = 0; n < ys.length; n++) { const v = ys[n]; if (v < lo) lo = v; if (v > hi) hi = v; }
      const B = Math.min(H + 10, fundoAnt + 14);
      if (B > lo) {
        x.beginPath(); x.moveTo(-step, ys[0]); for (let n = 1; n < ys.length; n++) x.lineTo(-step + n * step, ys[n]);
        for (let n = ys.length - 1; n >= 0; n--) x.lineTo(-step + n * step, ys[n] > B ? ys[n] : B);
        x.closePath();
        x.globalCompositeOperation = 'destination-out'; x.globalAlpha = .85 * appear; x.fillStyle = '#000'; x.fill(); x.globalCompositeOperation = 'source-over';
      }
      if (hi > fundoAnt) fundoAnt = hi; if (lo < topo) topo = lo;
      x.globalAlpha = appear;
      x.beginPath(); x.moveTo(-step, ys[0]); for (let n = 1; n < ys.length; n++) x.lineTo(-step + n * step, ys[n]);
      const blur = cl(ABS(z - zFoc) / (span * .45), 0, 1), col = mix(WAVE_FAR, WAVE, near), al = .26 + .6 * near;
      x.strokeStyle = rgb(col, al * (.25 + .2 * (1 - blur))); x.lineWidth = 1.5 + 6 * blur * (.4 + near); x.stroke();   /* halo desfocado */
      x.strokeStyle = rgb(col, al * (1 - .75 * blur)); x.lineWidth = .7 + 1.1 * near; x.stroke();
      /* trecho tocado pelo ponteiro acende */
      if (pZ > 0) {
        x.globalCompositeOperation = 'lighter'; x.beginPath(); let run = false, any = false;
        for (let n = 0; n < ys.length; n++) { if (hot[n] > .12) { const px = -step + n * step; run ? x.lineTo(px, ys[n]) : x.moveTo(px, ys[n]); run = any = true; } else run = false; }
        if (any) { x.strokeStyle = `rgba(255,214,102,${.5 * appear})`; x.lineWidth = 2.6 * (.5 + near); x.stroke(); }
        x.globalCompositeOperation = 'source-over';
      }
    }
    x.globalAlpha = 1;
    /* passa para a tela com um desfoque leve (as ondas nunca brigam com o texto), só na faixa que mudou */
    const a = Math.max(0, Math.floor(Math.min(sujoY, topo - 24) * dpr)), hgt = Lc.height - a;
    g2.setTransform(1, 0, 0, 1, 0, 0); g2.clearRect(0, a, Lc.width, hgt);
    if (hgt > 0) { g2.globalAlpha = alpha * .85; g2.filter = `blur(${(1.3 * dpr).toFixed(1)}px)`; g2.drawImage(Lc, 0, a, Lc.width, hgt, 0, a, Lc.width, hgt); g2.filter = 'none'; g2.globalAlpha = 1; }
    sujoY = topo - 24; ondasLimpas = false;
    wavesA = alpha;
  }

  /* ---------- montagem: desfoque por distância (profundidade de campo) ---------- */
  /* desenha uma camada só numa faixa vertical, com bordas suaves feitas em degraus finos (barato, sem máscara) */
  function strip(img, sc, y0, y1, y2, y3, amax) {
    const w = cv.width, h = cv.height, iw = img.width, ih = img.height, steps = 10, put = (a, b, al) => {
      a = cl(a, 0, H); b = cl(b, 0, H); if (b - a < .5 || al <= .01) return;
      g.globalAlpha = al * amax; g.drawImage(img, 0, a * dpr * sc, iw, (b - a) * dpr * sc, 0, a * dpr, w, (b - a) * dpr);
    };
    for (let i = 0; i < steps; i++) { const a = y0 + (y1 - y0) * i / steps, b = y0 + (y1 - y0) * (i + 1) / steps; put(a, b, (i + .5) / steps); }
    put(y1, y2, 1);
    for (let i = 0; i < steps; i++) { const a = y2 + (y3 - y2) * i / steps, b = y2 + (y3 - y2) * (i + 1) / steps; put(a, b, 1 - (i + .5) / steps); }
    g.globalAlpha = 1;
  }
  function compose(hive) {
    gb1.drawImage(A, 0, 0, B1.width, B1.height);
    gb2.drawImage(B1, 0, 0, B2.width, B2.height);
    gb3.drawImage(B2, 0, 0, B3.width, B3.height);
    g.setTransform(1, 0, 0, 1, 0, 0);
    /* camada 1: tudo bem desfocado (o fundo do fundo) */
    gb1.drawImage(B3, 0, 0, B1.width, B1.height);   /* sobe em dois passos: desfoque mais macio, sem quadradinhos */
    g.drawImage(B1, 0, 0, cv.width, cv.height);
    /* camada 2: desfoque médio, da névoa para baixo */
    strip(B2, B2.height / cv.height, yH + H * .03, yH + H * (hive ? .2 : .3), H, H, hive ? 1 : .9);
    /* camada 3: nítido só na faixa de foco (no hero ela segue o ponteiro); nas ondas, quase nada nítido */
    if (hive) strip(A, 1, focusY - H * .26, focusY - H * .09, focusY + H * .07, focusY + H * .24, 1);
    else strip(A, 1, H * .62, H, H, H, .5);
  }

  /* no máximo ~60 quadros por segundo, mesmo em telas de 120/144 Hz. O favo e as ondas têm ritmo próprio:
     se o favo pesar e cair para 30, as ondas (bem mais leves) continuam a 60. */
  let ultimo = -1e9, foraAtual = null, modo = 0;
  const passos = [1000 / 61, 1000 / 61], lentos = [0, 0];
  const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : f => setTimeout(() => f(performance.now()), 16);
  function loop(now) {
    raf(loop);
    if (now - ultimo < passos[modo] - 2) return;
    ultimo = now; frame(now);
  }
  function frame(now) {
    mx = S.mx; my = S.my; tx = S.tx; ty = S.ty;
    const dt = Math.min(.05, (now - lt) / 1000 || .016); lt = now;
    const md = modo;
    if (dt > .034) lentos[md]++; else lentos[md] = Math.max(0, lentos[md] - 1);
    if (lentos[md] > 45 && md === 0 && cap > .7) { cap = .7; lentos[md] = 0; size(); }   /* aparelho lento: favo em resolução menor (ele já é desfocado) */
    else if (lentos[md] > 45 && passos[md] < 30) { passos[md] = 1000 / 31; lentos[md] = 0; }   /* ainda lento: anda a 30 quadros, sem pesar no resto */
    const t = rm ? 0 : now / 1000;
    const y = S.sy, rb = S.hb - y;   /* fundo do hero na tela, sem medir o DOM a cada quadro */
    const alvo = S.hh > 0 ? cl((rb - H * .2) / (H * .5), 0, 1) : 0;
    hx += (alvo - hx) * (1 - EXP(-dt * 5)); if (rm || ABS(alvo - hx) < .004) hx = alvo;   /* sem animação: vai direto ao estado certo */
    modo = hx > 0 ? 0 : 1;
    const fora = hx < .4; if (fora !== foraAtual) { foraAtual = fora; avisa({ fora }); }   /* liga o véu de leitura do CSS */
    const on = mx > -1000 && !rm;
    if (on) { lx = mx; ly = my; }
    ptr += ((on ? 1 : 0) - ptr) * (1 - EXP(-dt * 5));
    /* parallax real: a câmera desliza um pouco com o ponteiro (perto anda mais que longe) */
    camX += (tx * .7 - camX) * (1 - EXP(-dt * 2.2)); camY += (ty * .35 - camY) * (1 - EXP(-dt * 2.2));
    /* rolar empurra a câmera para dentro do favo e faz as ondas virem do horizonte */
    scrollV = y - lastY; lastY = y;
    scrollZ = Math.min(H, y) * .0012 * zN;
    travel += (rm ? 0 : dt * .32) + scrollV * .0035;
    if (on && S.hh > 0 && rb > 0) focusY += (cl(my, H * .5, H * .95) - focusY) * (1 - EXP(-dt * 3)); else focusY += (H * .62 - focusY) * (1 - EXP(-dt * 1.5));

    /* o céu só precisa ir para baixo do favo quando o favo está transparente (ele mesmo começa pintando o chão por cima de tudo) */
    ga.setTransform(dpr, 0, 0, dpr, 0, 0); ga.globalAlpha = 1;
    if ((hx > 0 && hx < 1) || (hx <= 0 && !fxOk)) ga.drawImage(SK, 0, 0, W, H);
    if (hx > 0) drawHive(t, hx, dt);
    wavesA = 0; if (hx < 1) drawWaves(t, 1 - hx);
    if (hx > 0) { compose(hx > .5); fxOk = false; }
    else if (!fxOk) { compose(false); fxOk = true; }   /* fora do hero o fundo é sempre o mesmo céu desfocado: pinta uma vez e fica parado */
    if (!wavesA && !ondasLimpas) { g2.setTransform(1, 0, 0, 1, 0, 0); g2.clearRect(0, 0, cvOndas.width, cvOndas.height); ondasLimpas = true; sujoY = 0; }
  }

  let lastY = S.sy, scrollV = 0;
  size(); lt = performance.now();
  if (rm) frame(lt); else raf(loop);
  return {
    tamanho() { size(); if (rm) frame(performance.now()); },
    quadro() { if (rm) frame(performance.now()); }
  };
}

/* dentro do Worker: recebe o canvas da página e as atualizações de efeitos.js */
if (typeof document === 'undefined' && typeof postMessage === 'function') {
  const S = {}; let api = null;
  self.onmessage = e => {
    const m = e.data;
    if (m.cv) {
      Object.assign(S, m.s);
      try { api = GremioFundo(m.cv, m.cv2, () => new OffscreenCanvas(1, 1), S, msg => postMessage(msg)); postMessage({ pronto: 1 }); }
      catch (err) { postMessage({ falhou: 1 }); }
      return;
    }
    Object.assign(S, m);
    if (!api) return;
    if (m.W) api.tamanho(); else api.quadro();
  };
}
