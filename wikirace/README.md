# Wikirace

Wikipedia-Rennen mit Freunden: Alle starten im selben Artikel und müssen nur über Links den Zielartikel erreichen.

## Funktionen
- **Lobbys** mit 4-stelligem Code oder Einladungslink (`?room=CODE`), bis zu 20 Spieler
- **Modi:** ⏱ *Auf Zeit* (schnellster gewinnt) und 🖱 *Wenigste Klicks* (Gleichstand → Zeit)
- **Zeitlimit** 3 / 5 / 10 / 15 / 30 Minuten
- Deutsche oder englische Wikipedia
- Start/Ziel: selbst eingeben (mit Vorschlägen), zufällig aus bekannten Artikeln oder komplett zufällig
- Live-Rangliste, Countdown, „Zurück“ (zählt als Klick), Aufgeben, Ergebnis mit dem Weg jedes Spielers
- Wiederverbinden nach Neuladen, Host-Übergabe wenn der Host geht, Spieler entfernen
- Läuft am Handy und am PC, Dark Mode

## Lokal starten
```bash
cd wikirace
npm install
npm start        # http://localhost:3000
```
Freunde im selben WLAN öffnen `http://<deine-IP>:3000`.

## Online stellen (kostenlos, z. B. Render.com)
GitHub Pages reicht hier **nicht**, weil die Lobbys einen laufenden Server brauchen.
1. Auf https://render.com mit GitHub anmelden → **New → Web Service** → dieses Repository wählen
2. *Root Directory:* `wikirace`, *Build Command:* `npm install`, *Start Command:* `npm start`, Plan *Free*
3. Nach dem Deploy die angezeigte `https://….onrender.com`-Adresse an Freunde schicken

Hinweis Free-Plan: Der Server schläft nach ~15 min ohne Besucher ein; der erste Aufruf dauert dann ~30–60 s.
Railway, Fly.io oder ein eigener kleiner VPS funktionieren genauso.

## Aufbau
- `server.js` – Express + Socket.io: Lobbys, Einstellungen, Klicks zählen, Zeit messen, Rangliste
- `public/` – Oberfläche; jeder Browser lädt die Artikel selbst direkt über die Wikipedia-API
