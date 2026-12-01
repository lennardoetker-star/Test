/* Wikirace – Client */
(() => {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];

  // ---------- Identität & Speicher ----------
  const store = {
    get(k, d = null) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
    set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
  };
  let playerId = store.get('wr_pid');
  if (!playerId) {
    playerId = (crypto.randomUUID && crypto.randomUUID()) || String(Math.random()).slice(2) + Date.now();
    store.set('wr_pid', playerId);
  }
  let roomCode = store.get('wr_room');
  const urlCode = new URLSearchParams(location.search).get('room');
  if (urlCode) $('#join-code').value = urlCode.toUpperCase();
  $('#name').value = store.get('wr_name', '');

  let S = null;            // letzter Server-Zustand
  let offset = 0;          // Serverzeit - lokale Zeit
  const now = () => Date.now() + offset;
  let loadedRound = 0;     // Runde, deren Startartikel geladen wurde
  let stack = [];          // eigener Verlauf für "Zurück"
  let currentTitle = null;
  let busy = false;
  let finishShownRound = 0;

  // ---------- Hilfen ----------
  function toast(msg, ms = 2600) {
    const t = $('#toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), ms);
  }
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtTime = (ms) => {
    if (ms == null) return '–';
    const s = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
  const norm = (t) => String(t || '').replace(/_/g, ' ').trim().toLowerCase();
  const me = () => S && S.players.find((p) => p.id === playerId);
  const isHost = () => S && S.hostId === playerId;
  const getName = () => {
    const n = $('#name').value.trim();
    store.set('wr_name', n);
    return n;
  };
  function show(view) {
    for (const v of $$('.view')) v.hidden = v.id !== `view-${view}`;
  }

  // ---------- Wikipedia ----------
  const lang = () => (S ? S.settings.lang : 'de');
  const api = (params, l = lang()) => {
    const u = new URL(`https://${l}.wikipedia.org/w/api.php`);
    Object.entries({ format: 'json', formatversion: 2, origin: '*', ...params }).forEach(([k, v]) => u.searchParams.set(k, v));
    return fetch(u, { headers: { 'Api-User-Agent': 'Wikirace-Party-Game/1.0' } }).then((r) => {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  };

  const cache = new Map();
  async function fetchArticle(title) {
    const key = lang() + '|' + norm(title);
    if (cache.has(key)) return cache.get(key);
    const d = await api({ action: 'parse', page: title, prop: 'text', redirects: 1, disableeditsection: 1, disabletoc: 1, disablelimitreport: 1 });
    if (d.error) throw new Error(d.error.info || 'Artikel nicht gefunden');
    const res = { title: d.parse.title, html: d.parse.text };
    cache.set(key, res);
    cache.set(lang() + '|' + norm(res.title), res);
    return res;
  }

  // Titel prüfen: existiert? Weiterleitung auflösen, keine Begriffsklärung
  async function resolveTitle(title, l = lang()) {
    const d = await api({ action: 'query', titles: title, redirects: 1, prop: 'pageprops', ppprop: 'disambiguation' }, l);
    const p = d.query && d.query.pages && d.query.pages[0];
    if (!p || p.missing || p.invalid) return null;
    if (p.ns !== 0) return null;
    if (p.pageprops && 'disambiguation' in p.pageprops) return null;
    return p.title;
  }

  const NAMESPACES = /^(datei|file|bild|image|kategorie|category|hilfe|help|wikipedia|wp|spezial|special|portal|vorlage|template|benutzer|user|diskussion|talk|mediawiki|modul|module|draft|entwurf|wikt|wiktionary|commons|s|q|n|b|v|voy|species|meta|mw|de|en|[a-z]{2,3}-?[a-z]*-?diskussion|[a-z ]+ talk)$/i;

  function linkTitle(a) {
    const href = a.getAttribute('href') || '';
    if (a.classList.contains('new')) return null;          // roter Link
    if (!href.startsWith('/wiki/')) return null;           // extern, Bearbeiten, etc.
    let t = href.slice(6).split('#')[0].split('?')[0];
    try { t = decodeURIComponent(t); } catch { return null; }
    t = t.replace(/_/g, ' ').trim();
    if (!t) return null;
    const i = t.indexOf(':');
    if (i > 0 && NAMESPACES.test(t.slice(0, i).trim())) return null;
    return t;
  }

  function renderArticle(art) {
    const box = $('#article');
    box.innerHTML = art.html;
    box.querySelectorAll('.mw-editsection, sup.reference, .mw-empty-elt, .noprint.Inline-Template, script, link[rel="mw-deduplicated-inline-style"]').forEach((n) => n.remove());
    for (const a of box.querySelectorAll('a')) {
      const href = a.getAttribute('href') || '';
      if (href.startsWith('#')) continue; // Sprungmarke innerhalb der Seite
      const t = linkTitle(a);
      if (t) { a.dataset.wr = t; a.classList.add('wr-link'); }
      else a.classList.add('wr-dead');
      a.removeAttribute('title');
    }
    for (const img of box.querySelectorAll('img')) img.loading = 'lazy';
    $('#article-title').textContent = art.title;
    $('#article-wrap').scrollTop = 0;
    window.scrollTo(0, 0);
    if (norm(art.title) === norm(S.settings.target)) $('#article-title').classList.add('is-target');
    else $('#article-title').classList.remove('is-target');
  }

  async function loadArticle(title) {
    $('#article-loading').hidden = false;
    try {
      const art = await fetchArticle(title);
      renderArticle(art);
      return art;
    } finally {
      $('#article-loading').hidden = true;
    }
  }

  function canPlay() {
    const m = me();
    return S && S.status === 'playing' && now() >= S.startedAt && m && !m.finished && !m.gaveUp;
  }

  async function go(title, isBack = false) {
    if (!canPlay() || busy) return;
    if (norm(title) === norm(currentTitle)) return;
    busy = true;
    const round = S.round;
    try {
      const art = await loadArticle(title);
      if (!S || S.round !== round || S.status !== 'playing') return;
      currentTitle = art.title;
      if (!isBack) stack.push(art.title);
      socket.emit('navigate', { title: art.title, round });
      renderTrail();
    } catch (e) {
      toast('Artikel konnte nicht geladen werden: ' + e.message);
    } finally {
      busy = false;
    }
  }

  $('#article').addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (!a) return;
    const href = a.getAttribute('href') || '';
    if (href.startsWith('#')) {               // Fußnoten/Abschnitte: nur springen
      e.preventDefault();
      const el = document.getElementById(decodeURIComponent(href.slice(1)));
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    e.preventDefault();
    if (a.dataset.wr) go(a.dataset.wr);
  });

  $('#btn-back').onclick = () => {
    if (stack.length < 2) return toast('Du bist am Anfang.');
    if (!canPlay() || busy) return;
    const prev = stack[stack.length - 2];
    stack.pop();
    go(prev, true).then(() => { if (norm(currentTitle) !== norm(prev)) stack.push(prev); });
  };

  function renderTrail() {
    const p = stack.slice(-6);
    $('#g-path').innerHTML = (stack.length > 6 ? '<span class="muted">… › </span>' : '') +
      p.map((t, i) => `<span class="${i === p.length - 1 ? 'cur' : ''}">${esc(t)}</span>`).join('<span class="muted"> › </span>');
  }

  // ---------- Zielvorschau ----------
  async function peek(title) {
    $('#peek-title').textContent = title;
    $('#peek-text').textContent = 'Lade…';
    $('#peek-img').hidden = true;
    $('#peek').hidden = false;
    try {
      const d = await api({ action: 'query', titles: title, redirects: 1, prop: 'extracts|pageimages', exintro: 1, explaintext: 1, exsentences: 4, pithumbsize: 400 });
      const p = d.query.pages[0];
      $('#peek-text').textContent = p.extract || '';
      if (p.thumbnail) { $('#peek-img').src = p.thumbnail.source; $('#peek-img').hidden = false; }
    } catch { $('#peek-text').textContent = 'Vorschau nicht verfügbar.'; }
  }
  $('#peek-close').onclick = () => ($('#peek').hidden = true);
  $('#peek').onclick = (e) => { if (e.target.id === 'peek') $('#peek').hidden = true; };
  $('#g-target-peek').onclick = (e) => { e.preventDefault(); if (S) peek(S.settings.target); };

  // ---------- Socket ----------
  const socket = io();

  socket.on('connect', () => {
    if (roomCode) socket.emit('join_room', { code: roomCode, name: getName(), playerId });
  });

  socket.on('state', (st) => {
    offset = st.serverNow - Date.now();
    const prevStatus = S && S.status;
    S = st;
    roomCode = st.code;
    store.set('wr_room', roomCode);
    if (new URLSearchParams(location.search).get('room') !== roomCode) {
      history.replaceState(null, '', `?room=${roomCode}`);
    }
    render(prevStatus);
  });

  socket.on('error_msg', (msg) => {
    toast(msg);
    if (msg.includes('nicht gefunden') && !S) { roomCode = null; store.set('wr_room', null); show('home'); }
  });

  socket.on('kicked', () => { leaveLocal(); toast('Du wurdest aus der Lobby entfernt.'); });
  socket.on('disconnect', () => toast('Verbindung verloren – verbinde neu…', 4000));

  function leaveLocal() {
    S = null; roomCode = null; loadedRound = 0; stack = []; currentTitle = null;
    store.set('wr_room', null);
    history.replaceState(null, '', location.pathname);
    show('home');
  }

  // ---------- Startseite ----------
  $('#btn-create').onclick = () => {
    if (!getName()) return toast('Bitte zuerst einen Namen eingeben.');
    socket.emit('create_room', { name: getName(), playerId });
  };
  const join = () => {
    const code = $('#join-code').value.trim().toUpperCase();
    if (!getName()) return toast('Bitte zuerst einen Namen eingeben.');
    if (code.length !== 4) return toast('Der Code hat 4 Zeichen.');
    roomCode = code;
    socket.emit('join_room', { code, name: getName(), playerId });
  };
  $('#btn-join').onclick = join;
  $('#join-code').onkeydown = (e) => { if (e.key === 'Enter') join(); };
  $('#name').onkeydown = (e) => { if (e.key === 'Enter') ($('#join-code').value ? join() : $('#btn-create').click()); };

  // ---------- Lobby ----------
  $('#btn-copy').onclick = async () => {
    const link = `${location.origin}${location.pathname}?room=${roomCode}`;
    try { await navigator.clipboard.writeText(link); toast('Link kopiert!'); }
    catch { prompt('Link zum Teilen:', link); }
  };
  $('#btn-leave').onclick = () => { socket.emit('leave'); leaveLocal(); };

  for (const [id, key] of [['#set-mode', 'mode'], ['#set-time', 'timeLimit'], ['#set-lang', 'lang']]) {
    $(id).addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b || !isHost()) return;
      socket.emit('update_settings', { [key]: key === 'timeLimit' ? Number(b.dataset.v) : b.dataset.v });
    });
  }

  async function setArticle(which, raw) {
    raw = raw.trim();
    if (!raw || !isHost()) return;
    const input = $(which === 'start' ? '#in-start' : '#in-target');
    input.disabled = true;
    try {
      const t = await resolveTitle(raw);
      if (!t) toast(`„${raw}“ gibt es nicht (oder ist eine Begriffsklärung).`);
      else { socket.emit('update_settings', { [which]: t }); input.value = ''; }
    } catch { toast('Wikipedia nicht erreichbar.'); }
    input.disabled = false;
  }

  function suggest(input, list) {
    let timer;
    input.addEventListener('input', () => {
      clearTimeout(timer);
      const q = input.value.trim();
      if (q.length < 2) return;
      timer = setTimeout(async () => {
        try {
          const d = await api({ action: 'opensearch', search: q, limit: 8, namespace: 0 });
          list.innerHTML = (d[1] || []).map((t) => `<option value="${esc(t)}">`).join('');
        } catch {}
      }, 200);
    });
  }
  for (const w of ['start', 'target']) {
    const input = $(`#in-${w}`);
    suggest(input, $(`#dl-${w}`));
    input.addEventListener('change', () => setArticle(w, input.value));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') setArticle(w, input.value); });
  }

  async function randomPair(hard) {
    if (!isHost()) return;
    const btns = [$('#btn-random'), $('#btn-random-hard')];
    btns.forEach((b) => (b.disabled = true));
    try {
      let start, target;
      if (hard) {
        for (let tries = 0; tries < 5 && !(start && target); tries++) {
          const d = await api({ action: 'query', generator: 'random', grnnamespace: 0, grnlimit: 10, prop: 'pageprops', ppprop: 'disambiguation' });
          const good = d.query.pages.filter((p) => !(p.pageprops && 'disambiguation' in p.pageprops)).map((p) => p.title);
          start = start || good[0];
          target = target || good.find((t) => t !== start);
        }
      } else {
        const pool = [...(window.ARTICLES[lang()] || [])].sort(() => Math.random() - 0.5);
        for (const cand of pool) {
          const t = await resolveTitle(cand).catch(() => null);
          if (!t) continue;
          if (!start) start = t; else if (t !== start) { target = t; break; }
        }
      }
      if (start && target) socket.emit('update_settings', { start, target });
      else toast('Keine Artikel gefunden – nochmal versuchen.');
    } catch { toast('Wikipedia nicht erreichbar.'); }
    btns.forEach((b) => (b.disabled = false));
  }
  $('#btn-random').onclick = () => randomPair(false);
  $('#btn-random-hard').onclick = () => randomPair(true);
  $('#show-start').onclick = () => S.settings.start && peek(S.settings.start);
  $('#show-target').onclick = () => S.settings.target && peek(S.settings.target);

  $('#btn-start').onclick = () => socket.emit('start_game');
  $('#lobby-players').addEventListener('click', (e) => {
    const b = e.target.closest('[data-kick]');
    if (b && confirm('Spieler entfernen?')) socket.emit('kick', b.dataset.kick);
  });

  // ---------- Spiel ----------
  $('#btn-giveup').onclick = () => { if (confirm('Wirklich aufgeben?')) socket.emit('give_up'); };
  $('#btn-endround').onclick = () => { if (confirm('Runde für alle beenden?')) socket.emit('end_round'); };
  $('#btn-players').onclick = () => $('#sidebar').classList.toggle('open');
  $('#sidebar-close').onclick = () => $('#sidebar').classList.remove('open');
  $('#finished-overlay').onclick = () => ($('#finished-overlay').hidden = true);

  // ---------- Ergebnis ----------
  $('#btn-again').onclick = () => socket.emit('back_to_lobby');

  // ---------- Rendering ----------
  const modeName = (m) => (m === 'clicks' ? '🖱 Wenigste Klicks' : '⏱ Auf Zeit');

  function render(prevStatus) {
    document.body.classList.toggle('is-host', isHost());
    if (S.status === 'lobby') renderLobby();
    else if (S.status === 'playing') renderGame();
    else renderResults();
    if (S.status !== 'playing') { $('#countdown').hidden = true; $('#finished-overlay').hidden = true; }
    if (prevStatus === 'playing' && S.status === 'results') $('#sidebar').classList.remove('open');
  }

  function playerRow(p, extra = '') {
    const tags = [];
    if (p.id === S.hostId) tags.push('<span class="tag">Host</span>');
    if (p.id === playerId) tags.push('<span class="tag you">Du</span>');
    if (!p.connected) tags.push('<span class="tag off">offline</span>');
    return `<li class="${p.connected ? '' : 'offline'}"><span class="pname">${esc(p.name)}</span>${tags.join('')}${extra}</li>`;
  }

  function renderLobby() {
    show('lobby');
    $('#lobby-code').textContent = S.code;
    $('#player-count').textContent = `(${S.players.length})`;
    $('#lobby-players').innerHTML = S.players.map((p) =>
      playerRow(p, isHost() && p.id !== playerId ? `<button class="kick" data-kick="${esc(p.id)}" title="Entfernen">✕</button>` : '')).join('');
    const st = S.settings;
    for (const [id, v] of [['#set-mode', st.mode], ['#set-time', String(st.timeLimit)], ['#set-lang', st.lang]]) {
      $$(`${id} button`).forEach((b) => { b.classList.toggle('on', b.dataset.v === v); b.disabled = !isHost(); });
    }
    for (const w of ['start', 'target']) {
      const chip = $(`#show-${w}`);
      chip.innerHTML = st[w] ? `📄 ${esc(st[w])}` : '<span class="muted">noch nicht gewählt</span>';
      chip.classList.toggle('set', !!st[w]);
      $(`#in-${w}`).hidden = !isHost();
    }
    $('#host-hint').textContent = isHost() ? '' : '(nur der Host kann sie ändern)';
    $('#btn-start').disabled = !(st.start && st.target);
    $('#wait-host').hidden = isHost();
  }

  function renderGame() {
    show('game');
    const st = S.settings;
    $('#g-target').textContent = st.target;
    $('#mode-label').textContent = `${modeName(st.mode)} · ${st.timeLimit} min`;
    const m = me();
    $('#g-clicks').textContent = m ? m.clicks : 0;

    // Neue Runde: Startartikel laden
    if (loadedRound !== S.round) {
      loadedRound = S.round;
      stack = S.me.path && S.me.path.length ? [...S.me.path] : [st.start];
      currentTitle = S.me.current || st.start;
      $('#article').innerHTML = '';
      $('#article-title').textContent = '';
      loadArticle(currentTitle).then(() => renderTrail()).catch((e) => toast('Startartikel konnte nicht geladen werden: ' + e.message));
      renderTrail();
    }

    const sorted = [...S.players].sort((a, b) =>
      (b.finished - a.finished) ||
      (a.finished && b.finished ? (st.mode === 'clicks' ? a.clicks - b.clicks || a.time - b.time : a.time - b.time) : 0) ||
      (a.gaveUp - b.gaveUp) || a.clicks - b.clicks);
    $('#game-players').innerHTML = sorted.map((p) => {
      let status = `<span class="pstat">${p.clicks} Klicks</span>`;
      if (p.finished) status = `<span class="pstat done">✓ ${fmtTime(p.time)} · ${p.clicks}</span>`;
      else if (p.gaveUp) status = `<span class="pstat gave">aufgegeben</span>`;
      return playerRow(p, status);
    }).join('');

    $('#btn-giveup').hidden = !m || m.finished || m.gaveUp;
    $('#btn-back').disabled = !m || m.finished || m.gaveUp;

    if (m && m.finished && finishShownRound !== S.round) {
      finishShownRound = S.round;
      $('#fin-title').textContent = '🎉 Geschafft!';
      $('#fin-text').textContent = `${fmtTime(m.time)} Minuten · ${m.clicks} Klicks`;
      $('#finished-overlay').hidden = false;
    }
    tick();
  }

  function renderResults() {
    show('results');
    const st = S.settings;
    $('#r-summary').innerHTML = `${esc(st.start)} → <b>${esc(st.target)}</b> · ${modeName(st.mode)}`;
    const byId = Object.fromEntries(S.players.map((p) => [p.id, p]));
    let place = 0;
    $('#r-list').innerHTML = (S.ranking || []).map((id) => {
      const p = byId[id];
      if (!p) return '';
      const medal = p.finished ? ['🥇', '🥈', '🥉'][place] || `${place + 1}.` : '–';
      if (p.finished) place++;
      const res = p.finished
        ? `<b>${fmtTime(p.time)}</b> · ${p.clicks} Klicks`
        : `<span class="muted">${p.gaveUp ? 'aufgegeben' : 'nicht geschafft'} · ${p.clicks} Klicks</span>`;
      const path = (p.path || []).map((t) => `<span>${esc(t)}</span>`).join('<i>›</i>');
      return `<li class="${p.finished ? 'won' : ''}">
        <div class="rhead"><span class="medal">${medal}</span><span class="pname">${esc(p.name)}${p.id === playerId ? ' <span class="tag you">Du</span>' : ''}</span><span class="rres">${res}</span></div>
        <div class="rpath">${path}</div></li>`;
    }).join('');
    $('#r-wait').hidden = isHost();
  }

  function tick() {
    if (!S || S.status !== 'playing') return;
    const t = now();
    const cd = $('#countdown');
    if (t < S.startedAt) {
      cd.hidden = false;
      $('#countdown-num').textContent = Math.ceil((S.startedAt - t) / 1000);
    } else {
      cd.hidden = true;
    }
    const left = S.endsAt - Math.max(t, S.startedAt);
    const el = $('#g-timer');
    el.textContent = fmtTime(left);
    el.classList.toggle('warn', left < 60000);
  }
  setInterval(tick, 250);

  // Direkt mit Code aus dem Link beitreten, wenn ein Name gespeichert ist
  if (!roomCode && urlCode && store.get('wr_name')) {
    roomCode = urlCode.toUpperCase();
  }
  if (!roomCode) show('home');
})();
