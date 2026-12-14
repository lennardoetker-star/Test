/* Jugend debattiert Stoppuhr */
'use strict';
{
const VERSION = '1.4.0';

/* ---------- Grunddaten ---------- */
const SPEAKERS = [
  { id: 'p1', label: 'Pro 1', side: 'pro', key: '1' },
  { id: 'p2', label: 'Pro 2', side: 'pro', key: '2' },
  { id: 'c1', label: 'Contra 1', side: 'con', key: '3' },
  { id: 'c2', label: 'Contra 2', side: 'con', key: '4' },
];
const ORDER = ['p1', 'c1', 'p2', 'c2'];          // Reihenfolge in Eröffnung und Schluss
const ROUNDS = [
  { key: 'er', name: 'Eröffnung' },
  { key: 'fa', name: 'Freie Aussprache' },
  { key: 'sr', name: 'Schluss' },
];
const STORE = 'jd-stoppuhr-v1';

const zero = () => ({ p1: 0, c1: 0, p2: 0, c2: 0 });
const freshState = () => ({
  phase: 0,                 // Index in ROUNDS
  active: 'p1',             // wer gerade spricht (oder null)
  used: { er: zero(), fa: zero(), sr: zero(), sw: zero() }, // Millisekunden je Runde und Person
  faTotal: 0,               // abgelaufene Zeit der Freien Aussprache
  main: 0,                  // Hauptzeit im Debatten-Modus
  swMain: 0,                // Hauptzeit im Stoppuhr-Modus
  fired: {},                // bereits gegebene Glockensignale
});

let cfg = {
  mode: 'debatte',          // 'debatte' oder 'uhr'
  names: { p1: '', c1: '', p2: '', c2: '' },
  er: 120, fa: 12, sr: 60,  // Sekunden, Minuten, Sekunden
  w: 15,                    // Vorwarnung in Sekunden
  snd: true,
  flip: true,
  theme: 'auto',             // 'auto', 'light' oder 'dark'
  seat: { pro: ['p1', 'p2'], con: ['c1', 'c2'], proBottom: true }, // Sitzplan: je Seite von links nach rechts (aus Sicht der Sitzenden)
};
let S = freshState();

/* ---------- Speichern ---------- */
try {
  const d = JSON.parse(localStorage.getItem(STORE) || 'null');
  if (d) {
    cfg = { ...cfg, ...d.cfg, names: { ...cfg.names, ...(d.cfg && d.cfg.names) }, seat: { ...cfg.seat, ...(d.cfg && d.cfg.seat) } };
    if (d.S && d.S.used) {
      const f = freshState();
      S = { ...f, ...d.S, used: { ...f.used, ...d.S.used } };
    }
  }
} catch (e) { /* ohne Speicher weiter */ }
const save = () => { try { localStorage.setItem(STORE, JSON.stringify({ cfg, S })); } catch (e) {} };

/* ---------- Hilfen ---------- */
const $ = id => document.getElementById(id);
const speaker = id => SPEAKERS.find(s => s.id === id) || null;
const round = () => (cfg.mode === 'uhr' ? 'sw' : ROUNDS[S.phase].key);
const isFree = (r = round()) => r === 'fa' || r === 'sw';   // keine feste Reihenfolge
const limit = r => (r === 'fa' ? cfg.fa * 60000 : cfg[r] * 1000);
const mainLimit = () => (cfg.er * 4 + cfg.fa * 60 + cfg.sr * 4) * 1000;
const roundLeft = () => {
  const r = round();
  if (r === 'fa') return limit('fa') - S.faTotal;
  return S.active ? limit(r) - S.used[r][S.active] : limit(r);
};
const totalOf = id => S.used.er[id] + S.used.fa[id] + S.used.sr[id];

/** Restzeit: aufrunden, bei Überziehung „+0:05“ */
function down(ms) {
  const over = ms < 0;
  const s = over ? Math.floor(-ms / 1000) : Math.ceil(ms / 1000);
  return (over ? '+' : '') + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
/** Verstrichene Zeit */
function up(ms) {
  const s = Math.floor(ms / 1000);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
const pct = (a, b) => (b ? Math.round(a / b * 100) : 0);

/* ---------- Glocke ---------- */
let audio = null;
function unlockAudio() {
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch (e) {}
}
function bell(times) {
  if (!cfg.snd) return;
  try {
    unlockAudio();
    for (let i = 0; i < times; i++) {
      const t = audio.currentTime + i * 0.45;
      for (const [freq, vol] of [[880, 0.5], [1320, 0.25], [2200, 0.12]]) {
        const o = audio.createOscillator(), g = audio.createGain();
        o.frequency.value = freq;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(vol, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
        o.connect(g).connect(audio.destination);
        o.start(t); o.stop(t + 1.3);
      }
    }
  } catch (e) {}
}
function checkBells() {
  const r = round();
  if (r === 'sw' || (r !== 'fa' && !S.active)) return;
  const left = roundLeft(), tag = r === 'fa' ? 'fa' : r + S.active;
  if (cfg.w > 0 && left > 0 && left <= cfg.w * 1000 && !S.fired[tag + 'w']) { S.fired[tag + 'w'] = 1; bell(1); }
  if (left <= 0 && !S.fired[tag + 'e']) { S.fired[tag + 'e'] = S.fired[tag + 'w'] = 1; bell(2); }
}

/* ---------- Bildschirm wach halten ---------- */
let lock = null;
async function keepAwake(on) {
  try {
    if (on && navigator.wakeLock && !lock) {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => { lock = null; });
    } else if (!on && lock) { lock.release(); lock = null; }
  } catch (e) {}
}

/* ---------- Aufbau ---------- */
const fieldsOf = el => Object.fromEntries([...el.querySelectorAll('[data-f]')].map(n => [n.dataset.f, n]));
const clocks = ['clkTop', 'clkBottom'].map(id => {
  const el = $('tplClock').content.firstElementChild.cloneNode(true);
  $(id).append(el);
  return fieldsOf(el);
});
const tiles = {};
for (const s of SPEAKERS) {
  const el = $('tplTile').content.firstElementChild.cloneNode(true);
  el.classList.add(s.side);
  el.dataset.id = s.id;
  const f = fieldsOf(el);
  f.label.textContent = s.label;
  tiles[s.id] = { el, f };
}
/** Sitzplan: welche Seite oben/unten sitzt und wer links/rechts */
const seating = () => (cfg.seat.proBottom
  ? { top: cfg.seat.con, bottom: cfg.seat.pro }
  : { top: cfg.seat.pro, bottom: cfg.seat.con });
function placeTiles() {
  const { top, bottom } = seating();
  $('rowTop').replaceChildren(...top.map(id => tiles[id].el));
  $('rowBottom').replaceChildren(...bottom.map(id => tiles[id].el));
}
placeTiles();
$('ver').textContent = VERSION;

/* ---------- Anzeige ---------- */
let running = false;

function render() {
  const r = round(), sw = r === 'sw', free = isFree(r), act = speaker(S.active);

  document.body.classList.toggle('flip', !!cfg.flip);
  $('app').className = [act ? act.side : 'none', free && 'free', sw && 'sw'].filter(Boolean).join(' ');
  $('dlg').classList.toggle('sw', sw);
  $('dlg').classList.toggle('flip', !!cfg.flip);
  document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-selected', +b.dataset.round === S.phase));
  $('go').textContent = running ? 'Pause' : 'Start';
  $('next').setAttribute('aria-label', free ? 'Niemand spricht' : 'Nächste Person');
  $('reset').textContent = sw ? 'Stoppuhr zurücksetzen' : 'Runde zurücksetzen';
  $('resetMid').setAttribute('aria-label', sw ? 'Stoppuhr zurücksetzen' : 'Runde zurücksetzen');

  // Hauptzeit (oben gespiegelt und unten)
  const mainLeft = mainLimit() - S.main, left = roundLeft();
  const leftCls = left <= 0 ? 'num over' : (cfg.w > 0 && left <= cfg.w * 1000 && (act || r === 'fa') ? 'num warn' : 'num');
  const u = S.used[r];
  const P = u.p1 + u.p2, C = u.c1 + u.c2, pp = P + C ? pct(P, P + C) : 50;
  for (const f of clocks) {
    f.main.textContent = sw ? up(S.swMain) : down(mainLeft);
    f.main.classList.toggle('over', !sw && mainLeft < 0);
    f.round.textContent = sw ? 'Stoppuhr' : ROUNDS[S.phase].name;
    f.who.textContent = act ? act.label : (free ? 'niemand' : '–');
    f.left.textContent = sw ? '' : down(left);
    f.left.className = leftCls;
    f.pro.textContent = `Pro ${up(P)} · ${pp} %`;
    f.con.textContent = `Contra ${up(C)} · ${100 - pp} %`;
    f.proBar.style.width = pp + '%';
    f.conBar.style.width = 100 - pp + '%';
  }

  // Personen
  const sum = Math.max(1, P + C);
  for (const s of SPEAKERS) {
    const { el, f } = tiles[s.id], ms = u[s.id], on = running && S.active === s.id;
    el.setAttribute('aria-pressed', on);
    f.state.textContent = on ? '❚❚ läuft' : '▶ Start';
    f.name.textContent = cfg.names[s.id] || ' ';
    f.total.textContent = sw ? '' : 'gesamt ' + up(totalOf(s.id));
    if (free) {
      f.time.textContent = up(ms);
      f.time.className = 'v num';
      f.bar.style.width = ms / sum * 100 + '%';
      f.info.textContent = pct(ms, sum) + ' % der Redezeit';
    } else {
      const rest = limit(r) - ms;
      f.time.textContent = down(rest);
      f.time.className = 'v num' + (rest < 0 ? ' over' : (cfg.w > 0 && ms > 0 && rest <= cfg.w * 1000 ? ' warn' : ''));
      f.bar.style.width = Math.min(100, ms / limit(r) * 100) + '%';
      f.info.textContent = ms === 0 ? 'noch nicht gesprochen' : rest < 0 ? 'überzogen' : 'gesprochen ' + up(ms);
    }
  }
}

/* ---------- Uhr ---------- */
let last = 0;
function tick(now) {
  if (!running) return;
  const dt = now - last; last = now;
  const r = round();
  if (r === 'sw') S.swMain += dt;
  else { S.main += dt; if (r === 'fa') S.faTotal += dt; }
  if (S.active) S.used[r][S.active] += dt;
  hooks.tick(now, dt);
  checkBells();
  render();
  requestAnimationFrame(tick);
}
setInterval(() => { if (running) save(); }, 1000);

/* ---------- Aktionen ---------- */
function start() {
  if (running || (!isFree() && !S.active)) return;
  unlockAudio();
  running = true; last = performance.now();
  keepAwake(true);
  hooks.start();
  requestAnimationFrame(tick);
  render();
}
function stop() { running = false; if (!hooks.busy()) keepAwake(false); save(); render(); }
const toggle = () => (running ? stop() : start());

/** Kachel antippen: diese Person läuft. Nochmal antippen: Pause. */
function tapTile(id) {
  if (S.active === id && running) return stop();
  S.active = id; save();
  running ? render() : start();
}

/** ⏭︎: in Eröffnung/Schluss nächste Person (danach nächste Runde), sonst „niemand spricht“ */
function next() {
  if (isFree()) { S.active = null; save(); return render(); }
  stop();
  const i = ORDER.indexOf(S.active);
  if (i < 0) S.active = ORDER[0];
  else if (i < ORDER.length - 1) S.active = ORDER[i + 1];
  else if (S.phase < ROUNDS.length - 1) { S.phase++; S.active = isFree() ? null : ORDER[0]; }
  save(); render();
}

function setRound(i) {
  stop();
  S.phase = i;
  const r = round();
  S.active = isFree() ? null : (ORDER.find(id => S.used[r][id] < limit(r)) || ORDER[0]);
  save(); render();
}

function resetRound() {
  stop();
  const r = round();
  if (r === 'sw') S.swMain = 0;
  else {
    S.main = Math.max(0, S.main - (r === 'fa' ? S.faTotal : ORDER.reduce((a, id) => a + S.used[r][id], 0)));
    if (r === 'fa') S.faTotal = 0;
    for (const t of Object.keys(S.fired)) if (t.startsWith(r)) delete S.fired[t];
  }
  S.used[r] = zero();
  S.active = isFree() ? null : ORDER[0];
  save(); render();
}
function resetAll() { stop(); S = freshState(); save(); render(); }

/* ---------- Bedienung ---------- */
$('tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setRound(+b.dataset.round); });
for (const row of ['rowTop', 'rowBottom']) $(row).addEventListener('click', e => { const t = e.target.closest('.sp'); if (t) tapTile(t.dataset.id); });
$('go').addEventListener('click', toggle);
$('next').addEventListener('click', next);
$('gear').addEventListener('click', () => { stop(); $('dlg').showModal(); });
$('close').addEventListener('click', () => $('dlg').close());
$('reset').addEventListener('click', () => { resetRound(); $('dlg').close(); });
$('resetMid').addEventListener('click', resetRound);
$('all').addEventListener('click', () => { resetAll(); $('dlg').close(); });

document.addEventListener('keydown', e => {
  if ($('dlg').open || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.code === 'Space') { e.preventDefault(); toggle(); }
  else if (e.key === 'Enter' || e.key === 'ArrowRight') { e.preventDefault(); next(); }
  else { const s = SPEAKERS.find(s => s.key === e.key); if (s) tapTile(s.id); }
});
document.addEventListener('visibilitychange', () => { if (running && document.visibilityState === 'visible') keepAwake(true); });

/* ---------- Einstellungen ---------- */
// Reiter
$('dlg').querySelector('.dtabs').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  for (const t of $('dlg').querySelectorAll('.dtabs button')) t.setAttribute('aria-selected', t === b);
  for (const p of $('dlg').querySelectorAll('.pane')) p.hidden = p.id !== 'pane-' + b.dataset.pane;
});

// Sitzplan: eine Karte je Person mit Namensfeld
const seatCards = {};
for (const s of SPEAKERS) {
  const card = document.createElement('label');
  card.className = 'seat ' + s.side;
  const b = document.createElement('b'); b.textContent = s.label;
  const input = document.createElement('input');
  Object.assign(input, { type: 'text', id: 'n_' + s.id, placeholder: 'Name', autocomplete: 'off' });
  card.append(b, input);
  seatCards[s.id] = card;
}
function renderPlan() {
  const { top, bottom } = seating();
  $('planTop').querySelector('.seats').replaceChildren(...top.map(id => seatCards[id]));
  $('planBottom').querySelector('.seats').replaceChildren(...bottom.map(id => seatCards[id]));
}
function changeSeats(fn) { fn(); save(); placeTiles(); renderPlan(); }
for (const b of document.querySelectorAll('.plan .swap')) {
  b.addEventListener('click', () => changeSeats(() => {
    const side = seating()[b.dataset.pos] === cfg.seat.pro ? 'pro' : 'con';
    cfg.seat[side] = [...cfg.seat[side]].reverse();
  }));
}
$('sides').addEventListener('click', () => changeSeats(() => { cfg.seat.proBottom = !cfg.seat.proBottom; }));
renderPlan();

for (const s of SPEAKERS) {
  const input = $('n_' + s.id);
  input.value = cfg.names[s.id];
  input.addEventListener('input', () => { cfg.names[s.id] = input.value.trim(); save(); render(); });
}
for (const k of ['er', 'fa', 'sr', 'w']) {
  const input = $('d_' + k);
  input.value = cfg[k];
  input.addEventListener('change', () => {
    const v = Number(input.value);
    if (input.value !== '' && Number.isFinite(v) && v >= 0) { cfg[k] = v; save(); render(); }
    else input.value = cfg[k];
  });
}
for (const radio of document.querySelectorAll('input[name=mode]')) {
  radio.checked = radio.value === cfg.mode;
  radio.addEventListener('change', () => {
    stop();
    cfg.mode = radio.value;
    S.active = isFree() ? null : (S.active || ORDER[0]);
    save(); render();
  });
}
$('snd').checked = cfg.snd;
$('snd').addEventListener('change', () => { cfg.snd = $('snd').checked; save(); if (cfg.snd) bell(1); });
/* Hell / Dunkel / Auto (Auto folgt der Einstellung des iPads) */
let themeSet = false;
function applyTheme() {
  const root = document.documentElement;
  if (cfg.theme === 'light' || cfg.theme === 'dark') { root.dataset.theme = cfg.theme; themeSet = true; }
  else if (themeSet) { delete root.dataset.theme; themeSet = false; }
  const dark = cfg.theme === 'dark' || (cfg.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name=theme-color]').content = dark ? '#0f1420' : '#eef0f5';
}
for (const radio of document.querySelectorAll('input[name=theme]')) {
  radio.checked = radio.value === cfg.theme;
  radio.addEventListener('change', () => { cfg.theme = radio.value; save(); applyTheme(); });
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
applyTheme();
$('flp').checked = cfg.flip;
$('flp').addEventListener('change', () => { cfg.flip = $('flp').checked; save(); render(); });

/* ---------- Schnittstelle für js/automatik.js ---------- */
const hooks = { tick() {}, start() {}, busy: () => false };
window.Stoppuhr = {
  hooks, SPEAKERS, ROUNDS, up, keepAwake,
  get state() { return S; },
  get names() { return cfg.names; },
  get running() { return running; },
  round, stop,
};

/* ---------- Offline-Fähigkeit ---------- */
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

render();
}
