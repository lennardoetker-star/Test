// Wikirace – Lobby-Server (Express + Socket.io)
// Die Artikel lädt jeder Browser selbst direkt von Wikipedia; der Server
// verwaltet nur Lobbys, Klicks, Zeiten und die Rangliste.

const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { Server } = require('socket.io');

const PORT = process.env.PORT || 3000;
const COUNTDOWN_MS = 3000;
const LOBBY_IDLE_REMOVE_MS = 60 * 1000;    // getrennte Spieler in der Lobby nach 60 s entfernen
const ROOM_EMPTY_DELETE_MS = 10 * 60 * 1000; // leere Räume nach 10 min löschen
const MAX_PLAYERS = 20;

const app = express();
app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', (_req, res) => res.send('ok'));
const server = http.createServer(app);
const io = new Server(server);

/** @type {Map<string, any>} */
const rooms = new Map();

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = Array.from({ length: 4 }, () => chars[crypto.randomInt(chars.length)]).join('');
  } while (rooms.has(code));
  return code;
}

const norm = (t) => String(t || '').replace(/_/g, ' ').trim().toLowerCase();
const cleanName = (n) => String(n || '').replace(/\s+/g, ' ').trim().slice(0, 20) || 'Spieler';

function newPlayer(id, name) {
  return {
    id, name: cleanName(name), socketId: null, connected: true, lastSeen: Date.now(),
    clicks: 0, path: [], current: null, finished: false, gaveUp: false, time: null,
  };
}

function resetRound(p, start) {
  p.clicks = 0; p.path = [start]; p.current = start;
  p.finished = false; p.gaveUp = false; p.time = null;
}

function ranking(room) {
  const ps = [...room.players.values()];
  const done = ps.filter((p) => p.finished);
  const rest = ps.filter((p) => !p.finished);
  if (room.settings.mode === 'clicks') done.sort((a, b) => a.clicks - b.clicks || a.time - b.time);
  else done.sort((a, b) => a.time - b.time || a.clicks - b.clicks);
  rest.sort((a, b) => a.clicks - b.clicks);
  return [...done, ...rest].map((p) => p.id);
}

function publicState(room) {
  const playing = room.status === 'playing';
  return {
    code: room.code,
    hostId: room.hostId,
    status: room.status,
    settings: room.settings,
    startedAt: room.startedAt,
    endsAt: room.endsAt,
    serverNow: Date.now(),
    round: room.round,
    ranking: room.status === 'results' ? ranking(room) : null,
    players: [...room.players.values()].map((p) => ({
      id: p.id, name: p.name, connected: p.connected,
      clicks: p.clicks, finished: p.finished, gaveUp: p.gaveUp, time: p.time,
      // Während des Spiels keine Wege der anderen verraten
      path: playing ? null : p.path,
      current: playing ? null : p.current,
    })),
  };
}

function broadcast(room) {
  // Jeder Spieler bekommt zusätzlich seinen eigenen Weg (für Wiederverbinden)
  for (const p of room.players.values()) {
    if (!p.socketId) continue;
    io.to(p.socketId).emit('state', { ...publicState(room), me: { id: p.id, path: p.path, current: p.current } });
  }
}

function endRound(room) {
  if (room.status !== 'playing') return;
  clearTimeout(room.timer);
  room.status = 'results';
  broadcast(room);
}

function checkRoundEnd(room) {
  if (room.status !== 'playing') return;
  const active = [...room.players.values()].filter((p) => p.connected);
  if (active.length && active.every((p) => p.finished || p.gaveUp)) endRound(room);
}

function ensureHost(room) {
  const host = room.players.get(room.hostId);
  if (host && host.connected) return;
  const next = [...room.players.values()].find((p) => p.connected);
  if (next) room.hostId = next.id;
}

function removePlayer(room, playerId) {
  room.players.delete(playerId);
  if (room.players.size === 0) {
    clearTimeout(room.timer);
    rooms.delete(room.code);
    return;
  }
  ensureHost(room);
  checkRoundEnd(room);
  broadcast(room);
}

io.on('connection', (socket) => {
  let room = null;
  let player = null;

  const fail = (msg) => socket.emit('error_msg', msg);
  const isHost = () => room && player && room.hostId === player.id;

  function attach(r, p) {
    room = r; player = p;
    p.socketId = socket.id; p.connected = true; p.lastSeen = Date.now();
    clearTimeout(r.deleteTimer);
    socket.join(r.code);
    ensureHost(r);
    broadcast(r);
  }

  socket.on('create_room', ({ name, playerId } = {}) => {
    if (room) return;
    const code = makeCode();
    const id = typeof playerId === 'string' && playerId.length <= 64 ? playerId : crypto.randomUUID();
    const r = {
      code, hostId: id, status: 'lobby', round: 0,
      settings: { mode: 'speed', timeLimit: 10, lang: 'de', start: null, target: null },
      players: new Map(), startedAt: null, endsAt: null, timer: null, deleteTimer: null,
    };
    rooms.set(code, r);
    const p = newPlayer(id, name);
    r.players.set(id, p);
    attach(r, p);
  });

  socket.on('join_room', ({ code, name, playerId } = {}) => {
    if (room) return;
    const r = rooms.get(String(code || '').toUpperCase().trim());
    if (!r) return fail('Lobby nicht gefunden.');
    const id = typeof playerId === 'string' && playerId.length <= 64 ? playerId : crypto.randomUUID();
    let p = r.players.get(id);
    if (p) {
      if (name) p.name = cleanName(name);
      if (p.socketId && p.socketId !== socket.id) io.sockets.sockets.get(p.socketId)?.disconnect(true);
    } else {
      if (r.players.size >= MAX_PLAYERS) return fail('Die Lobby ist voll.');
      p = newPlayer(id, name);
      if (r.status !== 'lobby') {
        // Spätes Beitreten: als "aufgegeben" für diese Runde, spielt ab der nächsten mit
        p.gaveUp = true;
      }
      r.players.set(id, p);
    }
    attach(r, p);
  });

  socket.on('rename', (name) => {
    if (!player) return;
    player.name = cleanName(name);
    broadcast(room);
  });

  socket.on('update_settings', (s = {}) => {
    if (!isHost() || room.status === 'playing') return;
    const set = room.settings;
    if (['speed', 'clicks'].includes(s.mode)) set.mode = s.mode;
    if ([3, 5, 10, 15, 20, 30].includes(Number(s.timeLimit))) set.timeLimit = Number(s.timeLimit);
    if (['de', 'en'].includes(s.lang) && s.lang !== set.lang) {
      set.lang = s.lang; set.start = null; set.target = null;
    }
    if ('start' in s) set.start = s.start ? String(s.start).slice(0, 256) : null;
    if ('target' in s) set.target = s.target ? String(s.target).slice(0, 256) : null;
    broadcast(room);
  });

  socket.on('start_game', () => {
    if (!isHost() || room.status === 'playing') return;
    const { start, target, timeLimit } = room.settings;
    if (!start || !target) return fail('Start- und Zielartikel festlegen.');
    if (norm(start) === norm(target)) return fail('Start und Ziel müssen verschieden sein.');
    for (const [id, p] of room.players) {
      if (!p.connected) room.players.delete(id);
      else resetRound(p, start);
    }
    room.round += 1;
    room.status = 'playing';
    room.startedAt = Date.now() + COUNTDOWN_MS;
    room.endsAt = room.startedAt + timeLimit * 60 * 1000;
    clearTimeout(room.timer);
    const r = room;
    room.timer = setTimeout(() => endRound(r), room.endsAt - Date.now() + 250);
    broadcast(room);
  });

  socket.on('navigate', ({ title, round } = {}) => {
    if (!room || !player || room.status !== 'playing' || round !== room.round) return;
    if (player.finished || player.gaveUp) return;
    const now = Date.now();
    if (now < room.startedAt || now > room.endsAt + 1000) return;
    title = String(title || '').slice(0, 256);
    if (!title || norm(title) === norm(player.current)) return;
    player.clicks += 1;
    player.path.push(title);
    player.current = title;
    if (norm(title) === norm(room.settings.target)) {
      player.finished = true;
      player.time = now - room.startedAt;
    }
    broadcast(room);
    checkRoundEnd(room);
  });

  socket.on('give_up', () => {
    if (!room || room.status !== 'playing' || player.finished) return;
    player.gaveUp = true;
    broadcast(room);
    checkRoundEnd(room);
  });

  socket.on('end_round', () => { if (isHost()) endRound(room); });

  socket.on('back_to_lobby', () => {
    if (!isHost() || room.status !== 'results') return;
    room.status = 'lobby';
    broadcast(room);
  });

  socket.on('kick', (id) => {
    if (!isHost() || id === player.id || !room.players.has(id)) return;
    const p = room.players.get(id);
    if (p.socketId) io.to(p.socketId).emit('kicked');
    removePlayer(room, id);
  });

  socket.on('leave', () => {
    if (!room) return;
    const r = room, id = player.id;
    socket.leave(r.code);
    room = null; player = null;
    removePlayer(r, id);
  });

  socket.on('disconnect', () => {
    if (!room || !player || player.socketId !== socket.id) return;
    const r = room, p = player;
    p.connected = false; p.socketId = null; p.lastSeen = Date.now();
    ensureHost(r);
    broadcast(r);
    checkRoundEnd(r);
    if ([...r.players.values()].every((x) => !x.connected)) {
      r.deleteTimer = setTimeout(() => {
        if ([...r.players.values()].every((x) => !x.connected)) { clearTimeout(r.timer); rooms.delete(r.code); }
      }, ROOM_EMPTY_DELETE_MS);
    }
  });
});

// Getrennte Spieler in der Lobby nach einer Weile aufräumen
setInterval(() => {
  const now = Date.now();
  for (const r of rooms.values()) {
    if (r.status !== 'lobby') continue;
    for (const p of [...r.players.values()]) {
      if (!p.connected && now - p.lastSeen > LOBBY_IDLE_REMOVE_MS && rooms.has(r.code)) removePlayer(r, p.id);
    }
  }
}, 15000);

server.listen(PORT, () => console.log(`Wikirace läuft auf http://localhost:${PORT}`));
