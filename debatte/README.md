# Jugend debattiert · Stoppuhr

Web-App zum Zeitnehmen bei Debatten nach dem Format von *Jugend debattiert*, gemacht fürs iPad, das flach zwischen beiden Seiten liegt.

![Symbol](icons/icon-192.png)

## Funktionen

- **Tisch-Ansicht:** Pro unten, Contra oben um 180° gedreht, damit beide Seiten ihre Zeiten lesen können. Die Hauptzeit steht in der Mitte zweimal (für jede Seite einmal), dazwischen die Steuerleiste.
- **Vier Personen:** Pro 1, Pro 2, Contra 1, Contra 2 mit eigener Kachel.
  Kachel antippen → die Zeit dieser Person läuft · nochmal antippen → Pause · andere Kachel → Wechsel.
- **Modus „Debatte mit Runden“**
  - Eröffnung: 2:00 je Person (Reihenfolge Pro 1, Contra 1, Pro 2, Contra 2)
  - Freie Aussprache: 12:00 gesamt, Redeanteile je Person und Balken Pro gegen Contra
  - Schluss: 1:00 je Person
  - Hauptzeit = Summe aller Runden (Standard 24:00)
  - Glocke: 1× bei der Vorwarnung (Standard 15 s vor Ende), 2× bei Zeitende; Überziehung wird rot mit „+“ angezeigt
- **Modus „Nur Stoppuhr“:** keine Runden, Hauptzeit und alle vier Personen zählen einfach hoch.
- ↺ in der Mitte setzt die aktuelle Runde (bzw. die Stoppuhr) zurück.
- **Automatik (Aufnahme + Transkript):** unter ⚙︎ einschalten und einen kostenlosen Gemini-API-Schlüssel eintragen (https://aistudio.google.com/apikey).
  Sobald die Uhr läuft, nimmt die App auf; ● in der Mitte beendet die Aufnahme. Gemini erstellt dann das Transkript, und jeder Abschnitt wird über die Stoppuhr-Zeiten der Person zugeordnet, die gerade das Wort hatte.
  Transkript kopieren oder als Text speichern, Aufnahme als Datei speichern. Alle Aufnahmen bleiben auf dem Gerät gespeichert (IndexedDB).
  Die Aufnahme wird dafür an Google gesendet – alle Beteiligten sollten einverstanden sein.
- **Sitzplan** unter ⚙︎: Namen eintragen, ⇄ tauscht links/rechts (z. B. Pro 1 nach rechts), ⇅ tauscht, welche Seite oben sitzt.
- Einstellungen in fünf Reitern: Allgemein, Sitzplan, Zeiten, Automatik, Transkripte.
- **Transkripte:** Verzeichnis aller Aufnahmen mit Suche (Titel, Namen, Text), Titel umbenennen, öffnen, löschen (mit „Rückgängig“).
- Darstellung unter ⚙︎: Auto (wie das iPad), Hell oder Dunkel.
- Namen, Zeiten, Vorwarnung, Glocke und Spiegelung unter ⚙︎ einstellbar.
- Stand und Einstellungen bleiben auf dem Gerät gespeichert (localStorage), auch nach dem Neuladen.
- Bildschirm bleibt an, solange die Uhr läuft (falls der Browser es unterstützt).
- Funktioniert offline (Service Worker), Schriften sind mitgeliefert.
- Tastatur: Leertaste = Start/Pause, Enter/→ = nächste Person, 1–4 = Pro 1, Pro 2, Contra 1, Contra 2.

## Online stellen (GitHub Pages)

1. Auf GitHub im Repository: **Settings → Pages**
2. *Source:* „Deploy from a branch“, Branch `main`, Ordner `/ (root)`, **Save**
3. Nach etwa einer Minute ist die App unter `https://<benutzername>.github.io/<repository>/` erreichbar.

Hinweis: Für private Repositories gibt es GitHub Pages nur mit einem bezahlten GitHub-Tarif. Mit einem kostenlosen Konto das Repository unter *Settings → General → Danger Zone* auf **public** stellen.

## Aufs iPad holen

Seite in **Safari** öffnen → Teilen-Symbol → **„Zum Home-Bildschirm“**. Danach startet die Stoppuhr wie eine App im Vollbild und läuft auch ohne Internet.

## Aufbau

```
index.html             Seite
css/style.css          Aussehen
js/app.js              Logik (Uhr, Runden, Glocke, Einstellungen)
js/automatik.js        Aufnahme, Gemini-Transkript, Zuordnung zu den Personen
sw.js                  Offline-Cache
manifest.webmanifest   App-Name, Symbol, Vollbild
icons/                 App-Symbole
fonts/                 Schriften Inter und Barlow Condensed (SIL Open Font License)
```

Kein Build-Schritt nötig: Dateien einfach auf einen Webserver legen.
Lokal testen: `python3 -m http.server` im Ordner starten und `http://localhost:8000` öffnen.

Bei Änderungen die Versionsnummer in `js/app.js` (`VERSION`) und `sw.js` (`CACHE`) erhöhen.
