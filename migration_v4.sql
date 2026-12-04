-- ST. COBBLE DORFBAU — Migration v4 für BEREITS BESTEHENDE Datenbanken
-- Fügt die Tabellen für Aufgaben-Infos und Schematics hinzu.
-- Optional: die App legt sie beim ersten Zugriff auch selbst an.
--
-- Im Cloudflare-Dashboard: D1 → deine Datenbank → Reiter "Console" →
-- diesen kompletten Inhalt einfügen und ausführen.
--
-- Die alten Tabellen stadium_layers / plan_3tage / schematic_platzierung werden
-- von der App nicht mehr benutzt. Sie stören nicht und können bleiben (oder
-- mit DROP TABLE entfernt werden, wenn du sicher bist).

-- ---------- AUFGABEN: INFOS & SCHEMATICS ----------
-- (werden von der App beim ersten Zugriff auch automatisch angelegt)

CREATE TABLE IF NOT EXISTS task_infos (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id      INTEGER NOT NULL,
  text         TEXT NOT NULL,
  user_id      INTEGER,
  user_name    TEXT,
  erstellt_am  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS task_schematics (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id           INTEGER NOT NULL,
  dateiname         TEXT NOT NULL,
  format            TEXT,            -- litematic | schem | nbt
  groesse_x         INTEGER,
  groesse_y         INTEGER,
  groesse_z         INTEGER,
  bloecke_gesamt    INTEGER NOT NULL DEFAULT 0,
  bloecke_json      TEXT NOT NULL,   -- [["minecraft:dirt", 123], ...] absteigend
  groesse_bytes     INTEGER NOT NULL DEFAULT 0,
  r2_key            TEXT,            -- Datei im R2-Bucket (falls vorhanden)
  datei_b64         TEXT,            -- ohne R2: kleine Dateien direkt in D1
  hochgeladen_von   INTEGER,
  hochgeladen_name  TEXT,
  hochgeladen_am    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_task_infos_task ON task_infos(task_id);
CREATE INDEX IF NOT EXISTS idx_task_schematics_task ON task_schematics(task_id);
