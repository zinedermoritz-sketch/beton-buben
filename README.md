# ST. COBBLE DORFBAU

Web-App zur Zeiterfassung & Aufgabenplanung für die Bau-Crew — ersetzt die
alte Excel/VBA-Datei. Läuft komplett auf **Cloudflare Pages** (Frontend +
Backend als "Pages Functions") mit **Cloudflare D1** (Datenbank). Kein
eigener Server nötig, keine Kosten im Free-Tier für den üblichen Gebrauch.

## Was die App kann

- **Login / Registrierung** mit sicher gehashten Passwörtern (PBKDF2). Neue Konten
  muss ein Admin erst freischalten.
- **Online-Zeit-Schalter** (ON/OFF) mit Live-Stoppuhr
- **Aufgaben**: anlegen, annehmen, starten, pausieren, erledigen, löschen.
  - **Art** per Auswahlfeld: *Bauen*, *Blöcke farmen* oder *Anderes*
    (Filter-Leiste über der Liste, Farbe in Liste und Zeitstrahl)
  - **Infos**: Beim Anlegen oder später in den Details kann jeder Infos
    (Koordinaten, Material, Hinweise …) zur Aufgabe schreiben
  - **Schematics**: An jede Aufgabe kann **jeder** ein Schematic hängen
    (`.litematic`, `.schem`, `.nbt`). Ein Script liest die Datei direkt im
    Browser aus und zeigt, **wie viele Blöcke und welche** benötigt werden
    (mit Stack-Angabe, Kopieren-Button und Summe über alle Schematics der Aufgabe)
  - Zuweisung (eine/mehrere Personen), erwartete Zeit mit Countdown, Termin,
    Link, Punkte (nur Admin)
  - **3D-Modell**: In den Details jedes Schematics gibt es „3D-Modell anzeigen“
    (`public/viewer3d.js`, reines WebGL2). Drehen, zoomen, per Regler „bis Ebene“
    oder „nur Ebene“ durch den Bau schneiden. Darunter steht das **Material pro Ebene**
    mit Blockfarbe, Anzahl und Stacks. Dafür muss die Datei gespeichert sein (R2 oder
    kleine Dateien in D1).
- **Wochenüberblick**: 7 Tage nebeneinander mit geplanten Aufgaben (nach Art gefärbt),
  Kalender-Einträgen, Online-Zeit der Crew pro Tag, Wochen-Summen und den Fleißigsten
- **Aktivität**: Feed der letzten 7/14/30 Tage (neue/erledigte Aufgaben, Infos,
  Schematics, Online-Sitzungen) mit Filter
- **Zeitstrahl**: 24-Stunden-Ansicht aller geplanten Aufgaben und Kalender-Einträge
- **Kalender** mit Events und Abstimmung („Zeit / keine Zeit")
- **Punkte-Shop**: Admin legt Angebote an, die Crew löst Punkte ein
- **Dokumente & Dateien**: Admin lädt Dateien hoch (Cloudflare R2), alle laden herunter
- **Benachrichtigungen** (Glocke + Browser-Push)
- **Ränge mit Berechtigungen**, **Zeitlog** mit CSV-Export, **Rangliste**, **Statistik**
- **Avatare** aus eigenen Icons (statt Emojis), **Abzeichen** nach Gesamtstunden
- **Kodex**: die fiktive Dorfverfassung

Alle Symbole in der App sind eigene SVG-Icons (`public/icons.js`), es werden keine
Emojis verwendet.

## Schematic-Script

`public/schematic-reader.js` zählt die Blöcke eines Schematics. Es läuft im
Browser (beim Anhängen an eine Aufgabe) und auch auf der Kommandozeile:

```bash
node tools/schematic-bloecke.js bauplan.litematic
node tools/schematic-bloecke.js bauplan.schem --json
```

Hinweise zur Zählung: Luft und Flüssigkeiten werden nicht gezählt, Doppelstufen
zählen 2×, Türen/hohe Pflanzen nur einmal, Betten nur einmal, Wandfackeln und
Wandschilder werden als normale Items gezählt. Das alte `.schematic`-Format
(MCEdit) wird nicht unterstützt — in Litematica als `.litematic` oder `.schem`
speichern.

Die Datei selbst wird bei den Aufgaben im R2-Bucket gespeichert. Ohne R2 werden
Dateien bis ca. 1,4 MB direkt in der Datenbank abgelegt, größere Dateien nur als
Blockliste (ohne Download).

## Architektur

```
public/              → Frontend (HTML/CSS/JS, keine Build-Tools nötig)
  app.js             → die ganze App
  icons.js           → eigene SVG-Icons
  schematic-reader.js→ Schematic-Auslese-Script
  viewer3d.js        → 3D-Ansicht (WebGL2) + Material pro Ebene
functions/api/       → Backend-API als Cloudflare Pages Function
tools/               → Kommandozeilen-Script für Blocklisten
schema.sql           → Datenbankschema für eine komplett neue D1-Datenbank
migration*.sql       → Migrationen für bestehende Datenbanken
wrangler.toml        → Konfiguration (D1-Bindung)
```

## Kostenlos hosten — Schritt für Schritt

Alles läuft auf Cloudflare, im **kostenlosen Free-Tier**. Du brauchst dafür
nur einen Cloudflare-Account — keine eigene Server-Miete, kein Kreditkarten-
Abo (Cloudflare verlangt für R2 zwar eine hinterlegte Zahlungsmethode, siehe
Schritt 3, berechnet aber im beschriebenen Umfang nichts).

### 1. Cloudflare-Account anlegen

Auf **dash.cloudflare.com** kostenlos registrieren (falls noch nicht
vorhanden). Kein Zahlungsmittel nötig für diesen ersten Schritt.

### 2. D1-Datenbank anlegen

Im Dashboard: **Workers & Pages → D1 SQL Database → Create database**.
Name z. B. `beton-buben-db`. Danach im Reiter **Console** den kompletten
Inhalt von `schema.sql` einfügen und ausführen — das legt alle Tabellen an.

> **Schon mal deployed?** Falls du diese App (oder eine ältere Version)
> schon einmal aufgesetzt hattest:
> - Ur-Version ohne Ränge/Freigabe? Erst `migration.sql`, dann
>   `migration_v2.sql`, dann `migration_v3.sql` ausführen.
> - Version mit Rängen/Freigabe, aber noch ohne Punkte-Shop/Dorfbau?
>   Nur `migration_v2.sql`, dann `migration_v3.sql` ausführen.
> - Version mit Punkte-Shop/Dorfbau/Kalender, aber noch ohne
>   Dokumente-Reiter? Nur `migration_v3.sql` ausführen.
> - Läuft schon die Version vor diesem Update? Optional `migration_v4.sql`
>   ausführen (Tabellen für Infos & Schematics). Die App legt sie sonst beim
>   ersten Zugriff selbst an.
> - Führe **niemals** `schema.sql` auf einer Datenbank aus, die schon
>   Konten enthält — das ist nur für eine komplett neue, leere Datenbank.

### 3. R2-Bucket für Dateien anlegen (für den „Dokumente & Dateien"-Reiter)

Im Dashboard: **R2 Object Storage → Create bucket**, Name z. B.
`beton-buben-dateien` (muss zu `bucket_name` in `wrangler.toml` passen,
oder du passt `wrangler.toml` an den von dir gewählten Namen an).

Cloudflare verlangt beim ersten R2-Bucket eine hinterlegte Zahlungsmethode
(Verifizierung), **berechnet aber nichts**, solange du im Free-Tier bleibst:
10 GB Speicher und großzügige Lese-/Schreibkontingente pro Monat, dazu
**keine Kosten fürs Herunterladen** (kein Egress-Fee) — für eine Bau-Crew
mit Bauplänen/PDFs/Bildern reicht das bei Weitem.

Wenn du den Dateien-Reiter nicht nutzen willst, kannst du diesen Schritt
und den R2-Bucket-Block in `wrangler.toml` auch einfach weglassen — der
Rest der App läuft ohne R2 ganz normal weiter (nur „Dokumente & Dateien"
zeigt dann einen Hinweis, dass kein Speicher eingerichtet ist).

### 4. Projekt hochladen

Entweder den ganzen Projektordner in ein neues **GitHub-Repository** pushen,
oder im Dashboard direkt **Workers & Pages → Create → Pages → Upload assets**
für den Direkt-Upload nutzen (kein GitHub nötig).

### 5. Pages-Projekt erstellen

**Workers & Pages → Create → Pages → Connect to Git** (Repo auswählen)
oder eben **Upload assets**.

Build-Einstellungen:
- Build command: *(leer lassen)*
- Build output directory: `public`

### 6. D1 und R2 mit dem Pages-Projekt verknüpfen

Im Pages-Projekt: **Settings → Functions**
- **D1 database bindings** → Variable name: `DB` → Datenbank:
  `beton-buben-db` auswählen.
- **R2 bucket bindings** → Variable name: `FILES` → Bucket:
  `beton-buben-dateien` auswählen.

### 7. Secret für die Anmeldung setzen

Im Pages-Projekt: **Settings → Environment variables** →
Variable `JWT_SECRET` hinzufügen, Wert: irgendein langer, zufälliger Text
(z. B. mit einem Passwort-Generator erzeugt). Als **Secret** markieren.
Für **Production** und **Preview** setzen.

### 8. Deployen

Bei Git-Verbindung passiert das automatisch bei jedem Push. Bei
Direkt-Upload klickst du einfach auf **Deploy**.

Fertig — die App läuft kostenlos unter deiner `*.pages.dev`-Adresse (oder
deiner eigenen Domain, wenn du sie im Pages-Projekt hinterlegst).

### 9. Erster Account = Admin

Der allererste Account, der sich registriert, wird automatisch zum Admin
(sichtbar am Menüpunkt „Verwaltung") und ist sofort freigeschaltet. Am
besten also selbst zuerst registrieren, bevor der Link an die Crew geht.

Jede weitere Registrierung landet zunächst als „wartet auf Freigabe" in
der Verwaltung — erst nach dem Klick auf **Freigeben** kann sich die
Person einloggen. Dort verteilst du auch die Ränge (Standard: „Sklave").

### 10. Einrichten

Nach dem Deploy als Admin einloggen und:
- Unter **Aufgaben**: Aufgaben anlegen (Art wählen, Infos und ein Schematic
  mitgeben). Nur du als Admin siehst das Punkte-Feld.
- Unter **Punkte-Shop**: Angebote mit Punktekosten anlegen.
- Unter **Dokumente**: Dateien hochladen — nur du als Admin siehst das Upload-Formular.
- Unter **Verwaltung → Ränge**: Rechte „Kalender erstellen" bzw. „Aufgaben
  zuweisen" an höhere Ränge vergeben.

## Lokale Entwicklung (optional)

```bash
npm install -g wrangler
wrangler d1 execute beton-buben-db --local --file=schema.sql
wrangler pages dev public --d1=DB=beton-buben-db
```

## Hinweise

- Passwörter werden mit PBKDF2 (100.000 Iterationen, SHA-256, individueller
  Salt) gehasht — sie landen nie im Klartext in der Datenbank.
- Die Anmeldung nutzt ein signiertes Token (HMAC mit `JWT_SECRET`), das im
  Browser gespeichert wird — kein separates Session-Backend nötig.
- Browser-Benachrichtigungen (Notification API) fragen beim ersten Login
  einmalig die Berechtigung ab; danach poppen neue Benachrichtigungen auch
  auf, wenn der Tab im Hintergrund/minimiert ist.
- Die Aufgabenliste ist bewusst für die ganze Crew gemeinsam sichtbar
  (wie vorher in Excel), nicht pro Person getrennt.

## Neu: Konten zurücksetzen

`reset_accounts.sql` im Cloudflare-Dashboard (D1 → Console) ausführen, danach auf der
Webseite registrieren — das erste neue Konto ist automatisch Admin.

## Neu: Minecraft-Online-Erkennung

`minecraft-helper/mc_online.py` auf dem PC starten (Python 3). Läuft ein Minecraft-Client,
wird eine Online-Session gestartet (in der Rangliste mit einem Spitzhacken-Symbol markiert), beim Beenden automatisch
beendet. Bleibt das Signal 3 Minuten aus, wird die Session rückwirkend beendet.
