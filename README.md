# Vokabel-Karteikasten

Vokabeln einfügen, als .txt/.csv hochladen oder aus einem Foto erkennen lassen, und wie Karteikarten lernen (5-Fächer-System).
Läuft als Web-App (PWA): zum Home-Bildschirm hinzufügen, dann startet sie im Vollbild und funktioniert auch offline.

## Online stellen (GitHub Pages)

1. Auf GitHub im Repository: **Settings → Pages**
2. Bei *Source* „Deploy from a branch" wählen, Branch `claude/tender-bell-ne4tou`, Ordner `/ (root)`, **Save**
3. Nach ca. 1 Minute ist die App unter `https://lennardoetker-star.github.io/Test/` erreichbar.

## Zum Home-Bildschirm hinzufügen

- **iPhone/iPad (Safari):** Teilen-Symbol → „Zum Home-Bildschirm"
- **Android (Chrome):** Menü ⋮ → „App installieren" bzw. „Zum Startbildschirm hinzufügen"

Die Vokabeln werden auf dem Gerät gespeichert (localStorage).

## KI (optional)

Unter **Einstellungen** einen kostenlosen Gemini-API-Schlüssel von https://aistudio.google.com/apikey eintragen. Dann liest Gemini die Fotos, ordnet Zeilen zu, korrigiert Fehler und entfernt Nicht-Vokabeln.

## Jugend debattiert · Stoppuhr

Unter `debatte/` (online: `https://lennardoetker-star.github.io/Test/debatte/`) liegt eine Stoppuhr fürs iPad (quer und hoch, ohne Scrollen):
eine große **Hauptzeit** für die ganze Debatte (Standard 24 Min.) und eigene Zeiten für **Pro 1, Pro 2, Contra 1 und Contra 2**.
Runden: Eröffnung (2 Min. je Person), Freie Aussprache (12 Min. gesamt, Redeanteile pro Person), Schluss (1 Min. je Person), mit Glockensignal.
iPad flach hinlegen: Contra-Kacheln und eine zweite Hauptzeit sind gespiegelt, damit beide Seiten alles lesen können. Kachel antippen = Zeit dieser Person läuft, nochmal = Pause.
In den Einstellungen (⚙︎) gibt es auch den Modus „Nur Stoppuhr“ ohne Runden: Hauptzeit und die vier Personen zählen einfach hoch.
Über Safari → Teilen → „Zum Home-Bildschirm" startet sie im Vollbild. Namen und Zeiten unter ⚙︎ einstellbar.
