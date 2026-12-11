'use strict';
/* =====================================================================
   Grêmio · demais seções do site público.
   Carrega ANTES do app.js e usa, na hora da chamada: $, esc, ok, db, toast, dm, hm, hoje, https, rel.
   Cada seção se registra em MONTAR[id](feed, sub) e devolve uma função de "sair".

   O que cada uma lê ou envia (regras do banco: sql 02, 03, 05, 08 e 10):
     relato     → rpc enviar_relato, ler_conversa_aluno, mensagem_aluno (Diretoria da Mulher)
     agenda     → eventos + eventos_datas (publicados), esp_jogos marcados; envia sugestoes_eventos
     monitorias → mon_monitorias, mon_horarios, mon_equipe; rpc mon_enviar_duvida, mon_ler_conversa, mon_mensagem_aluno
     ifdelas    → ifdelas_itens (publicados)
     achados    → achados_perdidos (só os liberados); envia item + foto (bucket "fotos/achados")
     infra      → envia infra_relatos + foto (bucket "fotos/infra"); rpc infra_mural
     sobre      → texto fixo
   ===================================================================== */
window.MONTAR = window.MONTAR || {};
(() => {
  /* ---------- pedaços comuns ---------- */
  const mast = (titulo, chapeu, extra = '') => `<header class="mast s-mast"><div>${chapeu ? `<p class="s-chapeu">${chapeu}</p>` : ''}<h1>${titulo}</h1></div>${extra}</header>`;
  const p = t => String(t || '').split(/\n{2,}/).map(x => `<p>${esc(x).replace(/\n/g, '<br>')}</p>`).join('');
  const linkar = t => esc(t || '').replace(/https:\/\/[^\s<]+/g, u => `<a class="s-link" href="${u}" target="_blank" rel="noopener noreferrer">${u.replace(/^https:\/\/(www\.)?/, '').slice(0, 48)}${u.length > 56 ? '…' : ''}</a>`);
  const falta = e => /Could not find the function|PGRST202|schema cache|does not exist|PGRST205/i.test(String(e && e.message || e));
  const URGENCIA = `<aside class="s-urg" aria-label="Em caso de urgência"><p><b>Em perigo agora?</b> Ligue <a href="tel:190">190</a> (Polícia Militar).</p>
    <p>Violência contra a mulher: <a href="tel:180">180</a>, Central de Atendimento à Mulher, gratuito e 24 horas.</p>
    <p>Racismo, LGBTfobia e outras violações de direitos: <a href="tel:100">Disque 100</a>.</p></aside>`;
  const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const diaSem = d => DIAS[new Date(d + 'T12:00').getDay()];
  const isoMais = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  /* liga eventos num container e devolve a função que desliga */
  function ouvir(el, mapa) {
    const fs = Object.entries(mapa).map(([ev, fn]) => { const h = e => fn(e); el.addEventListener(ev, h); return [ev, h]; });
    return () => fs.forEach(([ev, h]) => el.removeEventListener(ev, h));
  }
  /* mostra/esconde os campos de identificação quando "sem meu nome" muda */
  const anonimoMuda = e => { if (e.target.name === 'anonimo') { const i = e.target.form.querySelector('.ident'); if (i) i.hidden = e.target.checked; } };
  const identificacao = (extra = '') => `<label class="marca-c"><input type="checkbox" name="anonimo" checked> Enviar sem meu nome</label>
    <div class="ident" hidden><label class="campo"><span>Nome</span><input name="nome" maxlength="80" autocomplete="name"></label><label class="campo"><span>Turma</span><input name="turma" maxlength="40"></label>${extra}</div>`;
  async function enviando(form, fn) {
    const b = form.querySelector('button[type=submit]'), t = b.textContent;
    b.disabled = true; b.textContent = 'Enviando…';
    try { await fn(); } catch (e) {
      const m = String(e && e.message || '');
      // mensagens técnicas do banco viram uma frase simples; as que o grêmio escreveu passam como estão
      toast(!m || /fetch|network/i.test(m) ? 'Não deu para enviar agora. Confira a internet e tente de novo.'
        : /violates|permission denied|row-level|constraint|null value|invalid input|JWT|PGRST/i.test(m) ? 'Não deu para enviar. Confira o que você escreveu e tente de novo.' : m);
    }
    b.disabled = false; b.textContent = t;
  }
  const contador = form => form.querySelectorAll('textarea[maxlength]').forEach(t => {
    const c = document.createElement('small'); c.className = 's-cont'; t.after(c);
    const at = () => { c.textContent = `${t.value.length} de ${t.maxLength}`; }; t.addEventListener('input', at); at();
  });

  /* ---------- foto: diminui no aparelho (fica leve no 4G) e sobe para o bucket "fotos" ---------- */
  async function reduzir(file) {
    if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) && !/\.(jpe?g|png|webp|heic)$/i.test(file.name)) throw new Error('Escolha uma foto (JPG, PNG ou WebP).');
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
      c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      const blob = await new Promise(r => c.toBlob(r, 'image/webp', 0.82)) || await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
      if (blob) return blob;
    } catch (_) {}
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Não deu para ler essa foto. Tente uma em JPG ou PNG.');
    return file;
  }
  async function subirFoto(file, pasta) {
    const blob = await reduzir(file);
    if (blob.size > 3 * 1024 * 1024) throw new Error('A foto ficou grande demais (máximo 3 MB).');
    const ext = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' }[blob.type] || 'jpg';
    const nome = `${pasta}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
    const r = await db.storage.from('fotos').upload(nome, blob, { contentType: blob.type || 'image/jpeg', upsert: false });
    if (r.error) throw new Error('A foto não subiu. Tente de novo ou envie sem foto.');
    return db.storage.from('fotos').getPublicUrl(nome).data.publicUrl;
  }
  const campoFoto = rot => `<div class="campo s-foto"><span>${rot}</span>
    <label class="s-foto-alvo"><input type="file" name="foto" accept="image/*" class="sr"><span class="s-foto-vazio"><b>Escolher foto</b> ou tirar agora</span><img alt="" hidden></label>
    <button type="button" class="lk s-foto-tira" hidden>Tirar a foto</button></div>`;
  function ligarFoto(form) {
    const inp = form.querySelector('input[name=foto]'); if (!inp) return;
    const img = form.querySelector('.s-foto-alvo img'), vz = form.querySelector('.s-foto-vazio'), tira = form.querySelector('.s-foto-tira');
    const limpa = () => { inp.value = ''; img.hidden = true; img.removeAttribute('src'); vz.hidden = false; tira.hidden = true; };
    inp.addEventListener('change', () => {
      const f = inp.files[0]; if (!f) return limpa();
      img.src = URL.createObjectURL(f); img.hidden = false; vz.hidden = true; tira.hidden = false;
    });
    tira.addEventListener('click', limpa);
    form.addEventListener('reset', () => setTimeout(limpa));
  }

  /* ---------- protocolo e chave: aparecem uma vez só ---------- */
  function cartaoProtocolo(r, ondeAcompanhar, titulo) {
    const txt = `Grêmio Djamila Ribeiro\n${titulo}\n\nProtocolo: ${r.protocolo}\nChave: ${r.chave}\n\nAcompanhe em: ${location.origin + location.pathname}${ondeAcompanhar}\nGuarde este papel. A chave não aparece de novo.`;
    const url = URL.createObjectURL(new Blob([txt], { type: 'text/plain;charset=utf-8' }));
    return `<div class="s-prot" role="status">
      <p class="s-chapeu">Enviado</p>
      <h2>Guarde estes dois códigos</h2>
      <p class="vz">Com eles você acompanha a resposta sem se identificar. <b>A chave só aparece agora</b>: se perder, não tem como recuperar.</p>
      <dl><div><dt>Protocolo</dt><dd>${esc(r.protocolo)}</dd></div><div><dt>Chave</dt><dd>${esc(r.chave)}</dd></div></dl>
      <div class="s-prot-acoes"><button type="button" class="btn" data-copiar-prot="${esc(r.protocolo)} ${esc(r.chave)}">Copiar os dois</button>
        <a class="lk" href="${url}" download="comprovante-${esc(r.protocolo)}.txt">Baixar comprovante</a>
        <a class="lk" href="${ondeAcompanhar}">Acompanhar agora</a></div>
    </div>`;
  }
  const copiarProt = e => {
    const b = e.target.closest('[data-copiar-prot]'); if (!b) return false;
    const [pr, ch] = b.dataset.copiarProt.split(' ');
    (navigator.clipboard?.writeText(`Protocolo: ${pr}\nChave: ${ch}`) || Promise.reject()).then(() => toast('Copiado. Guarde num lugar seguro.'), () => toast('Anote os dois códigos à mão.'));
    return true;
  };

  /* ---------- conversa (relato e dúvida): o estudante entra com protocolo e chave ---------- */
  function telaAcompanhar(box, cfg, erro, valores = {}) {
    box.innerHTML = `<form class="form s-acomp" novalidate autocomplete="off">
      <p class="vz">${cfg.explica}</p>
      <div class="s-acomp-campos"><label class="campo"><span>Protocolo</span><input name="prot" maxlength="12" placeholder="${cfg.exemplo}" value="${esc(valores.prot || '')}" autocapitalize="characters" spellcheck="false"></label>
        <label class="campo"><span>Chave</span><input name="chave" maxlength="32" placeholder="16 letras e números" value="${esc(valores.chave || '')}" spellcheck="false"></label></div>
      <button class="btn" type="submit">Abrir</button><p class="jz-erro" role="alert">${erro ? esc(erro) : ''}</p></form>`;
  }
  async function abrirConversa(box, cfg, prot, chave) {
    box.innerHTML = '<p class="vz">Abrindo…</p>';
    const r = await db.rpc(cfg.ler, { p_prot: prot, p_chave: chave });
    if (r.error) return telaAcompanhar(box, cfg, falta(r.error) ? 'Este acompanhamento ainda não está ligado ao sistema.' : r.error.message, { prot, chave });
    const d = r.data, m = d.mensagens || [], pode = cfg.podeResponder(d);
    box.innerHTML = `<div class="s-conv">
      <div class="s-conv-cab"><div><p class="s-chapeu">Protocolo ${esc(prot.toUpperCase())}</p><h2>${cfg.situacao(d)}</h2></div><button type="button" class="lk" data-conv="sair">Fechar</button></div>
      ${cfg.topo ? cfg.topo(d) : ''}
      ${m.length ? `<ol class="s-msgs">${m.map(x => `<li class="s-msg ${x.remetente === 'aluno' ? 'eu' : 'ela'}"><span class="s-msg-quem">${x.remetente === 'aluno' ? 'Você' : cfg.outro}</span>${p(x.texto)}<time>${new Date(x.criado_em).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</time></li>`).join('')}</ol>` : `<p class="vz s-conv-vazio">${cfg.semMsg(d)}</p>`}
      ${pode ? `<form class="form s-resp" novalidate><label class="campo"><span>Sua mensagem</span><textarea name="texto" rows="3" maxlength="2000" required></textarea></label><button class="btn" type="submit">Enviar</button></form>` : ''}
      <button type="button" class="lk" data-conv="atualizar">Ver se tem resposta nova</button></div>`;
    const f = box.querySelector('.s-resp');
    if (f) f.addEventListener('submit', e => {
      e.preventDefault(); const t = f.texto.value.trim(); if (!t) return;
      enviando(f, async () => { const x = await db.rpc(cfg.responder, { p_prot: prot, p_chave: chave, p_texto: t }); if (x.error) throw new Error(x.error.message); await abrirConversa(box, cfg, prot, chave); });
    });
  }
  function montarAcompanhar(box, cfg) {
    let cred = null;   // só na memória desta aba: nada fica salvo no aparelho
    telaAcompanhar(box, cfg);
    return ouvir(box, {
      submit: e => {
        if (!e.target.classList.contains('s-acomp')) return;
        e.preventDefault(); const f = e.target, prot = f.prot.value.trim().toUpperCase(), chave = f.chave.value.trim().toLowerCase();
        if (!prot || !chave) return telaAcompanhar(box, cfg, 'Preencha o protocolo e a chave.', { prot, chave });
        cred = [prot, chave]; abrirConversa(box, cfg, prot, chave);
      },
      click: e => {
        const b = e.target.closest('[data-conv]'); if (!b) return;
        if (b.dataset.conv === 'sair') { cred = null; telaAcompanhar(box, cfg); }
        else if (cred) abrirConversa(box, cfg, ...cred);
      },
    });
  }

  /* =====================================================================
     FAZER UM RELATO (Diretoria da Mulher) · #/relato e #/relato/acompanhar
     ===================================================================== */
  const CONV_RELATO = {
    ler: 'ler_conversa_aluno', responder: 'mensagem_aluno', outro: 'Diretoria da Mulher', exemplo: 'M26-00001',
    explica: 'Use o protocolo e a chave que apareceram quando você enviou o relato.',
    situacao: d => d.validacao === 'aguardando' ? 'Recebido. A diretoria está lendo.' : d.validacao === 'invalidado' ? 'Relato analisado e arquivado' : d.status === 'concluido' ? 'Caso concluído' : 'Conversa aberta com a diretoria',
    podeResponder: d => d.validacao === 'validado' && d.status === 'pendente',
    semMsg: d => d.validacao === 'aguardando' ? 'Quando a diretoria validar o relato, esta conversa abre aqui. Volte de vez em quando.' : d.validacao === 'invalidado' ? 'A diretoria analisou e não vai seguir com este relato por aqui. Se algo mudou, você pode enviar um novo relato.' : 'A diretoria ainda não escreveu. Você já pode mandar uma mensagem.',
  };
  function relato(feed, sub) {
    if (sub === 'acompanhar') {
      feed.innerHTML = `${mast('Acompanhar relato', 'Diretoria da Mulher', '<a class="lk" href="#/relato">Fazer um relato</a>')}<div class="s-sec s-estreita" id="sBox"></div>${URGENCIA}`;
      return montarAcompanhar($('#sBox'), CONV_RELATO);
    }
    feed.innerHTML = `${mast('Fazer um relato', 'Sem login, sem cadastro')}
      <section class="s-canais" aria-labelledby="h-can"><h2 id="h-can">Para onde vai o que você tem a dizer</h2>
        <ol class="s-canais-l">
          <li><a href="#rel-form"><b>Assédio, preconceito ou algo que te machucou</b><span>Diretoria da Mulher, com sigilo. O formulário está logo abaixo.</span></a></li>
          <li><a href="#/infra"><b>Algo quebrado ou faltando no campus</b><span>Diretoria de Infraestrutura</span></a></li>
          <li><a href="#/achados"><b>Achou ou perdeu alguma coisa</b><span>Achados e perdidos</span></a></li>
          <li><a href="#/agenda"><b>Ideia de evento</b><span>Diretoria Social, na Agenda</span></a></li>
          <li><a href="#/campeonatos"><b>Ideia de campeonato</b><span>Diretoria de Esporte</span></a></li>
          <li><a href="#/monitorias"><b>Dúvida de matéria</b><span>Monitorias</span></a></li>
        </ol></section>
      <section class="s-rel" id="rel-form" aria-labelledby="h-rel"><h2 id="h-rel">Relato para a Diretoria da Mulher</h2>
        <div class="s-rel-grade">
          <div id="sBox"><form class="form" id="relForm" novalidate>
            <fieldset class="s-opcoes"><legend>Sobre o que é</legend>
              <label><input type="radio" name="categoria" value="assedio" required><span>Assédio</span></label>
              <label><input type="radio" name="categoria" value="preconceito"><span>Preconceito</span></label>
              <label><input type="radio" name="categoria" value="outro"><span>Outro assunto</span></label></fieldset>
            <label class="campo"><span>O que aconteceu</span><textarea name="texto" rows="8" maxlength="4000" required placeholder="Conte do seu jeito. Se lembrar, diga onde e quando foi."></textarea></label>
            ${identificacao('<label class="campo s-larga"><span>Como a gente fala com você (opcional)</span><input name="contato" maxlength="120" placeholder="E-mail ou telefone"></label>')}
            <button class="btn" type="submit">Enviar relato</button>
          </form></div>
          <aside class="c-bilhete s-bilhete"><p><strong>Quem lê:</strong> só a Diretoria da Mulher. Nem a presidência do grêmio tem acesso aos relatos.</p>
            <p>Cada vez que alguém da diretoria abre o seu relato, fica registrado quem abriu e quando.</p>
            <p>Depois de enviar, você recebe um protocolo e uma chave para acompanhar e conversar com a diretoria, sem precisar se identificar.</p>
            <a class="lk" href="#/relato/acompanhar">Já enviei, quero acompanhar</a></aside>
        </div></section>
      ${URGENCIA}`;
    const f = $('#relForm'); contador(f);
    return ouvir(feed, {
      change: anonimoMuda,
      click: e => { copiarProt(e); const a = e.target.closest('a[href="#rel-form"]'); if (a) { e.preventDefault(); $('#rel-form').scrollIntoView({ behavior: 'smooth' }); } },
      submit: e => {
        if (e.target.id !== 'relForm') return; e.preventDefault();
        const cat = f.categoria.value, texto = f.texto.value.trim(), anon = f.anonimo.checked;
        if (!cat) return toast('Escolha sobre o que é o relato.');
        if (texto.length < 10) { toast('Escreva um pouco mais (pelo menos 10 letras).'); return f.texto.focus(); }
        enviando(f, async () => {
          const r = await db.rpc('enviar_relato', { p_categoria: cat, p_texto: texto, p_anonimo: anon, p_nome: anon ? null : f.nome.value.trim() || null, p_turma: anon ? null : f.turma.value.trim() || null, p_contato: anon ? null : f.contato.value.trim() || null });
          if (r.error) throw new Error(falta(r.error) ? 'O canal de relatos ainda está sendo ligado. Tente mais tarde.' : r.error.message);
          $('#sBox').innerHTML = cartaoProtocolo(r.data, '#/relato/acompanhar', 'Relato para a Diretoria da Mulher');
          $('#sBox').scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      },
    });
  }

  /* =====================================================================
     AGENDA · eventos publicados, jogos marcados e sugestão de evento
     ===================================================================== */
  function agenda(feed) {
    const st = { itens: [], filtro: '', passado: false };
    feed.innerHTML = `${mast('Agenda', 'O que vem por aí')}
      <div class="chips" role="group" aria-label="Filtrar a agenda">${[['', 'Tudo'], ['evento', 'Eventos'], ['jogo', 'Jogos']].map(([k, v]) => `<button type="button" class="chip" data-ag="${k}" aria-pressed="${!k}">${v}</button>`).join('')}</div>
      <div id="agLista" class="ag"><p class="vz">Carregando…</p></div>
      <button type="button" class="lk ag-passado" data-ag-passado>Ver o que já passou</button>
      <section class="sug" aria-labelledby="h-sev"><h2 id="h-sev">Sugira um evento</h2>
        <form class="form" id="sevForm" novalidate><p class="vz">Uma palestra, um Dia D, uma semana temática? A Diretoria Social lê tudo que chega aqui.</p>
          <label class="campo"><span>Sua ideia</span><textarea name="texto" rows="4" maxlength="500" required placeholder="Ex.: semana de conscientização sobre saúde mental"></textarea></label>
          ${identificacao()}<button class="btn" type="submit">Enviar sugestão</button></form></section>`;
    contador($('#sevForm'));
    async function carregar() {
      const de = st.passado ? isoMais(-60) : hoje(), ate = st.passado ? isoMais(-1) : isoMais(180);
      const [evs, jgs] = await Promise.all([
        db.from('eventos_datas').select('data,eventos(id,titulo,categoria,descricao,hora_inicio,hora_fim,local_evento)').gte('data', de).lte('data', ate).order('data').limit(300).then(ok),
        db.from('esp_jogos').select('id,data,hora,local,equipe_a,equipe_b,status,placar_a,placar_b,torneio_id,esp_torneios(nome)').gte('data', de).lte('data', ate).order('data').limit(200).then(ok).catch(() => []),
      ]);
      const ids = [...new Set(jgs.flatMap(j => [j.equipe_a, j.equipe_b]).filter(Boolean))];
      const nome = ids.length ? Object.fromEntries((await db.from('esp_equipes').select('id,nome').in('id', ids).then(ok).catch(() => [])).map(x => [x.id, x.nome])) : {};
      st.itens = [
        ...evs.filter(x => x.eventos).map(x => ({ tipo: 'evento', data: x.data, hora: x.eventos.hora_inicio, fim: x.eventos.hora_fim, titulo: x.eventos.titulo, cat: x.eventos.categoria, local: x.eventos.local_evento, desc: x.eventos.descricao, id: x.eventos.id })),
        ...jgs.filter(j => j.equipe_a && j.equipe_b).map(j => ({ tipo: 'jogo', data: j.data, hora: j.hora, titulo: `${nome[j.equipe_a] || 'A definir'} × ${nome[j.equipe_b] || 'A definir'}`, cat: j.esp_torneios?.nome || 'Jogo', local: j.local, tor: j.torneio_id, status: j.status, placar: j.status === 'encerrado' ? `${j.placar_a} × ${j.placar_b}` : '' })),
      ].sort((a, b) => (a.data + (a.hora || '99')).localeCompare(b.data + (b.hora || '99')) * (st.passado ? -1 : 1));
      pintar();
    }
    function pintar() {
      const l = st.itens.filter(x => !st.filtro || x.tipo === st.filtro), c = $('#agLista'); if (!c) return;
      if (!l.length) { c.innerHTML = `<div class="vazio"><h2>${st.passado ? 'Nada nos últimos dois meses' : 'Nada marcado por enquanto'}</h2><p class="vz">${st.passado ? '' : 'Quando a Diretoria Social ou a de Esporte marcar alguma coisa, aparece aqui.'}</p></div>`; return; }
      const porDia = {}; l.forEach(x => (porDia[x.data] = porDia[x.data] || []).push(x));
      let mesAtual = '', html = '';
      Object.keys(porDia).forEach(d => {
        const [y, m] = d.split("-"), mes = `${MESES[+m - 1]} de ${y}`, mesT = mes[0].toUpperCase() + mes.slice(1);
        if (mes !== mesAtual) { html += `<h2 class="ag-mes">${mesT}</h2>`; mesAtual = mes; }
        const ehHoje = d === hoje();
        html += `<div class="ag-dia${ehHoje ? ' hoje' : ''}"><div class="ag-data"><b>${+d.slice(8)}</b><span>${ehHoje ? 'Hoje' : diaSem(d)}</span></div><ul>${porDia[d].map(x => `<li class="ag-item ${x.tipo}">
          <p class="ag-meta"><span class="ag-hora">${x.hora ? hm(x.hora) + (x.fim ? '–' + hm(x.fim) : '') : 'Dia todo'}</span><span class="tag">${esc(x.cat || (x.tipo === 'jogo' ? 'Jogo' : 'Evento'))}</span></p>
          ${x.tipo === 'jogo' ? `<h3><a href="#/campeonatos/${encodeURIComponent(x.tor)}">${esc(x.titulo)}</a>${x.placar ? ` <span class="placar">${x.placar}</span>` : ''}</h3>` : `<h3>${esc(x.titulo)}</h3>`}
          ${x.local ? `<p class="ag-local">${esc(x.local)}</p>` : ''}
          ${x.desc ? `<details class="ag-desc"><summary>Saiba mais</summary>${p(x.desc)}</details>` : ''}</li>`).join('')}</ul></div>`;
      });
      c.innerHTML = html;
    }
    const recarregar = () => carregar().catch(() => { const c = $('#agLista'); if (c) c.innerHTML = '<p class="vz">Não foi possível carregar a agenda agora. Tente de novo em instantes.</p>'; });
    recarregar();
    const f = $('#sevForm');
    return ouvir(feed, {
      change: anonimoMuda,
      click: e => {
        const c = e.target.closest('[data-ag]'); if (c) { st.filtro = c.dataset.ag; feed.querySelectorAll('[data-ag]').forEach(x => x.setAttribute('aria-pressed', String(x === c))); return pintar(); }
        const pz = e.target.closest('[data-ag-passado]'); if (pz) { st.passado = !st.passado; pz.textContent = st.passado ? 'Ver o que vem por aí' : 'Ver o que já passou'; $('#agLista').innerHTML = '<p class="vz">Carregando…</p>'; recarregar(); }
      },
      submit: e => {
        if (e.target.id !== 'sevForm') return; e.preventDefault();
        const texto = f.texto.value.trim(), anon = f.anonimo.checked;
        if (texto.length < 3) { toast('Escreva a sua ideia antes de enviar.'); return f.texto.focus(); }
        enviando(f, async () => {
          ok(await db.from('sugestoes_eventos').insert({ texto, anonimo: anon, autor_nome: anon ? null : f.nome.value.trim() || null, autor_turma: anon ? null : f.turma.value.trim() || null, status: 'pendente' }));
          f.reset(); f.querySelector('.ident').hidden = true; toast('Sugestão enviada. Obrigado!');
        });
      },
    });
  }

  /* =====================================================================
     MONITORIAS · horários da semana, cada disciplina e dúvida com protocolo
     ===================================================================== */
  const CONV_DUVIDA = {
    ler: 'mon_ler_conversa', responder: 'mon_mensagem_aluno', outro: 'Monitoria', exemplo: 'D26-00001',
    explica: 'Use o protocolo e a chave que apareceram quando você mandou a dúvida.',
    situacao: d => `${esc(d.disciplina || 'Dúvida')}: ${d.status === 'respondida' ? 'respondida' : d.status === 'encerrada' ? 'encerrada' : 'aguardando o monitor'}`,
    topo: d => `<blockquote class="s-duv">${p(d.texto)}</blockquote>`,
    podeResponder: d => d.status !== 'encerrada',
    semMsg: () => 'Ainda sem resposta. O monitor responde por aqui; volte mais tarde.',
  };
  function monitorias(feed, sub) {
    if (sub === 'acompanhar') {
      feed.innerHTML = `${mast('Acompanhar dúvida', 'Monitorias', '<a class="lk" href="#/monitorias">Ver monitorias</a>')}<div class="s-sec s-estreita" id="sBox"></div>`;
      return montarAcompanhar($('#sBox'), CONV_DUVIDA);
    }
    const st = { mons: [] };
    feed.innerHTML = `${mast('Monitorias', 'Estudante ajudando estudante', '<a class="lk" href="#/monitorias/acompanhar">Acompanhar minha dúvida</a>')}
      <div id="monBox"><p class="vz" style="margin-top:28px">Carregando…</p></div>`;
    (async () => {
      const [ms, hs, eq] = await Promise.all([
        db.from('mon_monitorias').select('id,disciplina,descricao,local_atend,conteudo_atual,materiais').eq('ativo', true).order('disciplina').then(ok),
        db.from('mon_horarios').select('monitoria_id,dia_semana,inicio,fim').order('inicio').then(ok),
        db.from('mon_equipe').select('monitoria_id,nome,funcao').eq('funcao', 'monitor').then(ok).catch(() => []),
      ]);
      st.mons = ms.map(m => ({ ...m, hs: hs.filter(h => h.monitoria_id === m.id).sort((a, b) => a.dia_semana - b.dia_semana || a.inicio.localeCompare(b.inicio)), eq: eq.filter(x => x.monitoria_id === m.id && x.nome).map(x => x.nome) }));
      const box = $('#monBox'); if (!box) return;
      if (!st.mons.length) { box.innerHTML = '<div class="vazio"><h2>Nenhuma monitoria aberta agora</h2><p class="vz">Quando as monitorias forem cadastradas, os horários aparecem aqui.</p></div>'; return; }
      const dHoje = new Date().getDay(), dias = [1, 2, 3, 4, 5].concat(hs.some(h => h.dia_semana === 6) ? [6] : []);
      const nomeM = id => esc((st.mons.find(m => m.id === id) || {}).disciplina || '');
      const deHoje = hs.filter(h => h.dia_semana === dHoje && st.mons.some(m => m.id === h.monitoria_id));
      box.innerHTML = `
        <section aria-labelledby="h-mhoje"><h2 id="h-mhoje">Hoje, ${DIAS[dHoje].toLowerCase()}</h2>
          ${deHoje.length ? `<div class="mon-hoje">${deHoje.map(h => { const m = st.mons.find(x => x.id === h.monitoria_id); return `<div class="mon-h"><span class="hora">${hm(h.inicio)}–${hm(h.fim)}</span><b>${esc(m.disciplina)}</b><small>${esc(m.local_atend || 'Local a definir')}</small></div>`; }).join('')}</div>` : '<p class="vz">Nenhuma monitoria hoje.</p>'}</section>
        <section aria-labelledby="h-msem"><h2 id="h-msem">A semana</h2>
          <div class="mon-sem" style="--dias:${dias.length}">${dias.map(d => `<div class="mon-dia${d === dHoje ? ' hoje' : ''}"><h3>${DIAS[d]}</h3>${hs.filter(h => h.dia_semana === d && st.mons.some(m => m.id === h.monitoria_id)).map(h => `<p><span class="hora">${hm(h.inicio)}</span>${nomeM(h.monitoria_id)}</p>`).join('') || '<p class="vz">—</p>'}</div>`).join('')}</div></section>
        <section aria-labelledby="h-mlist"><h2 id="h-mlist">As monitorias</h2>
          <div class="mon-lista">${st.mons.map(m => `<article class="mon">
            <h3>${esc(m.disciplina)}</h3>
            ${m.descricao ? `<div class="mon-desc">${p(m.descricao)}</div>` : ''}
            <dl class="mon-dl">
              <div><dt>Onde</dt><dd>${esc(m.local_atend || 'A definir')}</dd></div>
              <div><dt>Quando</dt><dd>${m.hs.length ? m.hs.map(h => `${DIAS[h.dia_semana].slice(0, 3)} ${hm(h.inicio)}–${hm(h.fim)}`).join('<br>') : 'Horário a definir'}</dd></div>
              ${m.eq.length ? `<div><dt>${m.eq.length > 1 ? 'Monitores' : 'Monitor'}</dt><dd>${m.eq.map(esc).join(', ')}</dd></div>` : ''}
              ${m.conteudo_atual ? `<div><dt>Estudando agora</dt><dd>${linkar(m.conteudo_atual)}</dd></div>` : ''}
              ${m.materiais ? `<div><dt>Materiais</dt><dd>${linkar(m.materiais).replace(/\n/g, '<br>')}</dd></div>` : ''}
            </dl>
            <button type="button" class="btn o" data-duvida="${esc(m.id)}">Mandar uma dúvida</button></article>`).join('')}</div></section>`;
    })().catch(() => { const b = $('#monBox'); if (b) b.innerHTML = '<p class="vz">Não foi possível carregar as monitorias agora. Tente de novo em instantes.</p>'; });

    const dlg = $('#leitor');
    function formDuvida(id) {
      const m = st.mons.find(x => x.id === id); if (!m) return;
      dlg.innerHTML = `<div class="rd"><div class="rd-top"><span class="tag">${esc(m.disciplina)}</span><button type="button" class="btn o" data-fechar>Fechar</button></div>
        <h2>Mandar uma dúvida</h2><div id="duvBox" style="width:100%"><form class="form" id="duvForm" novalidate data-mon="${esc(m.id)}">
          <p class="vz">O monitor responde por aqui. Você recebe um protocolo e uma chave para ver a resposta.${m.eq.length ? '' : ''}</p>
          <div class="ident" style="display:grid"><label class="campo"><span>Seu nome</span><input name="nome" maxlength="80" required autocomplete="name"></label><label class="campo"><span>Turma</span><input name="turma" maxlength="40"></label></div>
          <label class="campo"><span>Sua dúvida</span><textarea name="texto" rows="6" maxlength="2000" required placeholder="Diga qual é o exercício ou o assunto e onde você travou."></textarea></label>
          <p class="vz s-pequeno">O professor da disciplina pode ver o texto da dúvida, mas não o seu nome.</p>
          <button class="btn" type="submit">Enviar dúvida</button></form></div></div>`;
      contador($('#duvForm'));
      if (!dlg.open) dlg.showModal();
    }
    const noDlg = ouvir(dlg, {
      click: e => copiarProt(e),
      submit: e => {
        if (e.target.id !== 'duvForm') return; e.preventDefault();
        const f = e.target, nome = f.nome.value.trim(), texto = f.texto.value.trim();
        if (nome.length < 2) { toast('Escreva seu nome.'); return f.nome.focus(); }
        if (texto.length < 5) { toast('Escreva a dúvida.'); return f.texto.focus(); }
        enviando(f, async () => {
          const r = await db.rpc('mon_enviar_duvida', { p_mon: f.dataset.mon, p_nome: nome, p_turma: f.turma.value.trim(), p_texto: texto });
          if (r.error) throw new Error(falta(r.error) ? 'As dúvidas ainda estão sendo ligadas ao sistema.' : r.error.message);
          $('#duvBox').innerHTML = cartaoProtocolo(r.data, '#/monitorias/acompanhar', 'Dúvida de monitoria');
        });
      },
    });
    const noFeed = ouvir(feed, { click: e => { const b = e.target.closest('[data-duvida]'); if (b) formDuvida(b.dataset.duvida); } });
    return () => { noDlg(); noFeed(); if (dlg.open) dlg.close(); };
  }

  /* =====================================================================
     IF DELAS · espaço da Diretoria da Mulher
     ===================================================================== */
  const SEC_IFD = [['apoio', 'Apoio no IF', 'Gente e lugares aqui dentro para conversar e ser ouvida.'], ['direitos', 'Direitos e proteção', 'O que a lei e o instituto garantem.'],
    ['oportunidades', 'Oportunidades para elas', 'Bolsas, cursos, eventos e projetos.'], ['ajuda', 'Onde encontrar ajuda', 'Serviços de fora do campus.']];
  const contatoLink = c => {
    const t = String(c || '').trim();
    if (/^[\w.+-]+@[\w-]+\.[\w.-]+$/.test(t)) return `<a href="mailto:${esc(t)}">${esc(t)}</a>`;
    const n = t.replace(/[^\d+]/g, '');
    if (n.length >= 3 && n.length <= 14 && /^[\d\s()+-]+$/.test(t)) return `<a href="tel:${esc(n)}">${esc(t)}</a>`;
    return esc(t);
  };
  function ifdelas(feed) {
    feed.innerHTML = `${mast('IF Delas', 'Diretoria da Mulher')}
      <p class="s-lead">Um espaço da Diretoria da Mulher para apoio, direitos, oportunidades e para saber onde pedir ajuda.</p>
      <div id="ifdBox"><p class="vz">Carregando…</p></div>
      <section class="e-juiz-cta s-cta-rel"><div><p class="e-chapeu">Aconteceu alguma coisa?</p><h2>Fale com a Diretoria da Mulher</h2><p>Relato sigiloso, sem login. Só a Diretoria da Mulher lê.</p></div><a class="btn" href="#/relato">Fazer um relato</a></section>
      ${URGENCIA}`;
    db.from('ifdelas_itens').select('id,secao,titulo,texto,contato,link,ordem').eq('publicado', true).order('ordem').order('criado_em').then(ok).then(rows => {
      const box = $('#ifdBox'); if (!box) return;
      const usadas = SEC_IFD.filter(([k]) => rows.some(r => r.secao === k));
      box.innerHTML = usadas.length ? usadas.map(([k, nome, sub]) => `<section class="ifd" aria-labelledby="ifd-${k}"><div class="ifd-cab"><h2 id="ifd-${k}">${nome}</h2><p>${sub}</p></div>
        <div class="ifd-itens">${rows.filter(r => r.secao === k).map(r => `<article class="ifd-item"><h3>${esc(r.titulo)}</h3>${r.texto ? p(r.texto) : ''}
          ${r.contato || (r.link && https(r.link)) ? `<p class="ifd-contato">${r.contato ? contatoLink(r.contato) : ''}${r.contato && https(r.link) ? ' · ' : ''}${https(r.link) ? `<a href="${esc(r.link)}" target="_blank" rel="noopener noreferrer">Abrir link</a>` : ''}</p>` : ''}</article>`).join('')}</div></section>`).join('')
        : '<div class="vazio"><h2>Este espaço está sendo montado</h2><p class="vz">A Diretoria da Mulher vai colocar aqui a rede de apoio, os direitos e as oportunidades.</p></div>';
    }).catch(() => { const b = $('#ifdBox'); if (b) b.innerHTML = '<p class="vz">Não foi possível carregar agora. Tente de novo em instantes.</p>'; });
    return () => {};
  }

  /* =====================================================================
     ACHADOS E PERDIDOS · itens liberados + enviar item com foto
     ===================================================================== */
  function achados(feed) {
    const st = { itens: [], f: '' };
    feed.innerHTML = `${mast('Achados e perdidos', 'Perdeu? Achou?', '<a class="btn" href="#ach-form">Avisar de um item</a>')}
      <div class="chips" role="group" aria-label="Filtrar itens">${[['', 'Todos'], ['achado', 'Achados'], ['perdido', 'Perdidos']].map(([k, v]) => `<button type="button" class="chip" data-af="${k}" aria-pressed="${!k}">${v}</button>`).join('')}</div>
      <div id="achLista" class="ach-grade"><p class="vz">Carregando…</p></div>
      <section class="s-form-sec" id="ach-form" aria-labelledby="h-achf"><h2 id="h-achf">Avisar de um item</h2>
        <form class="form" id="achForm" novalidate>
          <fieldset class="s-opcoes"><legend>O que aconteceu</legend>
            <label><input type="radio" name="tipo" value="achado" checked><span>Achei uma coisa</span></label>
            <label><input type="radio" name="tipo" value="perdido"><span>Perdi uma coisa</span></label></fieldset>
          <div class="ident" style="display:grid"><label class="campo"><span>O que é</span><input name="item" maxlength="100" required placeholder="Ex.: garrafa azul, casaco do IF"></label>
            <label class="campo"><span>Onde</span><input name="local" maxlength="100" placeholder="Ex.: quadra, sala 12"></label></div>
          <label class="campo"><span>Detalhes (opcional)</span><textarea name="desc" rows="3" maxlength="500" placeholder="Cor, marca, algo que ajude a reconhecer. Não escreva documento nem senha."></textarea></label>
          ${campoFoto('Foto (opcional)')}
          <p class="vz s-pequeno">O item aparece aqui depois que a Diretoria de Infraestrutura conferir.</p>
          <button class="btn" type="submit">Enviar</button></form></section>`;
    const f = $('#achForm'); contador(f); ligarFoto(f);
    const card = a => `<button type="button" class="ach" data-ach="${esc(a.id)}"><span class="ach-foto">${https(a.foto_url) ? `<img src="${esc(a.foto_url)}" alt="" loading="lazy">` : ''}</span>
      <span class="ach-txt"><span class="tag">${a.tipo === 'perdido' ? 'Perdido' : 'Achado'}</span><b>${esc(a.item_nome)}</b><small>${a.local ? esc(a.local) + ' · ' : ''}${rel(a.criado_em)}</small></span></button>`;
    const pintar = () => {
      const l = st.itens.filter(a => !st.f || a.tipo === st.f), c = $('#achLista'); if (!c) return;
      c.innerHTML = l.length ? l.map(card).join('') : `<p class="vz">${st.f === 'perdido' ? 'Nenhum item perdido publicado.' : st.f === 'achado' ? 'Nenhum item achado publicado.' : 'Nenhum item publicado agora.'}</p>`;
    };
    db.from('achados_perdidos').select('id,tipo,item_nome,local,descricao,foto_url,criado_em').order('criado_em', { ascending: false }).limit(120).then(ok)
      .then(r => { st.itens = r; pintar(); }).catch(() => { const c = $('#achLista'); if (c) c.innerHTML = '<p class="vz">Não foi possível carregar agora.</p>'; });
    const abrir = id => {
      const a = st.itens.find(x => x.id === id); if (!a) return;
      const d = $('#leitor');
      d.innerHTML = `<div class="rd"><div class="rd-top"><span class="tag">${a.tipo === 'perdido' ? 'Perdido' : 'Achado'}</span><button type="button" class="btn o" data-fechar>Fechar</button></div>
        ${https(a.foto_url) ? `<div class="capa ach-grande"><img src="${esc(a.foto_url)}" alt="Foto de ${esc(a.item_nome)}"></div>` : ''}
        <h2>${esc(a.item_nome)}</h2><div class="meta"><span>${a.local ? esc(a.local) : 'Local não informado'}</span><span>${rel(a.criado_em)}</span></div>
        ${a.descricao ? `<div class="txt">${p(a.descricao)}</div>` : ''}
        <p class="c-bilhete s-bilhete">${a.tipo === 'perdido' ? 'Viu este item por aí? Avise alguém da Diretoria de Infraestrutura do grêmio.' : 'É seu? Procure alguém da Diretoria de Infraestrutura do grêmio e diga qual é o item e como reconhecer.'}<!-- CONFIRMAR como a devolução acontece --></p></div>`;
      if (!d.open) d.showModal();
    };
    return ouvir(feed, {
      click: e => {
        const c = e.target.closest('[data-af]'); if (c) { st.f = c.dataset.af; feed.querySelectorAll('[data-af]').forEach(x => x.setAttribute('aria-pressed', String(x === c))); return pintar(); }
        const a = e.target.closest('[data-ach]'); if (a) return abrir(a.dataset.ach);
        const j = e.target.closest('a[href="#ach-form"]'); if (j) { e.preventDefault(); $('#ach-form').scrollIntoView({ behavior: 'smooth' }); f.item.focus({ preventScroll: true }); }
      },
      submit: e => {
        if (e.target.id !== 'achForm') return; e.preventDefault();
        const item = f.item.value.trim(); if (item.length < 2) { toast('Diga o que é o item.'); return f.item.focus(); }
        enviando(f, async () => {
          const foto = f.foto.files[0] ? await subirFoto(f.foto.files[0], 'achados') : null;
          ok(await db.from('achados_perdidos').insert({ tipo: f.tipo.value, item_nome: item, local: f.local.value.trim() || null, descricao: f.desc.value.trim() || null, foto_url: foto, status_admin: 'novo' }));
          f.reset(); toast('Enviado. Aparece aqui depois que a diretoria conferir.');
        });
      },
    });
  }

  /* =====================================================================
     INFRAESTRUTURA · avisar de um problema + mural de consertos
     ===================================================================== */
  const ST_INFRA = { pendente: ['Na fila', 'fila'], em_andamento: ['Sendo resolvido', 'and'], concluido: ['Resolvido', 'ok'] };
  function infra(feed) {
    feed.innerHTML = `${mast('Infraestrutura', 'Algo quebrado ou faltando?')}
      <p class="s-lead">Bebedouro sem água, sala sem ventilador, banheiro sem papel. Conte aqui: a Diretoria de Infraestrutura recebe, organiza por prioridade e leva para a direção do campus.</p>
      <div class="s-rel-grade">
        <section class="s-form-sec" aria-labelledby="h-inf"><h2 id="h-inf">Avisar de um problema</h2>
          <form class="form" id="infForm" novalidate>
            <label class="campo"><span>Onde</span><input name="local" maxlength="100" required list="infLocais" placeholder="Ex.: banheiro do bloco A"><datalist id="infLocais">${['Banheiro', 'Sala de aula', 'Laboratório', 'Biblioteca', 'Cantina', 'Quadra', 'Pátio', 'Corredor', 'Estacionamento', 'Bebedouro'].map(x => `<option value="${x}">`).join('')}</datalist></label>
            <label class="campo"><span>O que está acontecendo</span><textarea name="desc" rows="5" maxlength="1000" placeholder="Desde quando, se piora em algum horário, se é perigoso."></textarea></label>
            ${campoFoto('Foto (ajuda muito)')}
            <p class="vz s-pequeno">Não pede nome. Se for perigoso agora (fio solto, vazamento grande), avise também um servidor do campus.</p>
            <button class="btn" type="submit">Enviar</button></form></section>
        <section class="inf-mural" aria-labelledby="h-mur"><h2 id="h-mur">Mural de consertos</h2><p class="vz">O que já chegou e em que pé está. Só aparece o local, nunca quem avisou.</p><div id="infMural"><p class="vz">Carregando…</p></div></section>
      </div>`;
    const f = $('#infForm'); contador(f); ligarFoto(f);
    const mural = () => db.rpc('infra_mural').then(r => {
      const c = $('#infMural'); if (!c) return;
      if (r.error) { c.closest('.inf-mural').hidden = true; return; }
      const l = r.data || [];
      c.innerHTML = l.length ? `<ul class="inf-l">${l.map(x => { const [t, k] = ST_INFRA[x.status] || ST_INFRA.pendente; return `<li class="inf-${k}"><span class="inf-st">${t}</span><b>${esc(x.local)}</b><small>${rel(x.criado_em)}</small></li>`; }).join('')}</ul>` : '<p class="vz">Nada na fila agora.</p>';
    });
    mural();
    return ouvir(feed, {
      submit: e => {
        if (e.target.id !== 'infForm') return; e.preventDefault();
        const local = f.local.value.trim(); if (local.length < 2) { toast('Diga onde é o problema.'); return f.local.focus(); }
        enviando(f, async () => {
          const foto = f.foto.files[0] ? await subirFoto(f.foto.files[0], 'infra') : null;
          ok(await db.from('infra_relatos').insert({ local, descricao: f.desc.value.trim() || null, foto_url: foto, status: 'pendente', prioridade: 'media' }));
          f.reset(); toast('Recebido. Obrigado por avisar!'); mural();
        });
      },
    });
  }

  /* =====================================================================
     SOBRE A CHAPA · texto fixo (tudo marcado CONFIRMAR passa pela chapa antes de publicar)
     ===================================================================== */
  /* CONFIRMAR: as frases de Secretaria, Cultura e Mídia foram escritas por nós; troque se a chapa preferir outras. */
  const DIRS = [['Presidência', 'Presidente e vice coordenam as diretorias e falam pela chapa.'], ['Secretaria', 'Organiza as reuniões, as atas e os registros da chapa.'],
    ['Tesouraria', 'Cuida do dinheiro e do planejamento dos projetos.'], ['Social', 'Eventos, Dia D e semanas temáticas.'],
    ['Infraestrutura', 'Recebe os avisos de problema no campus e cobra a manutenção.'], ['Esporte', 'Interclasse, torneios e o placar ao vivo.'],
    ['Da Mulher', 'Acolhimento, o IF Delas e os relatos de assédio, com sigilo.'], ['Cultura', 'Arte, música e cultura no campus.'], ['Mídia', 'Comunicação e divulgação da chapa.']];
  /* Quem está na chapa (lista do Tião, 04/12/2026). A foto de cada pessoa é img/chapa-N.jpg, com N = posição nesta lista. */
  const CHAPA = [['Sofia', 'Presidente'], ['Eduardo', 'Vice-presidente'], ['Luiza', 'Secretária'], ['Sebastião', 'Secretário'], ['Rafael', 'Tesouraria'],
    ['Bia', 'Social'], ['Giovanna', 'Social'], ['Ruan', 'Infraestrutura'], ['Pedrosa', 'Esporte'], ['Ana Laura', 'Da Mulher'], ['Isabelly', 'Cultura'], ['Lara', 'Mídia']]
    .map(([nome, cargo]) => ({ nome, cargos: [cargo] }));
  const gente = l => l.map((x, i) => `<figure class="foto sob-p"><span class="q" data-arquivo="img/chapa-${i + 1}.jpg"><img src="img/chapa-${i + 1}.jpg" alt="${x.nome ? 'Foto de ' + esc(x.nome) : ''}" loading="lazy" onerror="this.parentNode.parentNode.classList.add('sem')"></span>
    <figcaption><b>${esc(x.nome || 'Nome a confirmar')}</b><span>${x.cargos && x.cargos.length ? x.cargos.map(esc).join(' · ') : 'Cargo a confirmar'}</span></figcaption></figure>`).join('');
  function sobre(feed) {
    feed.innerHTML = `${mast('Sobre a chapa', 'Chapa Djamila Ribeiro')}
      <div class="sob">
        <section class="sob-abre"><p class="capitular">A Chapa Djamila Ribeiro se apresenta na eleição do grêmio estudantil do IFMG, campus Itabirito. O nome vem da filósofa e escritora Djamila Ribeiro, autora de <i>Pequeno manual antirracista</i> e <i>O que é lugar de fala?</i>, que escreve sobre ouvir quem quase nunca é ouvido.</p>
          <p>É essa a ideia do site e da chapa: abrir espaço para todas as vozes do campus.</p></section>
        <section aria-labelledby="h-sobd"><h2 id="h-sobd">Como a chapa se organiza</h2>
          <dl class="c-dir-lista sob-dir">${DIRS.map(([n, t]) => `<div><dt>${n}</dt><dd>${t}</dd></div>`).join('')}</dl></section>
        <section aria-labelledby="h-sobi"><h2 id="h-sobi">Quem está na chapa</h2>
          <!-- Fotos: img/chapa-1.jpg (Sofia) até img/chapa-12.jpg (Lara), na ordem da lista CHAPA (retrato 3:4, 600x800, já sem EXIF). -->
          <div class="sob-gente" id="sobGente">${gente(CHAPA)}</div></section>
        <section aria-labelledby="h-sobs"><h2 id="h-sobs">Sobre este site</h2>
          <div class="sob-site"><p>Não pede login nem cadastro. Relatos para a Diretoria da Mulher são sigilosos: só ela lê, e quem envia acompanha a resposta com um protocolo, sem se identificar.</p>
          <p>O placar dos campeonatos é marcado pelos próprios juízes, na hora. Agenda, monitorias e achados vêm direto do sistema das diretorias.</p>
          <p class="s-pequeno vz">Feito por Sebastião.</p></div></section>
      </div>`;
    return () => {};
  }

  Object.assign(MONTAR, { relato, agenda, monitorias, ifdelas, achados, infra, sobre });
})();
