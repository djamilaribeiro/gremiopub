'use strict';
/* =====================================================================
   Grêmio · Campeonatos (placar ao vivo) e área "Seja um juiz".
   Carrega ANTES do app.js e usa, na hora da chamada, o que ele define:
   $, esc, ok, db, toast, dm, hm, hoje.

   Leitura pública (já existe no banco, 06_esporte.sql):
     esp_torneios, esp_equipes, esp_jogos, esp_eventos, rpc esp_classificacao.
   Área do juiz (funções que o back end ainda precisa criar, ver JUIZ-BACKEND.md):
     esp_juiz_entrar, esp_juiz_assumir, esp_juiz_periodo, esp_juiz_lance,
     esp_juiz_desfazer, esp_juiz_encerrar.
   Tudo o que o juiz faz grava no banco e o site inteiro vê na hora (Realtime),
   com uma releitura a cada 20 s caso o Realtime não esteja ligado.
   ===================================================================== */
window.MONTAR = window.MONTAR || {};
(() => {
  const E = { tor: null, torneios: [], equipes: {}, jogos: [], eventos: [], cls: {}, aberto: null, sair: [] };
  const J = { codigo: '', nome: '', jogos: [], jogo: null, eventos: [], confirma: '', lock: null };

  /* ---------- vocabulário de cada esporte ---------- */
  const voc = esporte => {
    const s = String(esporte || '').toLowerCase();
    if (/v[oô]lei/.test(s)) return { ponto: 'Ponto', per: 'set', valores: [1] };
    if (/basquete|basket/.test(s)) return { ponto: 'Cesta', per: 'quarto', valores: [1, 2, 3] };
    if (/fut|handebol|hand/.test(s)) return { ponto: 'Gol', per: 'tempo', valores: [1] };
    return { ponto: 'Ponto', per: 'período', valores: [1] };
  };
  const torDe = j => E.torneios.find(t => t.id === j.torneio_id) || {};
  const nomeEq = id => (E.equipes[id] && E.equipes[id].nome) || 'A definir';
  const min = j => (j.periodo_inicio ? Math.max(0, Math.floor((Date.now() - new Date(j.periodo_inicio)) / 60000)) : null);
  const relogio = j => { if (!j.periodo_inicio) return '00:00'; const s = Math.max(0, Math.floor((Date.now() - new Date(j.periodo_inicio)) / 1000)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
  /* em que momento o jogo está, em palavras */
  function momento(j, esporte) {
    const v = voc(esporte), p = j.periodo || 0;
    if (j.status === 'encerrado') return 'Encerrado';
    if (j.status !== 'andamento' && !p) return j.data ? `${dm(j.data)}${j.hora ? ' às ' + hm(j.hora) : ''}` : 'Data a definir';
    if (!p) return 'Vai começar';
    if (j.periodo_inicio) return `${p}º ${v.per} · <span data-min="${esc(j.periodo_inicio)}">${min(j)}'</span>`;
    return `Fim do ${p}º ${v.per}`;
  }
  const RODADA = (r, total) => (r === total ? 'Final' : r === total - 1 ? 'Semifinal' : r === total - 2 ? 'Quartas de final' : r === total - 3 ? 'Oitavas de final' : `${r}ª rodada`);
  const LANCE = { gol: 'Gol', ponto: 'Ponto', amarelo: 'Cartão amarelo', vermelho: 'Cartão vermelho', suspensao: 'Suspensão', inicio_periodo: 'Começou', fim_periodo: 'Terminou' };
  function lanceTxt(ev, esporte) {
    const v = voc(esporte), quem = ev.jogador ? ` · ${esc(ev.jogador)}` : '', eq = ev.equipe_id ? `<small>${esc(nomeEq(ev.equipe_id))}</small>` : '';
    const quando = ev.minuto != null && !/periodo/.test(ev.tipo) ? `${ev.minuto}'` : '';
    let o;
    if (ev.tipo === 'gol' || ev.tipo === 'ponto') o = `${(ev.valor || 1) > 1 ? `+${ev.valor} ` : ''}${v.ponto}${quem}`;
    else if (/periodo/.test(ev.tipo)) o = `${LANCE[ev.tipo]} o ${ev.periodo || ''}º ${v.per}`;
    else o = `${LANCE[ev.tipo] || ev.tipo}${quem}`;
    return `<li class="ln ln-${esc(ev.tipo)}"><span class="ln-t">${quando}</span><span class="ln-i" aria-hidden="true"></span><span>${o}${eq}</span></li>`;
  }

  /* ---------- carregar dados públicos ---------- */
  async function carregar() {
    const [ts, eqs, js] = (await Promise.all([
      db.from('esp_torneios').select('id,nome,esporte,formato,num_grupos,classificam,status,campeao,criado_em').order('criado_em', { ascending: false }),
      db.from('esp_equipes').select('id,torneio_id,nome,grupo'),
      db.from('esp_jogos').select('*').order('rodada').order('ordem'),
    ])).map(ok);
    E.torneios = ts; E.equipes = Object.fromEntries(eqs.map(x => [x.id, x])); E.jogos = js;
    const ids = js.filter(j => j.status === 'andamento' || j.torneio_id === E.tor || j.id === E.aberto).map(j => j.id);
    E.eventos = ids.length ? ok(await db.from('esp_eventos').select('*').in('jogo_id', ids).order('criado_em')) : [];
    const t = ts.find(x => x.id === E.tor);
    E.cls = {};
    if (t && t.formato === 'grupos') { try { E.cls[t.id] = ok(await db.rpc('esp_classificacao', { p_id: t.id })); } catch (_) { E.cls[t.id] = null; } }
  }

  /* ---------- placa de jogo ao vivo ---------- */
  function placa(j) {
    const t = torDe(j), evs = E.eventos.filter(e => e.jogo_id === j.id && !/periodo/.test(e.tipo)).slice(-4).reverse();
    return `<article class="placa" data-jogo="${esc(j.id)}">
      <div class="pl-top"><span class="ao-vivo"><span class="dot" aria-hidden="true"></span>Ao vivo</span><span>${esc(t.nome || '')}${t.esporte ? ' · ' + esc(t.esporte) : ''}</span></div>
      <button type="button" class="pl-times" data-abrir-jogo="${esc(j.id)}" aria-label="Ver lances de ${esc(nomeEq(j.equipe_a))} contra ${esc(nomeEq(j.equipe_b))}">
        <b class="pl-eq">${esc(nomeEq(j.equipe_a))}</b>
        <span class="pl-nums"><span class="pl-n" data-n="${j.placar_a ?? 0}">${j.placar_a ?? 0}</span><i>×</i><span class="pl-n" data-n="${j.placar_b ?? 0}">${j.placar_b ?? 0}</span></span>
        <b class="pl-eq pl-eqb">${esc(nomeEq(j.equipe_b))}</b>
      </button>
      <p class="pl-mom">${momento(j, t.esporte)}</p>
      ${evs.length ? `<ol class="lances curto">${evs.map(e => lanceTxt(e, t.esporte)).join('')}</ol>` : ''}
    </article>`;
  }

  /* ---------- classificação, chave e jogos do torneio escolhido ---------- */
  function tabela(t) {
    const rows = E.cls[t.id];
    if (rows === null) return '<p class="vz">A classificação não pôde ser carregada agora.</p>';
    if (!rows || !rows.length) return '';
    const gs = [...new Set(rows.map(r => r.grupo))].sort((a, b) => a - b);
    return `<div class="grupos">${gs.map(g => {
      const rs = rows.filter(r => r.grupo === g);
      return `<div class="grupo"><h3>Grupo ${String.fromCharCode(64 + (g || 1))}</h3>
        <table class="tab"><thead><tr><th scope="col"><span class="sr">Posição</span></th><th scope="col">Equipe</th><th scope="col" title="Pontos">P</th><th scope="col" title="Jogos">J</th><th scope="col" title="Vitórias">V</th><th scope="col" title="Empates">E</th><th scope="col" title="Derrotas">D</th><th scope="col" title="Saldo">SG</th></tr></thead>
        <tbody>${rs.map((r, i) => `<tr class="${i < (t.classificam || 2) ? 'passa' : ''}"><td>${i + 1}</td><th scope="row">${esc(r.nome)}</th><td><b>${r.pts}</b></td><td>${r.j}</td><td>${r.v}</td><td>${r.e}</td><td>${r.d}</td><td>${r.sg > 0 ? '+' : ''}${r.sg}</td></tr>`).join('')}</tbody></table></div>`;
    }).join('')}</div><p class="vz nota-tab">Em destaque, quem está se classificando para o mata-mata.</p>`;
  }
  /* ---------- árvore do mata-mata: dois lados que se encontram na final, no centro ---------- */
  const LETRA = g => String.fromCharCode(64 + (g || 1));
  /* antes do mata-mata existir, mostra as vagas como o banco vai montar (1º A × 2º B...) */
  function previa(t) {
    const G = t.num_grupos || 1, C = t.classificam || 2, ord = [];
    for (let g = 1; g <= G; g++) { ord.push(`1º ${LETRA(g)}`); if (C >= 2) ord.push(`2º ${LETRA((g % G) + 1)}`); }
    for (let p = 3; p <= C; p++) for (let g = 1; g <= G; g++) ord.push(`${p}º ${LETRA(g)}`);
    const n = ord.length; let s = 1; while (s < n) s *= 2;
    const byes = s - n, js = [];
    for (let i = 1; i <= s / 2; i++) {
      const k = i - byes;
      js.push(i <= byes ? { rodada: 1, ordem: i, rotA: ord[i - 1], bye: true } : { rodada: 1, ordem: i, rotA: ord[byes + 2 * k - 2], rotB: ord[byes + 2 * k - 1] });
    }
    for (let r = 2, q = s / 4; q >= 1; r++, q /= 2) for (let i = 1; i <= q; i++) js.push({ rodada: r, ordem: i });
    return js;
  }
  function caixa(j) {
    const bye = j.bye || (j.status === 'encerrado' && j.equipe_a && !j.equipe_b && j.fase === 'eliminatoria');
    const viu = j.status === 'encerrado' || j.status === 'andamento';
    const eq = (id, rot, n) => {
      const nome = id ? nomeEq(id) : rot || 'A definir';
      return `<span class="arv-eq${j.vencedor && j.vencedor === id ? ' ganhou' : ''}${!id ? ' vago' : ''}"><span>${esc(nome)}</span><b>${viu && !bye ? (n ?? 0) : ''}</b></span>`;
    };
    const dentro = eq(j.equipe_a, j.rotA, j.placar_a) + (bye ? '<span class="arv-eq vago"><span>passa direto</span><b></b></span>' : eq(j.equipe_b, j.rotB, j.placar_b));
    const cls = `arv-j${j.status === 'andamento' ? ' vivo' : ''}${bye ? ' bye' : ''}`;
    return j.id ? `<button type="button" class="${cls}" data-abrir-jogo="${esc(j.id)}" aria-label="${esc(nomeEq(j.equipe_a))} contra ${esc(j.equipe_b ? nomeEq(j.equipe_b) : 'a definir')}">${j.status === 'andamento' ? '<span class="arv-vivo"><span class="dot" aria-hidden="true"></span>ao vivo</span>' : ''}${dentro}</button>`
      : `<div class="${cls}">${dentro}</div>`;
  }
  const TACA = '<svg class="arv-taca" viewBox="0 0 64 72" aria-hidden="true"><path d="M18 6h28v16c0 10-6 18-14 18s-14-8-14-18zM18 11H8c0 9 4 15 11 16M46 11h10c0 9-4 15-11 16M32 40v12M22 64h20l-3-12H25z" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/><path d="M25 14c0 6 2 11 6 14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" opacity=".55"/></svg>';
  function arvore(t) {
    let js = E.jogos.filter(j => j.torneio_id === t.id && j.fase === 'eliminatoria'), ehPrevia = false;
    if (!js.length) { if (t.formato !== 'grupos') return ''; js = previa(t); ehPrevia = true; }
    const R = Math.max(...js.map(j => j.rodada)), da = r => js.filter(j => j.rodada === r).sort((a, b) => a.ordem - b.ordem);
    const fin = da(R)[0];
    const campeao = t.status === 'encerrado' && t.campeao ? `<p class="arv-campeao"><span>Campeão</span><b>${esc(nomeEq(t.campeao))}</b></p>` : '';
    const final = `<div class="arv-corpo arv-fim">${TACA}${campeao}<div class="arv-slot">${caixa(fin)}</div></div>`;
    if (R === 1) return `<div class="arv-rola"><div class="arv" style="--cols:1"><h3>Final</h3>${final}</div></div>`;
    const col = (r, lado) => {
      const l = da(r), h = l.length / 2, part = lado === 'e' ? l.slice(0, h) : l.slice(h);
      return `<div class="arv-corpo arv-col ${lado} r${r}${part.length === 1 ? ' um' : ''}">${part.map(j => `<div class="arv-slot">${caixa(j)}</div>`).join('')}</div>`;
    };
    const rods = Array.from({ length: R - 1 }, (_, k) => k + 1);
    const cab = [...rods, R, ...rods.slice().reverse()].map(r => `<h3>${RODADA(r, R)}</h3>`).join('');
    return `${ehPrevia ? '<p class="vz arv-nota">Prévia: as vagas são preenchidas quando a fase de grupos terminar.</p>' : ''}
      <div class="arv-rola"><div class="arv${ehPrevia ? ' previa' : ''}" style="--cols:${2 * R - 1}">${cab}${rods.map(r => col(r, 'e')).join('')}${final}${rods.slice().reverse().map(r => col(r, 'd')).join('')}</div></div>
      <p class="vz arv-dica">Arraste para o lado para ver a árvore inteira.</p>`;
  }
  function listaJogos(t) {
    const js = E.jogos.filter(j => j.torneio_id === t.id && j.fase === 'grupos');
    if (!js.length) return '';
    const rods = [...new Set(js.map(j => j.rodada))].sort((a, b) => a - b);
    return rods.map(r => `<div class="rodada"><h3>${r}ª rodada</h3>${js.filter(j => j.rodada === r).map(j => {
      const vivo = j.status === 'andamento', fim = j.status === 'encerrado';
      return `<button type="button" class="jg${vivo ? ' vivo' : ''}" data-abrir-jogo="${esc(j.id)}">
        <span class="jg-q">${vivo ? '<span class="ao-vivo"><span class="dot" aria-hidden="true"></span>Ao vivo</span>' : fim ? 'Fim' : `${j.data ? dm(j.data) : 'A definir'}${j.hora ? ' ' + hm(j.hora) : ''}`}</span>
        <span class="jg-a">${esc(nomeEq(j.equipe_a))}</span><span class="jg-p">${vivo || fim ? `${j.placar_a ?? 0} × ${j.placar_b ?? 0}` : '×'}</span><span class="jg-b">${esc(nomeEq(j.equipe_b))}</span>
        <span class="jg-l">${esc(j.local || '')}</span></button>`;
    }).join('')}</div>`).join('');
  }
  function paginaTorneio(t) {
    const tab = t.formato === 'grupos' ? tabela(t) : '', arv = arvore(t), lj = listaJogos(t);
    const vivos = E.jogos.filter(j => j.torneio_id === t.id && j.status === 'andamento');
    return `${vivos.length ? `<section aria-labelledby="h-tv"><h2 id="h-tv">Rolando agora</h2><div class="placas">${vivos.map(placa).join('')}</div></section>` : ''}
      ${arv ? `<section class="e-arv" aria-labelledby="h-arv"><h2 id="h-arv">Árvore de jogos</h2>${arv}</section>` : ''}
      ${tab ? `<section aria-labelledby="h-cls"><h2 id="h-cls">Classificação</h2>${tab}</section>` : ''}
      ${lj ? `<section aria-labelledby="h-jg"><h2 id="h-jg">Jogos dos grupos</h2>${lj}</section>` : ''}
      ${!tab && !arv && !lj ? '<p class="vz">Os jogos deste torneio ainda não foram montados.</p>' : ''}`;
  }
  function itemTorneio(t) {
    const js = E.jogos.filter(j => j.torneio_id === t.id), n = Object.values(E.equipes).filter(q => q.torneio_id === t.id).length;
    const vivo = js.some(j => j.status === 'andamento');
    const prox = js.filter(j => j.status === 'agendado' && j.data && j.equipe_a && j.equipe_b).sort((a, b) => (a.data + (a.hora || '')).localeCompare(b.data + (b.hora || '')))[0];
    const linha = t.status === 'encerrado' && t.campeao ? `Campeão: <b>${esc(nomeEq(t.campeao))}</b>`
      : vivo ? '<span class="ao-vivo"><span class="dot" aria-hidden="true"></span>Tem jogo rolando agora</span>'
      : prox ? `Próximo jogo: ${dm(prox.data)}${prox.hora ? ' às ' + hm(prox.hora) : ''}, ${esc(nomeEq(prox.equipe_a))} × ${esc(nomeEq(prox.equipe_b))}` : 'Jogos ainda sem data';
    return `<article class="tor-item${vivo ? ' vivo' : ''}${t.status === 'encerrado' ? ' fim' : ''}">
      <p class="tor-esp">${esc(t.esporte || 'Esporte')} · ${t.formato === 'grupos' ? 'grupos e mata-mata' : 'mata-mata'} · ${n} ${n === 1 ? 'equipe' : 'equipes'}</p>
      <h3><a href="#/campeonatos/${encodeURIComponent(t.id)}">${esc(t.nome)}</a></h3>
      <p class="tor-st">${linha}</p>
      <span class="lk tor-ver" aria-hidden="true">Assistir</span>
    </article>`;
  }

  /* ---------- páginas públicas ---------- */
  function pintar() {
    const sinal = $('#eSinal'); if (sinal) sinal.textContent = 'Atualizado às ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    if ($('#eLista')) {
      const vivos = E.jogos.filter(j => j.status === 'andamento');
      $('#eVivo').innerHTML = vivos.length ? `<h2>Rolando agora</h2><div class="placas">${vivos.map(placa).join('')}</div>` : '';
      $('#eVivo').hidden = !vivos.length;
      const and = E.torneios.filter(t => t.status !== 'encerrado'), enc = E.torneios.filter(t => t.status === 'encerrado');
      $('#eLista').innerHTML = E.torneios.length
        ? `${and.length ? `<div class="tor-lista">${and.map(itemTorneio).join('')}</div>` : '<p class="vz">Nenhum campeonato rolando agora.</p>'}
           ${enc.length ? `<h3 class="tor-sub">Já encerrados</h3><div class="tor-lista">${enc.map(itemTorneio).join('')}</div>` : ''}`
        : '<div class="vazio"><h2>Nenhum campeonato ainda</h2><p class="vz">Quando a Diretoria de Esporte abrir um torneio, ele aparece aqui.</p></div>';
    }
    if ($('#eTor')) {
      const t = E.torneios.find(x => x.id === E.tor);
      if (!t) { $('#eTor').innerHTML = '<div class="vazio"><h2>Campeonato não encontrado</h2><p class="vz">Ele pode ter sido removido.</p><a class="btn" href="#/campeonatos">Ver todos os campeonatos</a></div>'; return; }
      $('#eTorNome').textContent = t.nome; document.title = t.nome + ' · Grêmio';
      $('#eTorLinha').textContent = `${t.esporte || 'Esporte'} · ${t.formato === 'grupos' ? 'fase de grupos e mata-mata' : 'mata-mata'} · ${t.status === 'encerrado' ? 'encerrado' : 'em andamento'}`;
      const rola = $('.arv-rola'), x = rola ? rola.scrollLeft : 0;   // não perde onde a pessoa arrastou
      $('#eTor').innerHTML = paginaTorneio(t);
      if ($('.arv-rola')) $('.arv-rola').scrollLeft = x;
    }
    if (E.aberto && $('#leitor').open) pintarJogo(E.aberto);
  }
  /* números do placar "batem" quando mudam */
  function marcarMudancas(antes) {
    document.querySelectorAll('.placa').forEach(p => {
      const a = antes[p.dataset.jogo]; if (!a) return;
      p.querySelectorAll('.pl-n').forEach((n, i) => { if (String(a[i]) !== n.dataset.n) n.classList.add('bate'); });
    });
  }
  async function atualizar() {
    const antes = Object.fromEntries([...document.querySelectorAll('.placa')].map(p => [p.dataset.jogo, [...p.querySelectorAll('.pl-n')].map(n => n.dataset.n)]));
    try { await carregar(); pintar(); marcarMudancas(antes); }
    catch (_) { const c = $('#eLista') || $('#eTor'); if (c && !E.torneios.length) c.innerHTML = '<p class="vz">Não foi possível carregar os campeonatos agora. Tente de novo em instantes.</p>'; }
  }
  let fila = null;
  const agendar = () => { clearTimeout(fila); fila = setTimeout(atualizar, 350); };

  function pintarJogo(id) {
    const j = E.jogos.find(x => x.id === id); if (!j) return;
    const t = torDe(j), evs = E.eventos.filter(e => e.jogo_id === id).slice().reverse();
    $('#leitor').innerHTML = `<div class="rd"><div class="rd-top"><span class="tag">${esc(t.nome || 'Jogo')}</span><button type="button" class="btn o" data-fechar>Fechar</button></div>
      <div class="pl-times grande"><b class="pl-eq">${esc(nomeEq(j.equipe_a))}</b><span class="pl-nums"><span class="pl-n">${j.placar_a ?? '–'}</span><i>×</i><span class="pl-n">${j.placar_b ?? '–'}</span></span><b class="pl-eq pl-eqb">${esc(nomeEq(j.equipe_b))}</b></div>
      <p class="pl-mom">${j.status === 'andamento' ? '<span class="ao-vivo"><span class="dot" aria-hidden="true"></span>Ao vivo</span> · ' : ''}${momento(j, t.esporte)}${j.local ? ' · ' + esc(j.local) : ''}</p>
      ${evs.length ? `<ol class="lances">${evs.map(e => lanceTxt(e, t.esporte)).join('')}</ol>` : `<p class="vz">${j.status === 'agendado' ? 'O jogo ainda não começou. Os lances aparecem aqui assim que o juiz marcar.' : 'Nenhum lance registrado neste jogo.'}</p>`}</div>`;
  }
  async function abrirJogo(id) {
    E.aberto = id;
    if (!E.eventos.some(e => e.jogo_id === id)) { try { E.eventos = E.eventos.concat(ok(await db.from('esp_eventos').select('*').eq('jogo_id', id).order('criado_em'))); } catch (_) {} }
    pintarJogo(id);
    const d = $('#leitor'); if (!d.open) d.showModal();
  }

  /* ---------- sugestão de esporte ---------- */
  const formSug = () => `<section class="sug" aria-labelledby="h-sug"><h2 id="h-sug">Sugira um campeonato</h2>
    <form id="eSug" class="form" novalidate>
      <p class="vz">Faltou algum esporte, horário ou regra? A Diretoria de Esporte lê tudo que chega aqui.</p>
      <label class="campo"><span>Sua ideia</span><textarea name="texto" rows="4" maxlength="500" required placeholder="Ex.: interclasse de vôlei misto no segundo semestre"></textarea></label>
      <label class="marca-c"><input type="checkbox" name="anonimo" checked> Enviar sem meu nome</label>
      <div class="ident" hidden><label class="campo"><span>Nome</span><input name="nome" maxlength="80" autocomplete="name"></label><label class="campo"><span>Turma</span><input name="turma" maxlength="40"></label></div>
      <button class="btn" type="submit">Enviar sugestão</button>
    </form></section>`;
  async function enviarSug(f) {
    const texto = f.texto.value.trim(), anon = f.anonimo.checked;
    if (texto.length < 3) { toast('Escreva a sua ideia antes de enviar.'); f.texto.focus(); return; }
    const b = f.querySelector('button[type=submit]'); b.disabled = true;
    try {
      ok(await db.from('esp_sugestoes').insert({ texto, anonimo: anon, autor_nome: anon ? null : f.nome.value.trim() || null, autor_turma: anon ? null : f.turma.value.trim() || null, status: 'pendente' }));
      f.reset(); f.querySelector('.ident').hidden = true; toast('Sugestão enviada. Obrigado!');
    } catch (_) { toast('Não deu para enviar agora. Tente de novo.'); }
    b.disabled = false;
  }

  /* ---------- Realtime: o banco avisa quando um placar ou lance muda ---------- */
  function ouvir(nome, aoMudar) {
    let canal = null;
    try {
      canal = db.channel(nome)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'esp_jogos' }, aoMudar)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'esp_eventos' }, aoMudar)
        .subscribe();
    } catch (_) {}
    const poll = setInterval(() => { if (document.visibilityState === 'visible') aoMudar(); }, 20000);
    const tic = setInterval(() => document.querySelectorAll('[data-min]').forEach(s => { s.textContent = Math.max(0, Math.floor((Date.now() - new Date(s.dataset.min)) / 60000)) + "'"; }), 15000);
    return () => { clearInterval(poll); clearInterval(tic); try { canal && db.removeChannel(canal); } catch (_) {} };
  }

  function ligar(feed) {
    const clique = e => { const a = e.target.closest('[data-abrir-jogo]'); if (a) abrirJogo(a.dataset.abrirJogo); };
    const muda = e => { if (e.target.name === 'anonimo') e.target.form.querySelector('.ident').hidden = e.target.checked; };
    const envia = e => { if (e.target.id === 'eSug') { e.preventDefault(); enviarSug(e.target); } };
    const fecha = () => { E.aberto = null; };
    feed.addEventListener('click', clique); feed.addEventListener('change', muda); feed.addEventListener('submit', envia);
    $('#leitor').addEventListener('close', fecha); $('#leitor').addEventListener('click', clique);
    atualizar();
    const parar = ouvir('placar-publico', agendar);
    return () => { parar(); feed.removeEventListener('click', clique); feed.removeEventListener('change', muda); feed.removeEventListener('submit', envia); $('#leitor').removeEventListener('close', fecha); $('#leitor').removeEventListener('click', clique); if ($('#leitor').open) $('#leitor').close(); };
  }
  function lista(feed) {
    E.tor = null;
    feed.innerHTML = `<header class="mast e-mast"><h1>Campeonatos</h1><p class="e-sinal"><span class="dot" aria-hidden="true"></span><span id="eSinal">Carregando…</span></p></header>
      <section class="e-vivo" id="eVivo" hidden></section>
      <section aria-labelledby="h-tors"><h2 id="h-tors">Assista a um campeonato</h2><div id="eLista"><p class="vz">Carregando…</p></div></section>
      <section class="e-juiz-cta" aria-labelledby="h-jz"><div><p class="e-chapeu">Para quem vai apitar</p><h2 id="h-jz">Seja um juiz</h2>
        <p>Recebeu um código da Diretoria de Esporte? Entre com ele para escolher o jogo e marcar o tempo, os pontos e as punições. Tudo aparece aqui na hora.</p></div>
        <a class="btn" href="#/campeonatos/juiz">Entrar como juiz</a></section>
      ${formSug()}`;
    return ligar(feed);
  }
  function torneio(feed, id) {
    E.tor = id;
    feed.innerHTML = `<header class="mast e-mast e-mast-tor"><div><a class="lk e-volta" href="#/campeonatos">Todos os campeonatos</a><h1 id="eTorNome">Campeonato</h1><p class="tor-linha" id="eTorLinha"></p></div>
        <p class="e-sinal"><span class="dot" aria-hidden="true"></span><span id="eSinal">Carregando…</span></p></header>
      <div id="eTor"><p class="vz" style="margin-top:32px">Carregando…</p></div>`;
    return ligar(feed);
  }

  /* =====================================================================
     ÁREA DO JUIZ
     ===================================================================== */
  const guardado = () => { try { return sessionStorage.getItem('juiz') || ''; } catch (_) { return ''; } };
  const guardar = c => { try { c ? sessionStorage.setItem('juiz', c) : sessionStorage.removeItem('juiz'); } catch (_) {} };
  const faltaBanco = err => /Could not find the function|PGRST202|schema cache/i.test(String(err && err.message || err));
  async function rpc(nome, args) {
    const r = await db.rpc(nome, args);
    if (r.error) throw new Error(faltaBanco(r.error) ? 'FALTA_BANCO' : (r.error.message || 'Erro'));
    if (r.data && r.data.erro) throw new Error(r.data.erro);   // código errado volta como resposta, não como erro
    return r.data;
  }
  const msgErro = e => (e.message === 'FALTA_BANCO' ? 'A área do juiz ainda está sendo ligada ao sistema do grêmio. Volte em breve.'
    : /fetch|network/i.test(e.message) ? 'Sem conexão. Confira a internet e tente de novo.'
    : /violates|permission denied|row-level|constraint|invalid input|PGRST/i.test(e.message) ? 'Não deu certo. Tente de novo.' : e.message);

  function telaCodigo(box, erro, valor) {
    box.innerHTML = `<div class="jz-entrar">
      <p class="e-chapeu">Área do juiz</p>
      <h2>Digite seu código</h2>
      <p class="vz">São 6 letras e números que a Diretoria de Esporte gerou para você. Ele vale só para você: não passe para ninguém.</p>
      <form id="jzForm" class="jz-cod-form" novalidate autocomplete="off">
        <label class="sr" for="jzCod">Código do juiz</label>
        <input id="jzCod" class="jz-cod" inputmode="text" autocapitalize="characters" spellcheck="false" maxlength="6" placeholder="ABC234" aria-describedby="jzErro" value="${esc(valor || '')}">
        <button class="btn" type="submit">Entrar</button>
      </form>
      <p class="jz-erro" id="jzErro" role="alert">${erro ? esc(erro) : ''}</p>
    </div>`;
    const i = $('#jzCod'); i.focus();
    i.addEventListener('input', () => { i.value = i.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); });
  }
  async function entrar(box, codigo) {
    try {
      const r = await rpc('esp_juiz_entrar', { p_codigo: codigo });
      J.codigo = codigo; J.nome = r.nome || 'Juiz'; J.jogos = r.jogos || []; guardar(codigo);
      if (J.jogo && J.jogos.some(j => j.id === J.jogo)) return abrirConsole(box, J.jogo);
      telaJogos(box);
    } catch (e) { guardar(''); telaCodigo(box, msgErro(e), codigo); }
  }
  function telaJogos(box) {
    J.jogo = null;
    const js = J.jogos;
    box.innerHTML = `<div class="jz-topo"><p>Olá, <b>${esc(J.nome)}</b>. Escolha o jogo que você vai apitar.</p><button type="button" class="lk" data-jz="sair">Sair</button></div>
      ${js.length ? `<div class="jz-jogos">${js.map(j => `<article class="jz-jogo${j.status === 'andamento' ? ' vivo' : ''}">
        <p class="jz-tor">${esc(j.torneio || '')}${j.esporte ? ' · ' + esc(j.esporte) : ''}</p>
        <h3>${esc(j.equipe_a_nome || 'A definir')} <i>×</i> ${esc(j.equipe_b_nome || 'A definir')}</h3>
        <p class="jz-quando">${j.status === 'andamento' ? '<span class="ao-vivo"><span class="dot" aria-hidden="true"></span>Em andamento</span>' : `${j.data ? dm(j.data) : 'Sem data'}${j.hora ? ' às ' + hm(j.hora) : ''}`}${j.local ? ' · ' + esc(j.local) : ''}</p>
        ${j.juiz_nome && !j.meu ? `<p class="vz">Já está com ${esc(j.juiz_nome)}.</p>` : `<button type="button" class="btn" data-jz="apitar" data-id="${esc(j.id)}">${j.meu ? 'Continuar apitando' : 'Apitar este jogo'}</button>`}
      </article>`).join('')}</div>` : '<div class="vazio"><h2>Nenhum jogo para apitar agora</h2><p class="vz">Quando a Diretoria de Esporte marcar um jogo com as duas equipes definidas, ele aparece aqui.</p></div>'}
      <button type="button" class="lk" data-jz="recarregar">Atualizar a lista</button>`;
  }
  async function lerJogo() {
    const [g] = ok(await db.from('esp_jogos').select('*').eq('id', J.jogo));
    if (!g) throw new Error('Este jogo não existe mais.');
    const ids = [g.equipe_a, g.equipe_b].filter(Boolean);
    const [eqs, evs, [t]] = await Promise.all([
      db.from('esp_equipes').select('id,nome').in('id', ids).then(ok),
      db.from('esp_eventos').select('*').eq('jogo_id', J.jogo).order('criado_em').then(ok),
      db.from('esp_torneios').select('id,nome,esporte').eq('id', g.torneio_id).then(ok),
    ]);
    eqs.forEach(x => { E.equipes[x.id] = Object.assign(E.equipes[x.id] || {}, x); });
    if (t && !E.torneios.some(x => x.id === t.id)) E.torneios.push(t);
    J.g = g; J.t = t || {}; J.eventos = evs;
  }
  async function abrirConsole(box, id) {
    J.jogo = id;
    try { await rpc('esp_juiz_assumir', { p_codigo: J.codigo, p_jogo: id }); await lerJogo(); }
    catch (e) { toast(msgErro(e)); J.jogo = null; return telaJogos(box); }
    try { J.lock = await navigator.wakeLock?.request('screen'); } catch (_) {}   // tela não apaga no meio do jogo
    pintarConsole(box);
  }
  function lado(g, eq, v, k) {
    const nm = esc(nomeEq(eq));
    return `<div class="jz-lado" data-eq="${esc(eq)}">
      <h3>${nm}</h3>
      <label class="campo"><span>Jogador</span><input data-jogador="${k}" maxlength="40" placeholder="Nome ou número" autocomplete="off"></label>
      <div class="jz-pts">${v.valores.map(n => `<button type="button" class="jz-b pts" data-jz="lance" data-tipo="${v.ponto === 'Gol' ? 'gol' : 'ponto'}" data-valor="${n}" data-k="${k}">+${n}<small>${n > 1 ? 'pontos' : v.ponto.toLowerCase()}</small></button>`).join('')}</div>
      <div class="jz-pun">
        <button type="button" class="jz-b am" data-jz="lance" data-tipo="amarelo" data-k="${k}"><span class="cartao" aria-hidden="true"></span>Amarelo</button>
        <button type="button" class="jz-b vm" data-jz="lance" data-tipo="vermelho" data-k="${k}"><span class="cartao" aria-hidden="true"></span>Vermelho</button>
        <button type="button" class="jz-b su" data-jz="lance" data-tipo="suspensao" data-k="${k}"><span class="cartao" aria-hidden="true"></span>Suspensão</button>
      </div>
    </div>`;
  }
  function pintarConsole(box) {
    const g = J.g, v = voc(J.t.esporte), p = g.periodo || 0, rodando = !!g.periodo_inicio, fim = g.status === 'encerrado';
    const jog = [...box.querySelectorAll('[data-jogador]')].map(i => i.value);  // não perde o que já foi digitado
    const empateMM = g.fase === 'eliminatoria' && (g.placar_a ?? 0) === (g.placar_b ?? 0);
    box.innerHTML = `<div class="jz-topo"><p>${esc(J.t.nome || '')}${J.t.esporte ? ' · ' + esc(J.t.esporte) : ''}</p><button type="button" class="lk" data-jz="trocar">Trocar de jogo</button></div>
      <div class="jz-placar${rodando ? ' rodando' : ''}">
        <b class="pl-eq">${esc(nomeEq(g.equipe_a))}</b>
        <span class="pl-nums"><span class="pl-n">${g.placar_a ?? 0}</span><i>×</i><span class="pl-n">${g.placar_b ?? 0}</span></span>
        <b class="pl-eq pl-eqb">${esc(nomeEq(g.equipe_b))}</b>
        <p class="jz-mom">${fim ? 'Jogo encerrado' : !p ? 'Ainda não começou' : `${p}º ${v.per}${rodando ? '' : ' · parado'}`}<span class="jz-rel" id="jzRel">${rodando ? relogio(g) : ''}</span></p>
      </div>
      ${fim ? `<div class="vazio"><h2>Jogo encerrado</h2><p class="vz">O resultado já está no site. Obrigado por apitar!</p><button type="button" class="btn" data-jz="trocar">Escolher outro jogo</button></div>` : `
      <div class="jz-tempo">
        ${rodando ? `<button type="button" class="jz-b grande pausa" data-jz="periodo" data-acao="fim">Encerrar o ${p}º ${v.per}</button>`
          : `<button type="button" class="jz-b grande vai" data-jz="periodo" data-acao="comecar">Começar o ${p + 1}º ${v.per}</button>`}
        ${p ? `<button type="button" class="jz-b fim${J.confirma === 'fim' ? ' certeza' : ''}" data-jz="encerrar">${J.confirma === 'fim' ? 'Toque de novo para encerrar' : 'Encerrar o jogo'}</button>` : ''}
      </div>
      ${J.confirma === 'fim' && empateMM ? `<div class="jz-desempate"><p>Empate no mata-mata. Quem venceu nos pênaltis?</p>
        <label class="marca-c"><input type="radio" name="jzVenc" value="${esc(g.equipe_a)}"> ${esc(nomeEq(g.equipe_a))}</label>
        <label class="marca-c"><input type="radio" name="jzVenc" value="${esc(g.equipe_b)}"> ${esc(nomeEq(g.equipe_b))}</label></div>` : ''}
      <div class="jz-lados${p ? '' : ' travado'}">${lado(g, g.equipe_a, v, 'a')}${lado(g, g.equipe_b, v, 'b')}
        ${p ? '' : `<p class="jz-trava">Comece o 1º ${v.per} para marcar lances.</p>`}</div>`}
      <section class="jz-hist" aria-labelledby="h-jzh"><div class="jz-hist-cab"><h2 id="h-jzh">Lances</h2>${!fim && J.eventos.length ? '<button type="button" class="lk" data-jz="desfazer">Desfazer o último</button>' : ''}</div>
        ${J.eventos.length ? `<ol class="lances">${J.eventos.slice().reverse().map(e => lanceTxt(e, J.t.esporte)).join('')}</ol>` : '<p class="vz">Nenhum lance ainda.</p>'}</section>`;
    box.querySelectorAll('[data-jogador]').forEach((i, n) => { i.value = jog[n] || ''; });
  }
  async function acao(box, b) {
    const a = b.dataset.jz;
    if (a === 'sair') { guardar(''); J.codigo = ''; J.jogo = null; try { J.lock?.release(); } catch (_) {} return telaCodigo(box); }
    if (a === 'recarregar') return entrar(box, J.codigo);
    if (a === 'trocar') { J.confirma = ''; try { J.lock?.release(); } catch (_) {} return entrar(box, J.codigo).then(() => telaJogos(box)); }
    if (a === 'apitar') return abrirConsole(box, b.dataset.id);
    if (a === 'encerrar' && J.confirma !== 'fim') { J.confirma = 'fim'; pintarConsole(box); clearTimeout(acao.t); acao.t = setTimeout(() => { if (J.confirma === 'fim') { J.confirma = ''; if (J.g) pintarConsole(box); } }, 8000); return; }
    const todos = [...box.querySelectorAll('button')]; todos.forEach(x => (x.disabled = true));
    try {
      if (a === 'periodo') await rpc('esp_juiz_periodo', { p_codigo: J.codigo, p_jogo: J.jogo, p_acao: b.dataset.acao });
      else if (a === 'lance') {
        const k = b.dataset.k, eq = k === 'a' ? J.g.equipe_a : J.g.equipe_b, inp = box.querySelector(`[data-jogador="${k}"]`), jogador = inp.value.trim();
        if (b.dataset.tipo !== 'gol' && b.dataset.tipo !== 'ponto' && !jogador) { toast('Escreva o nome ou número de quem levou a punição.'); inp.focus(); todos.forEach(x => (x.disabled = false)); return; }
        await rpc('esp_juiz_lance', { p_codigo: J.codigo, p_jogo: J.jogo, p_tipo: b.dataset.tipo, p_equipe: eq, p_jogador: jogador || null, p_valor: Number(b.dataset.valor || 1) });
        inp.value = '';
        b.classList.add('foi'); navigator.vibrate?.(30);
      } else if (a === 'desfazer') await rpc('esp_juiz_desfazer', { p_codigo: J.codigo, p_jogo: J.jogo });
      else if (a === 'encerrar') {
        const venc = box.querySelector('input[name=jzVenc]:checked');
        const emp = J.g.fase === 'eliminatoria' && (J.g.placar_a ?? 0) === (J.g.placar_b ?? 0);
        if (emp && !venc) { toast('Escolha quem venceu nos pênaltis.'); todos.forEach(x => (x.disabled = false)); return; }
        await rpc('esp_juiz_encerrar', { p_codigo: J.codigo, p_jogo: J.jogo, p_vencedor: venc ? venc.value : null });
        J.confirma = ''; toast('Jogo encerrado. O resultado já está no site.');
      }
      await lerJogo();
    } catch (e) { toast(msgErro(e)); }
    pintarConsole(box);
  }

  function juiz(feed) {
    feed.innerHTML = `<header class="mast e-mast"><h1>Seja um juiz</h1><a class="lk" href="#/campeonatos">Voltar aos campeonatos</a></header><div class="jz" id="jz"></div>`;
    const box = $('#jz');
    const clique = e => { const b = e.target.closest('[data-jz]'); if (b && !b.disabled) acao(box, b); };
    const envia = e => { if (e.target.id === 'jzForm') { e.preventDefault(); const c = $('#jzCod').value.trim().toUpperCase(); if (c.length !== 6) { $('#jzErro').textContent = 'O código tem 6 letras e números.'; return; } $('#jzErro').textContent = 'Conferindo…'; entrar(box, c); } };
    box.addEventListener('click', clique); box.addEventListener('submit', envia);
    /* se outro aparelho (ou a diretoria) mexer no mesmo jogo, a tela acompanha */
    const parar = ouvir('placar-juiz', async () => { if (!J.jogo || !$('#jz') || box.querySelector('input:focus')) return; try { await lerJogo(); pintarConsole(box); } catch (_) {} });
    const rel = setInterval(() => { const r = $('#jzRel'); if (r && J.g && J.g.periodo_inicio) r.textContent = relogio(J.g); }, 1000);
    const c = guardado();
    if (c) { box.innerHTML = '<p class="vz">Conferindo seu código…</p>'; J.codigo = c; entrar(box, c); } else telaCodigo(box);
    return () => { parar(); clearInterval(rel); box.removeEventListener('click', clique); box.removeEventListener('submit', envia); try { J.lock?.release(); } catch (_) {} };
  }

  MONTAR.campeonatos = (feed, sub) => (sub === 'juiz' ? juiz(feed) : sub ? torneio(feed, decodeURIComponent(sub)) : lista(feed));
})();
