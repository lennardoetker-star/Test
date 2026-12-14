/* Automatik: Aufnahme während der Debatte, Transkript mit Gemini, Zuordnung zu den Personen über die Stoppuhr-Zeiten */
'use strict';
{
const app = window.Stoppuhr;
const $ = id => document.getElementById(id);
const KEY_STORE = 'jd-stoppuhr-ki';
const VOKABEL_KEY_STORE = 'vokabel-karteikasten-ki';   // Schlüssel der Vokabel-App auf derselben Website mitbenutzen
const MODELS = ['gemini-flash-latest', 'gemini-3.6-flash', 'gemini-3.5-flash'];
const ROUND_NAMES = { er: 'Eröffnung', fa: 'Freie Aussprache', sr: 'Schluss', sw: 'Stoppuhr' };

/* ---------- Einstellungen ---------- */
let ki = { auto: false, key: '' };
try { ki = { ...ki, ...JSON.parse(localStorage.getItem(KEY_STORE) || '{}') }; } catch (e) {}
if (!ki.key) { try { ki.key = (JSON.parse(localStorage.getItem(VOKABEL_KEY_STORE) || '{}').key || '').trim(); } catch (e) {} }
const saveKi = () => { try { localStorage.setItem(KEY_STORE, JSON.stringify(ki)); } catch (e) {} };

$('auto').checked = ki.auto;
$('auto').addEventListener('change', () => { ki.auto = $('auto').checked; saveKi(); paint(); });
$('gkey').value = ki.key;
$('gkey').addEventListener('change', () => { ki.key = $('gkey').value.trim(); saveKi(); });

/* ---------- Speicher für die letzte Aufnahme (IndexedDB) ---------- */
function idb(mode, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('jd-stoppuhr', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('kv');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('kv', mode);
      const req = fn(tx.objectStore('kv'));
      tx.oncomplete = () => resolve(req && req.result);
      tx.onerror = () => reject(tx.error);
    };
  });
}
const loadLast = () => idb('readonly', s => s.get('last')).catch(() => null);
const storeLast = v => idb('readwrite', s => s.put(v, 'last')).catch(() => {});

/* ---------- Aufnahme ---------- */
let rec = null;      // { mr, chunks, t0, segs, stream, mime, date }
let last = null;     // letzte fertige Aufnahme inkl. Transkript

function pickMime() {
  const list = ['audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/webm'];
  return window.MediaRecorder && MediaRecorder.isTypeSupported ? list.find(m => MediaRecorder.isTypeSupported(m)) || '' : '';
}

async function startRec() {
  if (rec) return;
  if (!navigator.mediaDevices || !window.MediaRecorder) return showError('Dieser Browser kann keine Aufnahmen machen.');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
  } catch (e) {
    return showError('Kein Zugriff aufs Mikrofon. Erlaube es in Safari (aA → Website-Einstellungen → Mikrofon) und versuch es nochmal.');
  }
  const mime = pickMime();
  const mr = new MediaRecorder(stream, { ...(mime && { mimeType: mime }), audioBitsPerSecond: 32000 });
  const r = { mr, stream, chunks: [], segs: [], t0: performance.now(), mime: mr.mimeType || mime || 'audio/mp4', date: Date.now() };
  mr.ondataavailable = e => { if (e.data && e.data.size) r.chunks.push(e.data); };
  rec = r;
  mr.start(1000);
  app.keepAwake(true);
  paint();
}

function stopRec() {
  if (!rec) return;
  const r = rec;
  r.mr.onstop = async () => {
    r.stream.getTracks().forEach(t => t.stop());
    const blob = new Blob(r.chunks, { type: r.mime.split(';')[0] });
    last = { blob, mime: r.mime.split(';')[0], segs: r.segs, date: r.date, dur: (performance.now() - r.t0) / 1000, names: { ...app.names }, items: null };
    await storeLast(last);
    openTx();
    transcribe();
  };
  r.mr.stop();
  rec = null;
  if (!app.running) app.keepAwake(false);
  paint();
}

/** Zeitliste mitschreiben: wer wann (Sekunden seit Aufnahmebeginn) das Wort hatte */
function logTick(now, dt) {
  const S = app.state;
  if (!rec || !S.active) return;
  const t = (now - rec.t0) / 1000, r = app.round(), seg = rec.segs[rec.segs.length - 1];
  if (seg && seg.id === S.active && seg.round === r && t - seg.end < 0.5) seg.end = t;
  else rec.segs.push({ id: S.active, round: r, start: Math.max(0, t - dt / 1000), end: t });
}

app.hooks.tick = logTick;
app.hooks.start = () => { if (ki.auto && !rec) startRec(); };
app.hooks.busy = () => !!rec;

/* ---------- Knopf in der Mitte ---------- */
const recBtn = $('rec');
function paint() {
  recBtn.hidden = !ki.auto && !rec;
  recBtn.classList.toggle('on', !!rec);
  recBtn.textContent = rec ? '■ ' + app.up(performance.now() - rec.t0) : '● Aufnahme';
  recBtn.setAttribute('aria-label', rec ? 'Aufnahme beenden und Transkript erstellen' : 'Aufnahme starten');
}
setInterval(() => { if (rec) paint(); }, 500);
recBtn.addEventListener('click', () => (rec ? stopRec() : startRec()));
paint();

/* ---------- Gemini ---------- */
const blobToBase64 = blob => new Promise((resolve, reject) => {
  const fr = new FileReader();
  fr.onload = () => resolve(String(fr.result).split(',')[1]);
  fr.onerror = () => reject(fr.error);
  fr.readAsDataURL(blob);
});
const fmt = s => app.up(Math.max(0, s) * 1000);
const label = id => { const s = app.SPEAKERS.find(x => x.id === id); return s ? s.label : ''; };

function prompt(segs) {
  const list = segs.map(s => `${fmt(s.start)}–${fmt(s.end)} (Sekunde ${s.start.toFixed(1)}–${s.end.toFixed(1)}) ${label(s.id)}, ${ROUND_NAMES[s.round]}`).join('\n');
  return `Das ist eine Tonaufnahme einer Schuldebatte auf Deutsch (Format „Jugend debattiert“) mit vier Personen: Pro 1, Pro 2, Contra 1, Contra 2.
Transkribiere alles, was gesagt wird, wörtlich und vollständig, mit korrekter Rechtschreibung und Zeichensetzung. Füllwörter wie „äh“ weglassen.
Teile das Transkript in kurze Abschnitte (ein bis drei Sätze, höchstens etwa 20 Sekunden). Gib zu jedem Abschnitt Start und Ende in Sekunden ab Beginn der Aufnahme an.
Laut Stoppuhr hatte in diesen Zeiträumen jeweils diese Person das Wort (mm:ss ab Beginn der Aufnahme):
${list || '(keine Angaben)'}
Beginne an jedem dieser Sprecherwechsel einen neuen Abschnitt. Wenn niemand spricht, gib keinen Abschnitt aus.`;
}

const SCHEMA = {
  type: 'ARRAY',
  items: { type: 'OBJECT', properties: { start: { type: 'NUMBER' }, end: { type: 'NUMBER' }, text: { type: 'STRING' } }, required: ['start', 'end', 'text'] },
};

async function askGemini(model, parts) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 300000);
  let res;
  try {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(ki.key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: SCHEMA, maxOutputTokens: 65536 },
      }),
      signal: ctrl.signal,
    });
  } catch (e) {
    throw Object.assign(new Error(e.name === 'AbortError' ? 'Gemini hat zu lange gebraucht.' : 'Gemini ist nicht erreichbar. Prüfe die Internetverbindung.'), { next: false });
  } finally { clearTimeout(timer); }
  let j = null; try { j = await res.json(); } catch (e) {}
  if (!res.ok) {
    const m = (j && j.error && j.error.message) || '';
    if (res.status === 401 || /api key/i.test(m)) throw new Error('Der Gemini-API-Schlüssel ist ungültig. Prüfe ihn unter ⚙︎.');
    if (res.status === 404 || (res.status === 429 && /limit:\s*0\b/i.test(m))) throw Object.assign(new Error(`Modell ${model} nicht verfügbar.`), { next: true });
    if (res.status === 429) throw new Error('Das kostenlose Gemini-Limit ist gerade erreicht. Warte eine Minute und tippe auf „Neu erstellen“.');
    if (res.status >= 500) throw Object.assign(new Error('Gemini ist gerade überlastet. Tippe gleich auf „Neu erstellen“.'), { next: true });
    if (res.status === 413 || /too large|exceeds/i.test(m)) throw new Error('Die Aufnahme ist zu lang für Gemini (höchstens etwa 60 Minuten).');
    throw new Error(`Gemini hat die Anfrage abgelehnt (${res.status}). ${m}`.trim());
  }
  const cand = j && j.candidates && j.candidates[0];
  const txt = ((cand && cand.content && cand.content.parts) || []).filter(p => !p.thought).map(p => p.text || '').join('').trim();
  if (!txt) throw Object.assign(new Error('Gemini hat eine leere Antwort geschickt.'), { next: true });
  try { return JSON.parse(txt.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '')); }
  catch (e) { throw Object.assign(new Error('Die Antwort von Gemini war unvollständig.'), { next: true }); }
}

let working = false;
async function transcribe() {
  if (!last || working) return;
  if (!ki.key) return status('Für das Transkript fehlt der Gemini-API-Schlüssel. Trag ihn unter ⚙︎ ein und tippe dann auf „Neu erstellen“.', true);
  working = true;
  const t0 = Date.now();
  const tick = setInterval(() => status(`Gemini hört sich die Aufnahme an … ${app.up(Date.now() - t0)}`), 1000);
  status('Gemini hört sich die Aufnahme an …');
  try {
    const data = await blobToBase64(last.blob);
    const parts = [{ inline_data: { mime_type: last.mime, data } }, { text: prompt(last.segs) }];
    let items = null, err = null;
    for (const m of MODELS) {
      try { items = await askGemini(m, parts); break; }
      catch (e) { err = e; if (!e.next) break; }
    }
    if (!items) throw err;
    last.items = items.filter(x => x && x.text && Number.isFinite(+x.start))
      .map(x => ({ start: +x.start, end: Math.max(+x.start, +x.end || +x.start), text: String(x.text).trim() }))
      .sort((a, b) => a.start - b.start);
    await storeLast(last);
    status('');
  } catch (e) {
    status(e.message || 'Das Transkript konnte nicht erstellt werden.', true);
  } finally {
    clearInterval(tick);
    working = false;
    renderTx();
  }
}

/* ---------- Zuordnung zu den Personen ---------- */
/** Die Person, deren Stoppuhr-Zeit sich am meisten mit dem Abschnitt überschneidet (sonst die nächste innerhalb von 3 s) */
function segFor(item, segs) {
  let best = null, most = 0, near = null, gap = 3;
  for (const s of segs) {
    const overlap = Math.min(item.end, s.end) - Math.max(item.start, s.start);
    if (overlap > most) { most = overlap; best = s; }
    const d = Math.max(s.start - item.end, item.start - s.end, 0);
    if (d < gap) { gap = d; near = s; }
  }
  return best || near;
}

/** Aufeinanderfolgende Abschnitte derselben Person zu Blöcken zusammenfassen */
function blocks() {
  const out = [];
  for (const it of last.items || []) {
    const s = segFor(it, last.segs);
    const id = s ? s.id : null, round = s ? s.round : null;
    const b = out[out.length - 1];
    if (b && b.id === id && b.round === round) { b.end = it.end; b.text.push(it.text); }
    else out.push({ id, round, start: it.start, end: it.end, text: [it.text] });
  }
  return out;
}

const who = id => { if (!id) return 'Nicht zugeordnet'; const n = last.names && last.names[id]; return label(id) + (n ? ' · ' + n : ''); };
const side = id => (id ? (id[0] === 'p' ? 'pro' : 'con') : '');

/* ---------- Anzeige ---------- */
function status(msg, err) { $('txStatus').textContent = msg; $('txStatus').classList.toggle('err', !!err); }

function renderTx() {
  const has = !!last;
  ['txCopy', 'txSave'].forEach(id => { $(id).disabled = !(has && last.items && last.items.length); });
  $('txAudio').disabled = !has;
  $('txRun').disabled = !has || working;
  if (!has) { $('txMeta').textContent = ''; $('txSum').replaceChildren(); $('txList').replaceChildren(); return status('Noch keine Aufnahme vorhanden.'); }
  $('txMeta').textContent = new Date(last.date).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) + ' · Aufnahme ' + fmt(last.dur);

  // Redezeiten laut Stoppuhr während der Aufnahme
  $('txSum').replaceChildren(...app.SPEAKERS.map(s => {
    const sec = last.segs.filter(x => x.id === s.id).reduce((a, x) => a + x.end - x.start, 0);
    const d = document.createElement('div'); d.className = s.side;
    const b = document.createElement('b'); b.textContent = fmt(sec);
    d.append(b, who(s.id));
    return d;
  }));

  $('txList').replaceChildren(...blocks().map(b => {
    const el = document.createElement('article'); el.className = 'blk ' + side(b.id);
    const h = document.createElement('h3'); h.textContent = who(b.id) + ' ';
    const meta = document.createElement('span'); meta.textContent = `${b.round ? ROUND_NAMES[b.round] + ' · ' : ''}${fmt(b.start)}–${fmt(b.end)}`;
    h.append(meta);
    const p = document.createElement('p'); p.textContent = b.text.join(' ');
    el.append(h, p);
    return el;
  }));
}

function plainText() {
  const head = `Jugend debattiert – Transkript vom ${new Date(last.date).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })}\n`;
  const times = app.SPEAKERS.map(s => `${who(s.id)}: ${fmt(last.segs.filter(x => x.id === s.id).reduce((a, x) => a + x.end - x.start, 0))}`).join('\n');
  const body = blocks().map(b => `[${fmt(b.start)}–${fmt(b.end)}] ${who(b.id)}${b.round ? ' – ' + ROUND_NAMES[b.round] : ''}\n${b.text.join(' ')}`).join('\n\n');
  return `${head}\nRedezeiten laut Stoppuhr:\n${times}\n\n${body}\n`;
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
const stamp = () => new Date(last.date).toISOString().slice(0, 16).replace(/[T:]/g, '-');

async function openTx() {
  if (!last) last = await loadLast();
  renderTx();
  if (!$('tx').open) { if ($('dlg').open) $('dlg').close(); $('tx').showModal(); }
}

$('openTx').addEventListener('click', openTx);
$('txClose').addEventListener('click', () => $('tx').close());
$('txRun').addEventListener('click', transcribe);
$('txCopy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(plainText()); status('Kopiert.'); } catch (e) { status('Kopieren ist hier nicht erlaubt. Nutze „Als Text speichern“.', true); }
});
$('txSave').addEventListener('click', () => download(new Blob([plainText()], { type: 'text/plain;charset=utf-8' }), `debatte-${stamp()}.txt`));
$('txAudio').addEventListener('click', () => download(last.blob, `debatte-${stamp()}.${/mp4|aac/.test(last.mime) ? 'm4a' : /ogg/.test(last.mime) ? 'ogg' : 'webm'}`));

// Beim Schließen der App eine laufende Aufnahme nicht stillschweigend verlieren
window.addEventListener('beforeunload', e => { if (rec) { e.preventDefault(); e.returnValue = ''; } });
}
