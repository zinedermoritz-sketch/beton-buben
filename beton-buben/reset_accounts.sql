-- ST. COBBLE DORFBAU — ALLE KONTEN ZURÜCKSETZEN
-- Cloudflare-Dashboard: D1 → deine Datenbank → Reiter "Console" → komplett einfügen → Ausführen.
-- Danach: Webseite öffnen → "Registrieren". Das ERSTE neue Konto wird automatisch Admin.
-- Alle alten Anmeldungen werden dadurch ungültig. Aufgaben, Gebäude, Kalender, Shop-Angebote,
-- Dateien und Ränge bleiben erhalten, verlieren aber ihre Zuordnung zu den alten Konten.

DELETE FROM benachrichtigungen;
DELETE FROM kalender_abstimmung;
DELETE FROM bau_gruppen_mitglieder;
DELETE FROM shop_kaeufe;
DELETE FROM sessions;
DROP TABLE IF EXISTS mc_heartbeat;

UPDATE tasks SET zustaendig_user_id = NULL, zustaendig_name = NULL, zugewiesen_von = NULL;
UPDATE stadium_layers SET zustaendig_user_id = NULL, zustaendig_name = NULL, zugewiesen_von = NULL;
UPDATE shop_items SET erstellt_von = NULL;
UPDATE bau_gruppen SET erstellt_von = NULL;
UPDATE kalender_eintraege SET erstellt_von = NULL;
UPDATE dateien SET hochgeladen_von = NULL;

DELETE FROM users;
DELETE FROM sqlite_sequence WHERE name = 'users';
