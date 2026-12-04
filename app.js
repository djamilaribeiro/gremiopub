'use strict';
/* =====================================================================
   Grêmio · site público (leitura). Lê do Supabase só o que as regras do banco liberam.
   Posts: tabela `posts` (09_posts.sql, próxima etapa). Jogos, eventos, monitorias e achados
   já existem. Estudantes só leem; ninguém aqui grava nada.
   ===================================================================== */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ok = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const db = (typeof GREMIO !== 'undefined' && !GREMIO.url.includes('SEU-PROJETO')) ? supabase.createClient(GREMIO.url, GREMIO.anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }) : null;   // sempre como visitante: ignora o login do painel

const CATS = { social: 'Social', infra: 'Infraestrutura', tesouraria: 'Tesouraria', esporte: 'Esporte', mulher: 'Da Mulher', monitoria: 'Monitoria', geral: 'Geral' };
const SECOES = { campeonatos: 'Campeonatos', ifdelas: 'IF Delas', relato: 'Fazer um relato', agenda: 'Agenda de eventos', monitorias: 'Monitorias', achados: 'Achados e perdidos', infra: 'Infraestrutura', sobre: 'Sobre a chapa' };
const S = { posts: [], cat: '', erro: false, sair: null };

const p2 = n => String(n).padStart(2, '0');
const hoje = () => { const h = new Date(); return `${h.getFullYear()}-${p2(h.getMonth() + 1)}-${p2(h.getDate())}`; };
const dm = d => d.split('-').reverse().slice(0, 2).join('/');
const hm = t => (t ? t.slice(0, 5) : '');
const https = u => /^https:\/\//.test(u || '');
const capa = p => (https(p.capa_url) ? `<img src="${esc(p.capa_url)}" alt="" loading="lazy">` : '');
const rel = d => {
  const s = (new Date(d) - Date.now()) / 1000, a = Math.abs(s), f = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' });
  if (a < 3600) return f.format(Math.round(s / 60), 'minute');
  if (a < 86400) return f.format(Math.round(s / 3600), 'hour');
  if (a < 604800) return f.format(Math.round(s / 86400), 'day');
  return new Date(d).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' });
};
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 2600); }

/* ---------- aviso da presidência ---------- */
async function aviso() {
  const r = ok(await db.from('posts').select('id,titulo,corpo').eq('aviso', true).eq('publicado', true).order('criado_em', { ascending: false }).limit(1));
  const a = r[0]; if (!a) return;
  try { if (sessionStorage.getItem('aviso') === String(a.id)) return; } catch (_) {}
  $('#avisoTit').textContent = a.titulo; $('#avisoTxt').textContent = (a.corpo || '').split('\n')[0].slice(0, 160);
  $('#aviso').hidden = false;
  $('#avisoX').onclick = () => { $('#aviso').hidden = true; try { sessionStorage.setItem('aviso', String(a.id)); } catch (_) {} };
}

/* ---------- posts ---------- */
const meta = p => `<div class="meta"><span>${esc(p.autor_nome || 'Grêmio')}</span><span>${rel(p.criado_em)}</span></div>`;
const tag = p => `<span class="tag">${esc(CATS[p.categoria] || 'Geral')}</span>`;
const abre = p => `<h3><button type="button" class="abre" data-post="${esc(p.id)}">${esc(p.titulo)}</button></h3>`;
const fixo = p => `<article class="fixo pn cut"><div class="capa">${capa(p)}</div><div class="cx">${tag(p)}${abre(p)}${meta(p)}</div></article>`;
const linha = p => `<article class="linha"><div class="mini cut">${capa(p)}</div><div>${tag(p)}${abre(p)}${meta(p)}</div></article>`;

function home() {
  $('#feed').innerHTML = `<header class="mast"><h1>Grêmio</h1><p class="sinal"><span class="dot" aria-hidden="true"></span><span id="atual">Carregando…</span></p></header>
    <div class="chips" role="group" aria-label="Filtrar por diretoria">${[['', 'Todos'], ...Object.entries(CATS)].map(([k, v]) => `<button type="button" class="chip" data-cat="${k}" aria-pressed="${k === S.cat}">${v}</button>`).join('')}</div>
    <section aria-labelledby="h-fix"><h2 id="h-fix">Fixados</h2><div class="fixos" id="fixos"></div></section>
    <section aria-labelledby="h-rec"><h2 id="h-rec">Mais recentes</h2><div id="recentes"></div></section>`;
  pintar(); carregarPosts(); atualizarLado();
}
function pintar() {
  if (!$('#fixos')) return;
  const ps = S.posts.filter(p => !S.cat || p.categoria === S.cat);
  const fx = ps.filter(p => p.fixado).slice(0, 3), rc = ps.filter(p => !fx.includes(p));
  $('#fixos').innerHTML = fx.length ? fx.map(fixo).join('') : '<p class="vz">Nenhum post fixado.</p>';
  $('#recentes').innerHTML = S.erro ? '<p class="vz">Os posts ainda não estão disponíveis. Volte em instantes.</p>'
    : rc.length ? rc.map(linha).join('') : `<p class="vz">${S.cat ? 'Nenhum post desta diretoria ainda.' : 'Ainda não há posts publicados.'}</p>`;
  document.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(c.dataset.cat === S.cat)));
}
async function carregarPosts() {
  try { S.posts = ok(await db.from('posts').select('id,titulo,corpo,categoria,capa_url,fixado,autor_nome,criado_em').eq('publicado', true).order('criado_em', { ascending: false }).limit(80)); S.erro = false; }
  catch (_) { S.posts = []; S.erro = true; }
  pintar();
  const m = location.hash.match(/^#\/post\/(.+)$/); if (m) abrirPost(decodeURIComponent(m[1]));
}
function abrirPost(id) {
  const p = S.posts.find(x => String(x.id) === String(id));
  if (!p) return toast('Este post não está mais disponível.');
  const d = $('#leitor');
  d.innerHTML = `<div class="rd"><div class="rd-top">${tag(p)}<button type="button" class="btn o" data-fechar>Fechar</button></div>
    ${https(p.capa_url) ? `<div class="capa">${capa(p)}</div>` : ''}<h2>${esc(p.titulo)}</h2>${meta(p)}
    <div class="txt">${String(p.corpo || '').split(/\n{2,}/).map(t => `<p>${esc(t)}</p>`).join('')}</div>
    <button type="button" class="btn" data-copiar="${esc(p.id)}">Copiar link do post</button></div>`;
  if (!d.open) d.showModal();
  history.replaceState(null, '', '#/post/' + encodeURIComponent(p.id));
}

/* ---------- painel lateral: dados reais ---------- */
const vz = t => `<p class="vz" style="padding:8px 0">${t}</p>`;
async function lJogos() {
  const js = ok(await db.from('esp_jogos').select('id,data,hora,status,placar_a,placar_b,equipe_a,equipe_b,esp_torneios(nome)')
    .or(`status.eq.andamento,and(status.eq.agendado,data.gte.${hoje()})`).order('data').order('hora').limit(6));
  const ids = [...new Set(js.flatMap(j => [j.equipe_a, j.equipe_b]).filter(Boolean))];
  const nome = ids.length ? Object.fromEntries(ok(await db.from('esp_equipes').select('id,nome').in('id', ids)).map(x => [x.id, x.nome])) : {};
  return js.length ? js.map(j => {
    const a = esc(nome[j.equipe_a] || 'A definir'), b = esc(nome[j.equipe_b] || 'A definir'), vivo = j.status === 'andamento';
    return `<div class="rw">${vivo ? '<span class="ao-vivo"><span class="dot" aria-hidden="true"></span>Ao vivo</span>' : `<span class="hora">${j.data ? dm(j.data) : ''}${j.hora ? ' ' + hm(j.hora) : ''}</span>`}
      <span>${a} ${vivo ? `<span class="placar">${j.placar_a ?? 0} × ${j.placar_b ?? 0}</span>` : '×'} ${b}<small>${esc(j.esp_torneios?.nome || '')}</small></span></div>`;
  }).join('') : vz('Nenhum jogo marcado.');
}
async function lEventos() {
  const r = ok(await db.from('eventos_datas').select('data,eventos(id,titulo)').gte('data', hoje()).order('data').limit(4));
  const l = r.filter(x => x.eventos);
  return l.length ? l.map(x => `<div class="rw"><span class="hora">${dm(x.data)}</span><span>${esc(x.eventos.titulo)}</span></div>`).join('') : vz('Nenhum evento marcado.');
}
async function lMon() {
  const r = ok(await db.from('mon_horarios').select('inicio,fim,mon_monitorias(disciplina,local_atend)').eq('dia_semana', new Date().getDay()).order('inicio'));
  const l = r.filter(x => x.mon_monitorias);
  return l.length ? l.map(x => `<div class="rw"><span class="hora">${hm(x.inicio)}</span><span>${esc(x.mon_monitorias.disciplina)}<small>${esc(x.mon_monitorias.local_atend || 'Local a definir')}</small></span></div>`).join('') : vz('Nenhuma monitoria hoje.');
}
async function lAchados() {
  const r = ok(await db.from('achados_perdidos').select('id,item_nome,local,tipo,foto_url').order('criado_em', { ascending: false }).limit(3));
  return r.length ? r.map(a => `<div class="rw"><div class="th cut">${capa({ capa_url: a.foto_url })}</div><span>${esc(a.item_nome)}<small>${a.tipo === 'perdido' ? 'Perdido' : 'Achado'}${a.local ? ' em ' + esc(a.local) : ''}</small></span></div>`).join('') : vz('Nenhum item publicado.');
}
const PAINEIS = [['jogos', 'Jogos', lJogos], ['eventos', 'Próximos eventos', lEventos], ['monitorias', 'Monitorias de hoje', lMon], ['achados', 'Achados recentes', lAchados]];
function montarLado() { $('#lado').innerHTML = PAINEIS.map(([id, t]) => `<section class="pn cut" id="p-${id}"><h2>${t}</h2><div class="corpo">${vz('Carregando…')}</div></section>`).join(''); }
async function atualizarLado() {
  await Promise.all(PAINEIS.map(async ([id, , fn]) => { const c = $(`#p-${id} .corpo`); try { c.innerHTML = await fn(); } catch (_) { c.innerHTML = vz('Não foi possível carregar agora.'); } }));
  const a = $('#atual'); if (a) a.textContent = 'Atualizado às ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

/* ---------- navegação ---------- */
function secao(id, sub) {
  if (window.MONTAR && MONTAR[id]) { S.sair = MONTAR[id]($('#feed'), sub) || null; return; }   // seções já montadas (esporte.js)
  $('#feed').innerHTML = `<header class="mast"><h1>${esc(SECOES[id])}</h1></header>
    <div class="vazio"><h2>Esta área está sendo montada</h2><p class="vz">Ela chega nas próximas etapas do site. Enquanto isso, o início já mostra os avisos, os jogos e as monitorias de hoje.</p><a class="btn" href="#/">Voltar ao início</a></div>`;
}
function menu(abrir) {
  const era = $('#menu').classList.contains('on');
  $('#menu').classList.toggle('on', abrir); $('#vel').classList.toggle('on', abrir); $('#menuBtn').setAttribute('aria-expanded', String(abrir));
  if (abrir) $('#menu a').focus(); else if (era) $('#menuBtn').focus();
}
function rota() {
  const [r0, sub] = location.hash.replace(/^#\/?/, '').split('/'), r = r0 || 'inicio', id = SECOES[r] ? r : 'inicio';
  if (S.sair) { try { S.sair(); } catch (_) {} S.sair = null; }   // a seção anterior desliga o que estava ouvindo
  document.querySelectorAll('[data-r]').forEach(a => (a.dataset.r === id ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  menu(false);
  document.title = (id === 'inicio' ? 'Início' : SECOES[id]) + ' · Grêmio';
  if (id !== 'inicio') { secao(id, sub); window.scrollTo(0, 0); return; }
  if (!$('#fixos')) home();
  else { const m = location.hash.match(/^#\/post\/(.+)$/); if (m) abrirPost(decodeURIComponent(m[1])); }
}

document.addEventListener('click', e => {
  const c = e.target.closest('[data-cat]'); if (c) { S.cat = c.dataset.cat; pintar(); return; }
  const p = e.target.closest('[data-post]'); if (p) { abrirPost(p.dataset.post); return; }
  if (e.target.closest('[data-fechar]')) { $('#leitor').close(); return; }
  const cp = e.target.closest('[data-copiar]');
  if (cp) { const url = location.origin + location.pathname + '#/post/' + encodeURIComponent(cp.dataset.copiar); (navigator.clipboard?.writeText(url) || Promise.reject()).then(() => toast('Link copiado.'), () => toast('Copie o endereço na barra do navegador.')); return; }
  if (e.target === $('#leitor')) $('#leitor').close();
});
$('#leitor').addEventListener('close', () => { if (location.hash.startsWith('#/post/')) history.replaceState(null, '', '#/'); });
$('#menuBtn').addEventListener('click', () => menu($('#menuBtn').getAttribute('aria-expanded') !== 'true'));
$('#vel').addEventListener('click', () => menu(false));
document.addEventListener('keydown', e => { if (e.key === 'Escape') menu(false); });
window.addEventListener('hashchange', rota);

if (!db) { $('#feed').innerHTML = '<div class="vazio"><h1>Falta configurar</h1><p class="vz">Preencha a URL e a chave do Supabase em interno/config.js.</p></div>'; }
else {
  montarLado(); rota(); aviso().catch(() => {});
  if (!$("#fixos")) atualizarLado();   // entrou direto numa seção: o "Agora no grêmio" carrega também
  setInterval(() => { if (document.visibilityState === 'visible') atualizarLado(); }, 45000);   // jogos e monitorias se atualizam sozinhos
}
