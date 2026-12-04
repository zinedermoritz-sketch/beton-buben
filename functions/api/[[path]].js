// SANKT COBBLE · DORFBAU — Backend-API
// Läuft als Cloudflare Pages Function unter /api/*
// Benötigt: D1-Binding "DB" + Secret "JWT_SECRET" (siehe README.md)
// Optional: R2-Binding "FILES" (Dokumente & Dateien, Schematic-Dateien)
//
// Funktionsumfang: Zeiterfassung, Aufgaben (Art: Bauen / Blöcke farmen /
// Anderes, Infos, Schematics mit Blockliste), Zeitstrahl, Kalender,
// Punkte-Shop, Rangliste, Dokumente, Benachrichtigungen, Verwaltung.
//
// Aufgaben-Zusätze (Infos, Schematics) liegen in eigenen Tabellen
// task_infos / task_schematics. Sie werden beim ersten Zugriff automatisch
// angelegt (ensureTaskExtras) — migration_v4.sql macht dasselbe manuell.
//
// Meta-Päckchen: Erwartete/verbrauchte Zeit, Zuweisungs-IDs, Link, Aufgabenart
// und geplanter Termin stecken als kleines JSON-Päckchen im Feld "notiz"
// der Aufgabe (siehe packMeta() / unpackMeta()), dafür war nie eine
// D1-Migration nötig. Kalender-Einträge nutzen dasselbe Prinzip im Feld
// "beschreibung" (nur die Dauer).

// ---------- Hilfsfunktionen ----------

const enc = new TextEncoder();

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function err(message, status = 400) {
  return json({ error: message }, status);
}

function nowIso() {
  return new Date().toISOString();
}

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function randHex(bytes = 16) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return [...arr].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hashPassword(password, saltHex) {
  const salt = new Uint8Array(saltHex.match(/.{2}/g).map((h) => parseInt(h, 16)));
  const keyMaterial = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" },
    keyMaterial,
    256
  );
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64url(obj) {
  return btoa(JSON.stringify(obj)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function unb64url(str) {
  str = str.replace(/-/g, "+").replace(/_/g, "/");
  while (str.length % 4) str += "=";
  return JSON.parse(atob(str));
}

async function makeToken(secret, payload) {
  const body = b64url({ ...payload, exp: Date.now() + 1000 * 60 * 60 * 24 * 30 });
  const sig = await hmac(secret, body);
  return `${body}.${sig}`;
}

async function verifyToken(secret, token) {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = await hmac(secret, body);
  if (expected !== sig) return null;
  const payload = unb64url(body);
  if (payload.exp < Date.now()) return null;
  return payload;
}

function getBearer(request) {
  const h = request.headers.get("authorization") || "";
  return h.startsWith("Bearer ") ? h.slice(7) : null;
}

// Holt den Rang eines Nutzers (mit Fallback auf ein leeres Berechtigungsobjekt).
async function getRank(env, rankId) {
  if (!rankId) return null;
  return env.DB.prepare("SELECT * FROM ranks WHERE id = ?").bind(rankId).first();
}

// "Leibeigener" ist der Standard-Einstiegsrang für neue Dorfbewohner — der
// niedrigste Rang, thematisch passend zum mittelalterlichen Dorf (früher
// hieß dieser Rang im Stadion-Projekt "Sklave").
async function leibeigenerRankId(env) {
  const r = await env.DB.prepare("SELECT id FROM ranks WHERE name = 'Leibeigener'").first();
  return r ? r.id : null;
}

function hasPerm(user, rank, key) {
  if (user && user.is_admin) return true;
  return !!(rank && rank[key]);
}

async function requireUser(request, env) {
  const token = getBearer(request);
  const payload = await verifyToken(env.JWT_SECRET, token);
  if (!payload) return null;
  const user = await env.DB.prepare("SELECT * FROM users WHERE id = ? AND aktiv = 1 AND freigegeben = 1").bind(payload.uid).first();
  if (!user) return null;
  user.rank = await getRank(env, user.rank_id);
  return user;
}

const AVATAR_ICONS = ["cube", "hammer", "pickaxe", "axe", "hardhat", "shield", "bulb", "castle", "trophy", "star", "flame", "sprout", "gem", "anvil", "crown", "sword"];
function avatarFor(u) {
  if (u.avatar && AVATAR_ICONS.includes(u.avatar)) return { typ: "icon", wert: u.avatar };
  return { typ: "kopf", wert: `https://mc-heads.net/avatar/${encodeURIComponent(u.gamertag)}/64` };
}

// Abzeichen entlang des Dorf-Wachstums — von der ersten Schaufel Erde bis
// zur feierlichen Dorferöffnung.
const BADGES = [
  { std: 1, name: "Grundstein gelegt", icon: "cube" },
  { std: 5, name: "Fundamente gelegt", icon: "layers" },
  { std: 10, name: "Erstes Fachwerkhaus steht", icon: "house" },
  { std: 25, name: "Marktplatz gepflastert", icon: "cart" },
  { std: 50, name: "Kirchturm ragt empor", icon: "tower" },
  { std: 100, name: "Stadtmauer vollendet", icon: "shield" },
  { std: 200, name: "Dorf eröffnet", icon: "trophy" },
];
function badgeFor(std) {
  let cur = null;
  for (const b of BADGES) if (std >= b.std) cur = b;
  const next = BADGES.find((b) => b.std > std) || null;
  return { current: cur, next };
}

// ---------- Meta-Encoding ohne D1-Migration ----------
// Ein kleines JSON-Objekt {erw, verb, ids, link, blk, datum, zeit} wird
// hinter einem unsichtbaren Marker an ein vorhandenes Textfeld angehängt.
//   erw   = erwartete Sekunden (Zielzeit für den Countdown / Dauer im Zeitstrahl)
//   verb  = bereits verbrauchte Sekunden aus abgeschlossenen LAEUFT-Phasen
//   ids   = Liste der User-IDs, die aktuell zugewiesen sind (Mehrfach-Zuweisung)
//   link  = optionaler Link (z. B. Bauplan/Video) — nur bei Aufgaben genutzt
//   blk   = Nummer des verknüpften Litematica-Block-Layers — nur bei
//           Dorf-Gebäuden genutzt (0 = keine Verknüpfung)
//   datum = geplantes Datum im Format YYYY-MM-DD ("" = kein Termin geplant)
//   zeit  = geplante Uhrzeit im Format HH:MM ("" = keine Uhrzeit gesetzt)
// Bei Kalender-Einträgen wird aus diesem Päckchen nur "erw" (Dauer) genutzt.
// Ist gar nichts davon gesetzt, bleibt das Feld unverändert/sauber.
const TASK_ARTEN = ["BAUEN", "FARMEN", "ANDERES"];
const META_MARK = "\u2063ZM\u2063";

function packMeta(baseText, meta) {
  const base = baseText || "";
  const erw = Math.max(0, Math.round((meta && meta.erw) || 0));
  const verb = Math.max(0, Math.round((meta && meta.verb) || 0));
  const ids = Array.isArray(meta && meta.ids) ? [...new Set(meta.ids.map(Number).filter(Boolean))] : [];
  const link = meta && meta.link ? String(meta.link).trim().slice(0, 500) : "";
  const blk = Math.max(0, Math.round((meta && meta.blk) || 0));
  const datum = meta && meta.datum ? String(meta.datum).trim().slice(0, 10) : "";
  const zeit = meta && meta.zeit ? String(meta.zeit).trim().slice(0, 5) : "";
  const art = meta && TASK_ARTEN.includes(meta.art) ? meta.art : "";
  if (!erw && !verb && !ids.length && !link && !blk && !datum && !zeit && !art) return base;
  return `${base}${META_MARK}${JSON.stringify({ erw, verb, ids, link, blk, datum, zeit, art })}`;
}

function unpackMeta(text) {
  const raw = text || "";
  const idx = raw.indexOf(META_MARK);
  if (idx === -1) return { base: raw, erw: 0, verb: 0, ids: [], link: "", blk: 0, datum: "", zeit: "", art: "" };
  const base = raw.slice(0, idx);
  let m = {};
  try { m = JSON.parse(raw.slice(idx + META_MARK.length)); } catch { /* ignore */ }
  return {
    base,
    erw: Math.max(0, parseInt(m.erw) || 0),
    verb: Math.max(0, parseInt(m.verb) || 0),
    ids: Array.isArray(m.ids) ? m.ids.map(Number).filter(Boolean) : [],
    link: typeof m.link === "string" ? m.link.slice(0, 500) : "",
    blk: Math.max(0, parseInt(m.blk) || 0),
    datum: typeof m.datum === "string" ? m.datum.slice(0, 10) : "",
    zeit: typeof m.zeit === "string" ? m.zeit.slice(0, 5) : "",
    art: TASK_ARTEN.includes(m.art) ? m.art : "",
  };
}


// ---------- Minecraft-Erkennung (Helferprogramm minecraft-helper/) ----------
// Das kleine PC-Programm meldet alle ~30 s per POST /mc/heartbeat, ob ein
// Minecraft-Client läuft. Dann wird automatisch eine Online-Session (quelle MC)
// gestartet bzw. beendet. Bleibt das Signal >3 Min. aus (PC aus/Absturz), wird
// die MC-Session rückwirkend zum letzten Signal beendet.
let mcTableReady = false;
async function ensureMcTable(env) {
  if (mcTableReady) return;
  await env.DB.exec("CREATE TABLE IF NOT EXISTS mc_heartbeat (user_id INTEGER PRIMARY KEY, zuletzt TEXT NOT NULL)");
  mcTableReady = true;
}
async function closeSessionAt(env, sess, endeIso) {
  const startMs = new Date(sess.start).getTime();
  const endeMs = new Date(endeIso).getTime();
  const dauer = Number.isFinite(startMs) && startMs <= endeMs ? (endeMs - startMs) / 3600000 : 0;
  await env.DB.prepare("UPDATE sessions SET ende = ?, dauer_std = ?, status = 'OFF' WHERE id = ? AND status = 'ON'")
    .bind(endeIso, dauer, sess.id).run();
}
async function closeStaleMcSessions(env) {
  await ensureMcTable(env);
  const cutoff = new Date(Date.now() - 180000).toISOString();
  const { results } = await env.DB.prepare(
    `SELECT s.id, s.start, h.zuletzt FROM sessions s JOIN mc_heartbeat h ON h.user_id = s.user_id
     WHERE s.status = 'ON' AND s.quelle = 'MC' AND h.zuletzt < ?`
  ).bind(cutoff).all();
  for (const r of results || []) await closeSessionAt(env, r, r.zuletzt > r.start ? r.zuletzt : r.start);
}

async function totalHoursFor(env, gamertag) {
  const row = await env.DB.prepare(
    "SELECT COALESCE(SUM(dauer_std),0) AS h FROM sessions WHERE gamertag = ? AND status = 'OFF'"
  )
    .bind(gamertag)
    .first();
  return row.h || 0;
}

async function todayHoursFor(env, gamertag) {
  const row = await env.DB.prepare(
    "SELECT COALESCE(SUM(dauer_std),0) AS h FROM sessions WHERE gamertag = ? AND status = 'OFF' AND datum = ?"
  )
    .bind(gamertag, todayStr())
    .first();
  return row.h || 0;
}

async function openSessionFor(env, gamertag) {
  return env.DB.prepare("SELECT * FROM sessions WHERE gamertag = ? AND status = 'ON' ORDER BY id DESC LIMIT 1")
    .bind(gamertag)
    .first();
}

async function completedTasksCountFor(env, userId) {
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS c FROM tasks WHERE zustaendig_user_id = ? AND status = 'ERLEDIGT'"
  )
    .bind(userId)
    .first();
  return row.c || 0;
}

// ---------- Mehrfach-Zuweisung (Aufgaben & Gebäude) — OHNE eigene D1-Tabellen ----------
// Statt Junction-Tabellen (task_zuweisungen / gebaeude_zuweisungen), die eine
// Migration voraussetzen würden, steckt die Liste der zugewiesenen User-IDs
// im Meta-Päckchen des jeweiligen Textfelds (siehe packMeta/unpackMeta oben).

// Holt volle Spieler-Datensätze zu einer Liste von IDs (für Anzeige).
async function getUsersByIds(env, ids) {
  const uniq = [...new Set((ids || []).map(Number).filter(Boolean))];
  if (!uniq.length) return [];
  const placeholders = uniq.map(() => "?").join(",");
  const { results } = await env.DB.prepare(
    `SELECT id, vorname, nachname, gamertag, avatar FROM users WHERE id IN (${placeholders}) ORDER BY vorname`
  )
    .bind(...uniq)
    .all();
  const anteil = results.length ? Math.round(100 / results.length) : 100;
  return results.map((r) => ({
    id: r.id,
    vorname: r.vorname,
    nachname: r.nachname,
    gamertag: r.gamertag,
    anteil,
    avatar: avatarFor(r),
  }));
}

// --- Aufgaben (Meta im Feld "notiz") ---

async function taskMeta(env, taskId) {
  const row = await env.DB.prepare("SELECT notiz FROM tasks WHERE id = ?").bind(taskId).first();
  return unpackMeta(row ? row.notiz : "");
}

async function setTaskMeta(env, taskId, patch) {
  const cur = await taskMeta(env, taskId);
  const merged = {
    erw: patch.erw !== undefined ? patch.erw : cur.erw,
    verb: patch.verb !== undefined ? patch.verb : cur.verb,
    ids: patch.ids !== undefined ? patch.ids : cur.ids,
    link: patch.link !== undefined ? patch.link : cur.link,
    datum: patch.datum !== undefined ? patch.datum : cur.datum,
    zeit: patch.zeit !== undefined ? patch.zeit : cur.zeit,
    art: patch.art !== undefined ? patch.art : cur.art,
  };
  const notiz = packMeta("", merged);
  await env.DB.prepare("UPDATE tasks SET notiz = ? WHERE id = ?").bind(notiz, taskId).run();
  return merged;
}

async function getTaskAssignees(env, taskId) {
  const meta = await taskMeta(env, taskId);
  return getUsersByIds(env, meta.ids);
}
async function setTaskAssignees(env, taskId, userIds) {
  await setTaskMeta(env, taskId, { ids: userIds });
}
async function taskAssigneeIds(env, taskId) {
  const meta = await taskMeta(env, taskId);
  return meta.ids;
}
async function isAssignedToTask(env, task, userId) {
  if (task.zustaendig_user_id === userId) return true;
  const ids = await taskAssigneeIds(env, task.id);
  return ids.includes(userId);
}

// ---------- Aufgaben-Zusätze: Art, Infos, Schematics ----------

function sanitizeArt(raw) {
  const v = String(raw || "").toUpperCase();
  return TASK_ARTEN.includes(v) ? v : "BAUEN";
}

let extrasReady = false;
async function ensureTaskExtras(env) {
  if (extrasReady) return;
  await env.DB.exec("CREATE TABLE IF NOT EXISTS task_infos (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER NOT NULL, text TEXT NOT NULL, user_id INTEGER, user_name TEXT, erstellt_am TEXT NOT NULL)");
  await env.DB.exec("CREATE TABLE IF NOT EXISTS task_schematics (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER NOT NULL, dateiname TEXT NOT NULL, format TEXT, groesse_x INTEGER, groesse_y INTEGER, groesse_z INTEGER, bloecke_gesamt INTEGER NOT NULL DEFAULT 0, bloecke_json TEXT NOT NULL, groesse_bytes INTEGER NOT NULL DEFAULT 0, r2_key TEXT, datei_b64 TEXT, hochgeladen_von INTEGER, hochgeladen_name TEXT, hochgeladen_am TEXT NOT NULL)");
  await env.DB.exec("CREATE INDEX IF NOT EXISTS idx_task_infos_task ON task_infos(task_id)");
  await env.DB.exec("CREATE INDEX IF NOT EXISTS idx_task_schematics_task ON task_schematics(task_id)");
  extrasReady = true;
}

// Hängt an eine Liste von Aufgaben die zugewiesenen Spieler, erwartete/verbrauchte
// Zeit, Link, Art, geplanten Termin sowie die Anzahl Infos/Schematics und die
// Summe der benötigten Blöcke an.
async function attachTaskAssignees(env, tasks) {
  await ensureTaskExtras(env);
  const infoRows = (await env.DB.prepare("SELECT task_id, COUNT(*) AS c FROM task_infos GROUP BY task_id").all()).results;
  const schemRows = (await env.DB.prepare("SELECT task_id, COUNT(*) AS c, COALESCE(SUM(bloecke_gesamt), 0) AS b FROM task_schematics GROUP BY task_id").all()).results;
  const infoMap = new Map(infoRows.map((r) => [r.task_id, r.c]));
  const schemMap = new Map(schemRows.map((r) => [r.task_id, r]));
  const out = [];
  for (const t of tasks) {
    const { erw, verb, ids, link, datum, zeit, art } = unpackMeta(t.notiz);
    const sch = schemMap.get(t.id);
    out.push({
      ...t,
      notiz: undefined,
      assignees: await getUsersByIds(env, ids),
      erwartete_sekunden: erw,
      verbrauchte_sekunden: verb,
      link: link || "",
      art: art || "ANDERES",
      geplant_datum: datum || "",
      geplant_zeit: zeit || "",
      info_count: infoMap.get(t.id) || 0,
      schematic_count: sch ? sch.c : 0,
      bloecke_gesamt: sch ? sch.b : 0,
    });
  }
  return out;
}

// Base64-Helfer (für Schematic-Dateien ohne R2-Bucket, nur kleine Dateien)
function bytesToB64(bytes) {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(bin);
}
function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const MAX_SCHEMATIC_D1_BYTES = 1400 * 1024; // ohne R2 passt nur das in eine D1-Zeile

// Prüft/normalisiert die vom Browser gelesene Blockliste: [[id, anzahl], ...]
function cleanBloecke(raw) {
  let arr;
  try { arr = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return null; }
  if (!Array.isArray(arr) || arr.length > 4000) return null;
  const out = [];
  for (const e of arr) {
    if (!Array.isArray(e)) return null;
    const id = String(e[0] || "").slice(0, 120);
    const n = Math.round(Number(e[1]));
    if (!id || !Number.isFinite(n) || n < 1) return null;
    out.push([id, n]);
  }
  out.sort((a, b) => b[1] - a[1]);
  return out;
}

function schematicOut(r) {
  let bloecke = [];
  try { bloecke = JSON.parse(r.bloecke_json); } catch { /* leer */ }
  return {
    id: r.id,
    task_id: r.task_id,
    dateiname: r.dateiname,
    format: r.format,
    groesse: { x: r.groesse_x || 0, y: r.groesse_y || 0, z: r.groesse_z || 0 },
    gesamt: r.bloecke_gesamt,
    sorten: bloecke.length,
    bloecke,
    groesse_bytes: r.groesse_bytes,
    datei_vorhanden: !!(r.r2_key || r.datei_b64),
    hochgeladen_von: r.hochgeladen_von,
    hochgeladen_name: r.hochgeladen_name,
    hochgeladen_am: r.hochgeladen_am,
  };
}

// Verteilt Punkte beim Abschluss gleichmäßig auf alle Zuständigen (oder an den
// einzelnen Zuständigen/den ausführenden Nutzer, falls keine Mehrfach-Zuweisung besteht).
async function verteilePunkte(env, punkte, assignees, fallbackUserId) {
  if (!punkte || punkte <= 0) return;
  if (assignees && assignees.length) {
    const anteil = Math.floor(punkte / assignees.length);
    let rest = punkte - anteil * assignees.length;
    for (const a of assignees) {
      const teil = anteil + (rest > 0 ? 1 : 0);
      if (rest > 0) rest -= 1;
      await addPunkte(env, a.id, teil);
    }
  } else if (fallbackUserId) {
    await addPunkte(env, fallbackUserId, punkte);
  }
}

// ---------- Benachrichtigungen ----------

async function notify(env, userId, typ, titel, text, link) {
  if (!userId) return;
  await env.DB.prepare(
    `INSERT INTO benachrichtigungen (user_id, typ, titel, text, link, gelesen, erstellt_am)
     VALUES (?, ?, ?, ?, ?, 0, ?)`
  )
    .bind(userId, typ, titel, text || "", link || "", nowIso())
    .run();
}

async function notifyMany(env, userIds, typ, titel, text, link) {
  const uniq = [...new Set(userIds.filter(Boolean))];
  for (const uid of uniq) await notify(env, uid, typ, titel, text, link);
}

async function notifyAdmins(env, typ, titel, text, link, exceptUserId) {
  const { results } = await env.DB.prepare("SELECT id FROM users WHERE is_admin = 1").all();
  await notifyMany(env, results.map((r) => r.id).filter((id) => id !== exceptUserId), typ, titel, text, link);
}

async function addPunkte(env, userId, delta) {
  if (!userId || !delta) return;
  await env.DB.prepare("UPDATE users SET punkte = MAX(0, punkte + ?) WHERE id = ?").bind(delta, userId).run();
}

async function notifyAllActive(env, typ, titel, text, link, exceptUserId) {
  const { results } = await env.DB.prepare("SELECT id FROM users WHERE aktiv = 1 AND freigegeben = 1").all();
  await notifyMany(env, results.map((r) => r.id).filter((id) => id !== exceptUserId), typ, titel, text, link);
}

function sanitizeDateiname(name) {
  return String(name || "datei").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 180) || "datei";
}

// Prüft, ob eine vom Nutzer eingegebene Link-URL sinnvoll/sicher genug ist
// (nur http/https zulassen, damit niemand z. B. "javascript:"-Links speichert).
function sanitizeLink(raw) {
  const val = (raw || "").toString().trim();
  if (!val) return "";
  try {
    const u = new URL(val);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    return u.toString().slice(0, 500);
  } catch {
    return "";
  }
}

// Prüft ein vom Nutzer eingegebenes Termin-Datum (erwartetes Format: YYYY-MM-DD,
// wie es <input type="date"> liefert). Ungültige/leere Eingaben werden zu "".
function sanitizeDatum(raw) {
  const val = (raw || "").toString().trim();
  if (!val) return "";
  return /^\d{4}-\d{2}-\d{2}$/.test(val) ? val : "";
}

// Prüft eine vom Nutzer eingegebene Termin-Uhrzeit (erwartetes Format: HH:MM,
// wie es <input type="time"> liefert). Ungültige/leere Eingaben werden zu "".
function sanitizeZeit(raw) {
  const val = (raw || "").toString().trim();
  if (!val) return "";
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(val) ? val : "";
}

// ---------- Router ----------

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api/, "") || "/";
  const method = request.method;

  if (method === "OPTIONS") {
    return new Response(null, {
      headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET,POST,DELETE,OPTIONS",
        "access-control-allow-headers": "content-type,authorization",
      },
    });
  }

  try {
    let body = {};
    const contentType = request.headers.get("content-type") || "";
    if ((method === "POST" || method === "DELETE") && contentType.includes("application/json")) {
      try {
        body = await request.json();
      } catch {
        body = {};
      }
    }

    // ---- AUTH ----

    if (path === "/register" && method === "POST") {
      const { vorname, nachname, gamertag, passwort } = body;
      if (!vorname || !nachname || !gamertag || !passwort) return err("Bitte alle Felder ausfüllen.");
      if (passwort.length < 4) return err("Passwort muss mindestens 4 Zeichen haben.");
      const gt = gamertag.trim();
      const existing = await env.DB.prepare("SELECT id FROM users WHERE gamertag = ?").bind(gt).first();
      if (existing) return err("Dieser Gamertag ist bereits vergeben.");

      const salt = randHex(16);
      const hash = await hashPassword(passwort, salt);
      const countRow = await env.DB.prepare("SELECT COUNT(*) AS c FROM users").first();
      const isFirst = countRow.c === 0;
      const kontoId = "SC-" + String(countRow.c + 1).padStart(3, "0");
      const leibeigenerId = await leibeigenerRankId(env);

      const res = await env.DB.prepare(
        `INSERT INTO users (vorname, nachname, gamertag, password_hash, password_salt, konto_id, erstellt, aktiv, freigegeben, is_admin, rank_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
      )
        .bind(vorname.trim(), nachname.trim(), gt, hash, salt, kontoId, nowIso(), isFirst ? 1 : 0, isFirst ? 1 : 0, leibeigenerId)
        .run();

      const uid = res.meta.last_row_id;

      if (isFirst) {
        const token = await makeToken(env.JWT_SECRET, { uid });
        return json({ token, konto_id: kontoId, admin: true });
      }
      return json({
        pending: true,
        message: "Konto erstellt! Ein Admin muss dich noch freischalten, bevor du dich anmelden kannst.",
      });
    }

    if (path === "/login" && method === "POST") {
      const { gamertag, passwort } = body;
      if (!gamertag || !passwort) return err("Gamertag und Passwort erforderlich.");
      const user = await env.DB.prepare("SELECT * FROM users WHERE gamertag = ?").bind(gamertag.trim()).first();
      if (!user) return err("Falsche Kombination aus Gamertag und Passwort.", 401);
      if (!user.aktiv) return err("Dieses Konto wurde deaktiviert.", 403);
      const hash = await hashPassword(passwort, user.password_salt);
      if (hash !== user.password_hash) return err("Falsche Kombination aus Gamertag und Passwort.", 401);
      if (!user.freigegeben) return err("Dein Konto wartet noch auf Freigabe durch einen Admin.", 403);

      await env.DB.prepare("UPDATE users SET letzter_login = ? WHERE id = ?").bind(nowIso(), user.id).run();
      const token = await makeToken(env.JWT_SECRET, { uid: user.id });
      return json({ token });
    }

    if (path === "/me" && method === "GET") {
      const user = await requireUser(request, env);
      if (!user) return err("Nicht angemeldet.", 401);
      const gesamt = await totalHoursFor(env, user.gamertag);
      const heute = await todayHoursFor(env, user.gamertag);
      const open = await openSessionFor(env, user.gamertag);
      const unreadRow = await env.DB.prepare(
        "SELECT COUNT(*) AS c FROM benachrichtigungen WHERE user_id = ? AND gelesen = 0"
      ).bind(user.id).first();
      return json({
        id: user.id,
        vorname: user.vorname,
        nachname: user.nachname,
        gamertag: user.gamertag,
        konto_id: user.konto_id,
        is_admin: !!user.is_admin,
        rang: user.rank ? { id: user.rank.id, name: user.rank.name, level: user.rank.level, farbe: user.rank.farbe } : null,
        kann_aufgaben_zuweisen: hasPerm(user, user.rank, "kann_aufgaben_zuweisen"),
        kann_statistiken_sehen: hasPerm(user, user.rank, "kann_statistiken_sehen"),
        kann_kalender_erstellen: hasPerm(user, user.rank, "kann_kalender_erstellen"),
        gesamt_std: gesamt,
        heute_std: heute,
        online: !!open,
        online_seit: open ? open.start : null,
        badge: badgeFor(gesamt),
        punkte: user.punkte || 0,
        avatar: avatarFor(user),
        unread_notifications: unreadRow.c || 0,
      });
    }

    // Ab hier: Login erforderlich
    const user = await requireUser(request, env);
    if (!user) return err("Nicht angemeldet.", 401);
    const canAssign = hasPerm(user, user.rank, "kann_aufgaben_zuweisen");
    const canSeeStats = hasPerm(user, user.rank, "kann_statistiken_sehen");
    const canKalender = hasPerm(user, user.rank, "kann_kalender_erstellen");
    const meName = `${user.vorname} ${user.nachname}`;
    await closeStaleMcSessions(env);

    // ---- EIGENES PROFIL / AVATAR ----

    if (path === "/me/avatar" && method === "POST") {
      const { avatar } = body;
      const val = AVATAR_ICONS.includes(avatar) ? avatar : null;
      await env.DB.prepare("UPDATE users SET avatar = ? WHERE id = ?").bind(val, user.id).run();
      return json({ ok: true });
    }

    // ---- MINECRAFT-CLIENT-ERKENNUNG ----

    if (path === "/mc/heartbeat" && method === "POST") {
      await ensureMcTable(env);
      const running = body.running !== false;
      const open = await env.DB.prepare("SELECT * FROM sessions WHERE user_id = ? AND status = 'ON' ORDER BY id DESC LIMIT 1").bind(user.id).first();
      if (running) {
        await env.DB.prepare("INSERT INTO mc_heartbeat (user_id, zuletzt) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET zuletzt = excluded.zuletzt")
          .bind(user.id, nowIso()).run();
        if (!open) {
          await env.DB.prepare("INSERT INTO sessions (user_id, gamertag, datum, start, status, quelle, session_code) VALUES (?, ?, ?, ?, 'ON', 'MC', ?)")
            .bind(user.id, user.gamertag, todayStr(), nowIso(), "S-" + randHex(4).toUpperCase()).run();
        }
        return json({ online: true });
      }
      if (open && open.quelle === "MC") await closeSessionAt(env, open, nowIso());
      await env.DB.prepare("DELETE FROM mc_heartbeat WHERE user_id = ?").bind(user.id).run();
      return json({ online: false });
    }

    // ---- ONLINE-ZEIT ----

    if (path === "/session/toggle" && method === "POST") {
      const open = await env.DB.prepare(
        "SELECT * FROM sessions WHERE user_id = ? AND status = 'ON' ORDER BY id DESC LIMIT 1"
      ).bind(user.id).first();

      if (open) {
        const startMs = new Date(open.start).getTime();
        const ende = new Date();
        const endeMs = ende.getTime();

        let dauer = 0;
        if (Number.isFinite(startMs) && startMs <= endeMs) {
          dauer = (endeMs - startMs) / 1000 / 3600;
        }

        await env.DB.prepare(
          `UPDATE sessions
           SET ende = ?, dauer_std = ?, status = 'OFF'
           WHERE id = ? AND user_id = ? AND status = 'ON'`
        ).bind(ende.toISOString(), dauer, open.id, user.id).run();

        const stale = await env.DB.prepare(
          "SELECT id, start FROM sessions WHERE user_id = ? AND status = 'ON' ORDER BY id ASC"
        ).bind(user.id).all();

        for (const s of stale.results || []) {
          const staleStart = new Date(s.start).getTime();
          let staleDauer = 0;
          if (Number.isFinite(staleStart) && staleStart <= endeMs) {
            staleDauer = (endeMs - staleStart) / 1000 / 3600;
          }

          await env.DB.prepare(
            `UPDATE sessions
             SET ende = ?, dauer_std = ?, status = 'OFF'
             WHERE id = ? AND user_id = ? AND status = 'ON'`
          ).bind(ende.toISOString(), staleDauer, s.id, user.id).run();
        }

        const gesamt = await totalHoursFor(env, user.gamertag);
        const heute = await todayHoursFor(env, user.gamertag);

        return json({ online: false, seit: null, dauer_std: dauer, gesamt_std: gesamt, heute_std: heute });
      }

      const startIso = nowIso();
      const code = "S-" + randHex(4).toUpperCase();

      await env.DB.prepare(
        `INSERT INTO sessions
          (user_id, gamertag, datum, start, status, quelle, session_code)
         VALUES (?, ?, ?, ?, 'ON', 'WEB', ?)`
      ).bind(user.id, user.gamertag, todayStr(), startIso, code).run();

      return json({ online: true, seit: startIso, dauer_std: 0 });
    }

    if (path === "/session/status" && method === "GET") {
      const open = await env.DB.prepare(
        "SELECT * FROM sessions WHERE user_id = ? AND status = 'ON' ORDER BY id DESC LIMIT 1"
      ).bind(user.id).first();

      const gesamt = await totalHoursFor(env, user.gamertag);
      const heute = await todayHoursFor(env, user.gamertag);

      return json({ online: !!open, seit: open ? open.start : null, gesamt_std: gesamt, heute_std: heute });
    }

    // ---- SPIELER-LISTE (für Zuweisungs-Auswahl) ----

    if (path === "/users/active" && method === "GET") {
      const { results } = await env.DB.prepare(
        "SELECT id, vorname, nachname, gamertag, avatar, punkte FROM users WHERE aktiv = 1 AND freigegeben = 1 ORDER BY vorname"
      ).all();
      return json({ users: results.map((u) => ({ ...u, avatar: avatarFor(u) })) });
    }

    // ---- RÄNGE ----

    if (path === "/ranks" && method === "GET") {
      const { results } = await env.DB.prepare("SELECT * FROM ranks ORDER BY level DESC").all();
      return json({ ranks: results });
    }

    if (path === "/ranks" && method === "POST") {
      if (!user.is_admin) return err("Nur für Admins.", 403);
      const { name, level, kann_aufgaben_zuweisen, kann_statistiken_sehen, kann_kalender_erstellen, farbe } = body;
      if (!name || !name.trim()) return err("Rangname fehlt.");
      if (name.trim().toLowerCase() === "leibeigener") return err('Der Rang "Leibeigener" existiert bereits als niedrigster Rang.');
      const existing = await env.DB.prepare("SELECT id FROM ranks WHERE name = ?").bind(name.trim()).first();
      if (existing) return err("Dieser Rang existiert bereits.");
      const res = await env.DB.prepare(
        `INSERT INTO ranks (name, level, kann_aufgaben_zuweisen, kann_statistiken_sehen, kann_kalender_erstellen, farbe) VALUES (?, ?, ?, ?, ?, ?)`
      )
        .bind(
          name.trim(),
          Math.max(1, parseInt(level) || 1),
          kann_aufgaben_zuweisen ? 1 : 0,
          kann_statistiken_sehen ? 1 : 0,
          kann_kalender_erstellen ? 1 : 0,
          farbe || "#f2c744"
        )
        .run();
      return json({ id: res.meta.last_row_id });
    }

    const rankUpdateMatch = path.match(/^\/ranks\/(\d+)$/);
    if (rankUpdateMatch && method === "POST") {
      if (!user.is_admin) return err("Nur für Admins.", 403);
      const id = rankUpdateMatch[1];
      const rank = await env.DB.prepare("SELECT * FROM ranks WHERE id = ?").bind(id).first();
      if (!rank) return err("Rang nicht gefunden.", 404);
      const { level, kann_aufgaben_zuweisen, kann_statistiken_sehen, kann_kalender_erstellen, farbe } = body;
      const isLeibeigener = rank.name === "Leibeigener";
      await env.DB.prepare(
        `UPDATE ranks SET level = ?, kann_aufgaben_zuweisen = ?, kann_statistiken_sehen = ?, kann_kalender_erstellen = ?, farbe = ? WHERE id = ?`
      )
        .bind(
          isLeibeigener ? 0 : Math.max(1, parseInt(level) || rank.level),
          kann_aufgaben_zuweisen ? 1 : 0,
          kann_statistiken_sehen ? 1 : 0,
          kann_kalender_erstellen ? 1 : 0,
          farbe || rank.farbe,
          id
        )
        .run();
      return json({ ok: true });
    }

    const rankDeleteMatch = path.match(/^\/ranks\/(\d+)$/);
    if (rankDeleteMatch && method === "DELETE") {
      if (!user.is_admin) return err("Nur für Admins.", 403);
      const id = rankDeleteMatch[1];
      const rank = await env.DB.prepare("SELECT * FROM ranks WHERE id = ?").bind(id).first();
      if (!rank) return err("Rang nicht gefunden.", 404);
      if (rank.name === "Leibeigener") return err('Der Rang "Leibeigener" kann nicht gelöscht werden.');
      const inUse = await env.DB.prepare("SELECT COUNT(*) AS c FROM users WHERE rank_id = ?").bind(id).first();
      if (inUse.c > 0) return err("Diesem Rang sind noch Spieler zugeordnet — erst umverteilen.");
      await env.DB.prepare("DELETE FROM ranks WHERE id = ?").bind(id).run();
      return json({ ok: true });
    }

    // ---- AUFGABEN ----

    if (path === "/tasks" && method === "GET") {
      const { results } = await env.DB.prepare("SELECT * FROM tasks ORDER BY id DESC LIMIT 200").all();
      return json({ tasks: await attachTaskAssignees(env, results) });
    }

    if (path === "/tasks" && method === "POST") {
      const { titel, prioritaet, zustaendig_user_id, zustaendig_user_ids, punkte, link } = body;
      if (!titel || !titel.trim()) return err("Aufgabentitel fehlt.");

      let ids = Array.isArray(zustaendig_user_ids) ? zustaendig_user_ids.map((x) => Number(x)).filter(Boolean) : [];
      if (!ids.length && zustaendig_user_id) ids = [Number(zustaendig_user_id)];

      let zId = null;
      let zName = null;
      let zugewiesenVon = null;
      let assignedTargets = [];
      if (ids.length) {
        if (!canAssign) return err("Keine Berechtigung, Aufgaben zuzuweisen.", 403);
        for (const uid of ids) {
          const target = await env.DB.prepare("SELECT * FROM users WHERE id = ? AND aktiv = 1 AND freigegeben = 1").bind(uid).first();
          if (!target) return err("Spieler nicht gefunden.", 404);
          assignedTargets.push(target);
        }
        zId = assignedTargets[0].id;
        zName = assignedTargets.length > 1
          ? assignedTargets.map((t) => `${t.vorname} ${t.nachname}`).join(" / ")
          : `${assignedTargets[0].vorname} ${assignedTargets[0].nachname}`;
        zugewiesenVon = user.id;
      }

      const pkt = user.is_admin ? Math.max(0, parseInt(punkte) || 0) : 0;
      const erwSek = Math.max(0, parseInt(body.erwartete_minuten) || 0) * 60;
      const linkWert = sanitizeLink(link);
      const datumWert = sanitizeDatum(body.datum);
      const zeitWert = sanitizeZeit(body.zeit);
      // Erwartete Zeit, Zuweisungs-IDs, Link UND geplanter Termin direkt in einem
      // Schritt ins "notiz"-Feld packen.
      const notizWert = packMeta("", { erw: erwSek, verb: 0, ids: assignedTargets.map((t) => t.id), link: linkWert, datum: datumWert, zeit: zeitWert, art: sanitizeArt(body.art) });

      const res = await env.DB.prepare(
        `INSERT INTO tasks (titel, zustaendig_user_id, zustaendig_name, zugewiesen_von, status, prioritaet, notiz, erstellt_am, erstellt_von, punkte)
         VALUES (?, ?, ?, ?, 'OFFEN', ?, ?, ?, ?, ?)`
      )
        .bind(titel.trim(), zId, zName, zugewiesenVon, prioritaet || "NORMAL", notizWert, nowIso(), user.id, pkt)
        .run();

      const newId = res.meta.last_row_id;
      const startInfo = (body.info || "").toString().trim().slice(0, 2000);
      if (startInfo) {
        await ensureTaskExtras(env);
        await env.DB.prepare("INSERT INTO task_infos (task_id, text, user_id, user_name, erstellt_am) VALUES (?, ?, ?, ?, ?)")
          .bind(newId, startInfo, user.id, meName, nowIso()).run();
      }
      if (ids.length) {
        await notifyMany(
          env,
          assignedTargets.map((t) => t.id),
          "AUFGABE_ZUGEWIESEN",
          "Neue Aufgabe zugewiesen",
          `${meName} hat dir „${titel.trim()}" zugewiesen.`,
          "aufgaben"
        );
      }
      return json({ id: newId });
    }

    // Admin/Berechtigte können eine Aufgabe JEDERZEIT neu zuweisen — auch wenn
    // bereits jemand zugewiesen ist oder sie freiwillig angenommen wurde. Die
    // erwartete/verbrauchte Zeit, der Link UND der geplante Termin im Meta-Feld
    // bleiben dabei unangetastet erhalten.
    const taskAssignMatch = path.match(/^\/tasks\/(\d+)\/zuweisen$/);
    if (taskAssignMatch && method === "POST") {
      if (!canAssign) return err("Keine Berechtigung.", 403);
      const id = taskAssignMatch[1];
      const task = await env.DB.prepare("SELECT * FROM tasks WHERE id = ?").bind(id).first();
      if (!task) return err("Aufgabe nicht gefunden.", 404);
      const { user_id, user_ids } = body;
      let ids = Array.isArray(user_ids) ? user_ids.map((x) => Number(x)).filter(Boolean) : [];
      if (!ids.length && user_id) ids = [Number(user_id)];
      let zId = null, zName = null;
      let assignedTargets = [];
      if (ids.length) {
        for (const uid of ids) {
          const target = await env.DB.prepare("SELECT * FROM users WHERE id = ? AND aktiv = 1 AND freigegeben = 1").bind(uid).first();
          if (!target) return err("Spieler nicht gefunden.", 404);
          assignedTargets.push(target);
        }
        zId = assignedTargets[0].id;
        zName = assignedTargets.length > 1
          ? assignedTargets.map((t) => `${t.vorname} ${t.nachname}`).join(" / ")
          : `${assignedTargets[0].vorname} ${assignedTargets[0].nachname}`;
      }
      await env.DB.prepare("UPDATE tasks SET zustaendig_user_id = ?, zustaendig_name = ?, zugewiesen_von = ? WHERE id = ?")
        .bind(zId, zName, user.id, id).run();
      await setTaskAssignees(env, id, assignedTargets.map((t) => t.id));
      if (assignedTargets.length) {
        await notifyMany(
          env,
          assignedTargets.map((t) => t.id),
          "AUFGABE_ZUGEWIESEN",
          "Aufgabe neu zugewiesen",
          `${meName} hat dir die Aufgabe „${task.titel}" zugewiesen.`,
          "aufgaben"
        );
      }
      return json({ ok: true });
    }

    // Admin/Berechtigte können den Link einer Aufgabe nachträglich ändern/entfernen.
    const taskLinkMatch = path.match(/^\/tasks\/(\d+)\/link$/);
    if (taskLinkMatch && method === "POST") {
      if (!canAssign) return err("Keine Berechtigung.", 403);
      const id = taskLinkMatch[1];
      const task = await env.DB.prepare("SELECT * FROM tasks WHERE id = ?").bind(id).first();
      if (!task) return err("Aufgabe nicht gefunden.", 404);
      const linkWert = sanitizeLink(body.link);
      await setTaskMeta(env, id, { link: linkWert });
      return json({ ok: true, link: linkWert });
    }

    // Admin/Berechtigte können den geplanten Termin (Datum + Uhrzeit) einer
    // Aufgabe nachträglich ändern/entfernen — z. B. direkt aus dem Zeitstrahl heraus.
    const taskTerminMatch = path.match(/^\/tasks\/(\d+)\/termin$/);
    if (taskTerminMatch && method === "POST") {
      if (!canAssign) return err("Keine Berechtigung.", 403);
      const id = taskTerminMatch[1];
      const task = await env.DB.prepare("SELECT * FROM tasks WHERE id = ?").bind(id).first();
      if (!task) return err("Aufgabe nicht gefunden.", 404);
      const datumWert = sanitizeDatum(body.datum);
      const zeitWert = sanitizeZeit(body.zeit);
      await setTaskMeta(env, id, { datum: datumWert, zeit: zeitWert });
      return json({ ok: true, datum: datumWert, zeit: zeitWert });
    }

    // Art der Aufgabe (Bauen / Blöcke farmen / Anderes) nachträglich ändern.
    const taskArtMatch = path.match(/^\/tasks\/(\d+)\/art$/);
    if (taskArtMatch && method === "POST") {
      const id = taskArtMatch[1];
      const task = await env.DB.prepare("SELECT * FROM tasks WHERE id = ?").bind(id).first();
      if (!task) return err("Aufgabe nicht gefunden.", 404);
      if (!canAssign && !user.is_admin && task.erstellt_von !== user.id) return err("Keine Berechtigung.", 403);
      const art = sanitizeArt(body.art);
      await setTaskMeta(env, id, { art });
      return json({ ok: true, art });
    }

    // Details einer Aufgabe: Infos + Schematics (mit Blockliste).
    const taskDetailsMatch = path.match(/^\/tasks\/(\d+)\/details$/);
    if (taskDetailsMatch && method === "GET") {
      await ensureTaskExtras(env);
      const id = taskDetailsMatch[1];
      const task = await env.DB.prepare("SELECT id FROM tasks WHERE id = ?").bind(id).first();
      if (!task) return err("Aufgabe nicht gefunden.", 404);
      const { results: infos } = await env.DB.prepare(
        "SELECT id, text, user_id, user_name, erstellt_am FROM task_infos WHERE task_id = ? ORDER BY id ASC"
      ).bind(id).all();
      const { results: schem } = await env.DB.prepare(
        "SELECT id, task_id, dateiname, format, groesse_x, groesse_y, groesse_z, bloecke_gesamt, bloecke_json, groesse_bytes, r2_key, (datei_b64 IS NOT NULL) AS hat_b64, hochgeladen_von, hochgeladen_name, hochgeladen_am FROM task_schematics WHERE task_id = ? ORDER BY id ASC"
      ).bind(id).all();
      const schematics = schem.map((r) => schematicOut({ ...r, datei_b64: r.hat_b64 ? "1" : null }));
      // Summe über alle Schematics der Aufgabe
      const summe = new Map();
      for (const sc of schematics) for (const [bid, n] of sc.bloecke) summe.set(bid, (summe.get(bid) || 0) + n);
      const bloeckeSumme = [...summe.entries()].sort((a, b) => b[1] - a[1]);
      return json({
        infos,
        schematics,
        bloecke_summe: bloeckeSumme,
        bloecke_gesamt: bloeckeSumme.reduce((t, [, n]) => t + n, 0),
      });
    }

    // Info zur Aufgabe hinzufügen — darf jeder.
    const taskInfoAddMatch = path.match(/^\/tasks\/(\d+)\/infos$/);
    if (taskInfoAddMatch && method === "POST") {
      await ensureTaskExtras(env);
      const id = taskInfoAddMatch[1];
      const task = await env.DB.prepare("SELECT * FROM tasks WHERE id = ?").bind(id).first();
      if (!task) return err("Aufgabe nicht gefunden.", 404);
      const text = (body.text || "").toString().trim().slice(0, 2000);
      if (!text) return err("Bitte eine Info eingeben.");
      const res = await env.DB.prepare("INSERT INTO task_infos (task_id, text, user_id, user_name, erstellt_am) VALUES (?, ?, ?, ?, ?)")
        .bind(id, text, user.id, meName, nowIso()).run();
      await notifyMany(
        env,
        [...(await taskAssigneeIds(env, id)), task.erstellt_von].filter((x) => x && x !== user.id),
        "AUFGABE_INFO",
        "Neue Info zur Aufgabe",
        `${meName} hat bei „${task.titel}" eine Info hinzugefügt.`,
        "aufgaben"
      );
      return json({ id: res.meta.last_row_id });
    }

    const taskInfoDelMatch = path.match(/^\/tasks\/infos\/(\d+)$/);
    if (taskInfoDelMatch && method === "DELETE") {
      await ensureTaskExtras(env);
      const info = await env.DB.prepare("SELECT * FROM task_infos WHERE id = ?").bind(taskInfoDelMatch[1]).first();
      if (!info) return err("Info nicht gefunden.", 404);
      if (info.user_id !== user.id && !user.is_admin && !canAssign) return err("Keine Berechtigung.", 403);
      await env.DB.prepare("DELETE FROM task_infos WHERE id = ?").bind(info.id).run();
      return json({ ok: true });
    }

    // Schematic an eine Aufgabe hängen — darf jeder. Der Browser liest die Datei
    // mit public/schematic-reader.js aus und schickt die fertige Blockliste mit.
    const taskSchemAddMatch = path.match(/^\/tasks\/(\d+)\/schematics$/);
    if (taskSchemAddMatch && method === "POST") {
      await ensureTaskExtras(env);
      const id = taskSchemAddMatch[1];
      const task = await env.DB.prepare("SELECT * FROM tasks WHERE id = ?").bind(id).first();
      if (!task) return err("Aufgabe nicht gefunden.", 404);
      if (!contentType.includes("multipart/form-data")) return err("Ungültige Anfrage.");
      const form = await request.formData();
      const file = form.get("datei");
      if (!file || typeof file === "string") return err("Keine Datei ausgewählt.");
      if (file.size > 50 * 1024 * 1024) return err("Datei zu groß (max. 50 MB).");
      const safeName = sanitizeDateiname(file.name);
      if (!/\.(litematic|schem|nbt)$/i.test(safeName)) return err("Erlaubt sind .litematic, .schem und .nbt.");
      const bloecke = cleanBloecke(form.get("bloecke"));
      if (!bloecke) return err("Die Blockliste konnte nicht gelesen werden.");
      const gesamt = bloecke.reduce((t, [, n]) => t + n, 0);
      const dim = (k) => Math.max(0, Math.min(100000, parseInt(form.get(k)) || 0));
      const format = ["litematic", "schem", "nbt"].includes(form.get("format")) ? form.get("format") : "";

      let r2Key = null, b64 = null;
      if (env.FILES) {
        r2Key = `schematic-${Date.now()}-${randHex(6)}-${safeName}`;
        await env.FILES.put(r2Key, file.stream(), { httpMetadata: { contentType: "application/octet-stream" } });
      } else if (file.size <= MAX_SCHEMATIC_D1_BYTES) {
        b64 = bytesToB64(new Uint8Array(await file.arrayBuffer()));
      }
      const res = await env.DB.prepare(
        `INSERT INTO task_schematics (task_id, dateiname, format, groesse_x, groesse_y, groesse_z, bloecke_gesamt, bloecke_json, groesse_bytes, r2_key, datei_b64, hochgeladen_von, hochgeladen_name, hochgeladen_am)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(id, safeName, format, dim("gx"), dim("gy"), dim("gz"), gesamt, JSON.stringify(bloecke), file.size, r2Key, b64, user.id, meName, nowIso()).run();
      await notifyMany(
        env,
        [...(await taskAssigneeIds(env, id)), task.erstellt_von].filter((x) => x && x !== user.id),
        "AUFGABE_SCHEMATIC",
        "Neues Schematic an Aufgabe",
        `${meName} hat bei „${task.titel}" ein Schematic hinzugefügt (${gesamt.toLocaleString("de-DE")} Blöcke).`,
        "aufgaben"
      );
      return json({ id: res.meta.last_row_id, gesamt, sorten: bloecke.length, datei_gespeichert: !!(r2Key || b64) });
    }

    const taskSchemDlMatch = path.match(/^\/tasks\/schematics\/(\d+)\/download$/);
    if (taskSchemDlMatch && method === "GET") {
      await ensureTaskExtras(env);
      const r = await env.DB.prepare("SELECT * FROM task_schematics WHERE id = ?").bind(taskSchemDlMatch[1]).first();
      if (!r) return err("Schematic nicht gefunden.", 404);
      let body2 = null;
      if (r.r2_key && env.FILES) {
        const obj = await env.FILES.get(r.r2_key);
        if (obj) body2 = obj.body;
      } else if (r.datei_b64) {
        body2 = b64ToBytes(r.datei_b64);
      }
      if (!body2) return err("Die Datei ist nicht gespeichert (nur die Blockliste).", 404);
      return new Response(body2, {
        headers: {
          "content-type": "application/octet-stream",
          "content-disposition": `attachment; filename="${r.dateiname.replace(/"/g, "")}"`,
        },
      });
    }

    const taskSchemDelMatch = path.match(/^\/tasks\/schematics\/(\d+)$/);
    if (taskSchemDelMatch && method === "DELETE") {
      await ensureTaskExtras(env);
      const r = await env.DB.prepare("SELECT * FROM task_schematics WHERE id = ?").bind(taskSchemDelMatch[1]).first();
      if (!r) return err("Schematic nicht gefunden.", 404);
      if (r.hochgeladen_von !== user.id && !user.is_admin && !canAssign) return err("Keine Berechtigung.", 403);
      if (r.r2_key && env.FILES) await env.FILES.delete(r.r2_key);
      await env.DB.prepare("DELETE FROM task_schematics WHERE id = ?").bind(r.id).run();
      return json({ ok: true });
    }

    const taskAcceptMatch = path.match(/^\/tasks\/(\d+)\/annehmen$/);
    if (taskAcceptMatch && method === "POST") {
      const id = taskAcceptMatch[1];
      const task = await env.DB.prepare("SELECT * FROM tasks WHERE id = ?").bind(id).first();
      if (!task) return err("Aufgabe nicht gefunden.", 404);
      if (task.status !== "OFFEN") return err("Nur offene Aufgaben können angenommen werden.");
      if (await isAssignedToTask(env, task, user.id)) return err("Du bist dieser Aufgabe bereits zugewiesen.");

      const currentIds = await taskAssigneeIds(env, id);
      const newIds = [...currentIds, user.id];
      await setTaskAssignees(env, id, newIds);
      const alleZugewiesenen = await getTaskAssignees(env, id);
      const zName = alleZugewiesenen.map((a) => `${a.vorname} ${a.nachname}`).join(" / ");
      await env.DB.prepare("UPDATE tasks SET zustaendig_user_id = ?, zustaendig_name = ? WHERE id = ?")
        .bind(task.zustaendig_user_id || user.id, zName, id)
        .run();

      await notifyMany(
        env,
        [...currentIds, task.zugewiesen_von, task.erstellt_von].filter((x) => x && x !== user.id),
        "AUFGABE_ZUGEWIESEN",
        "Aufgabe angenommen",
        `${meName} hat sich die offene Aufgabe „${task.titel}" freiwillig geschnappt.`,
        "aufgaben"
      );
      return json({ ok: true });
    }

    const taskStartMatch = path.match(/^\/tasks\/(\d+)\/start$/);
    if (taskStartMatch && method === "POST") {
      const id = taskStartMatch[1];
      const task = await env.DB.prepare("SELECT * FROM tasks WHERE id = ?").bind(id).first();
      if (!task) return err("Aufgabe nicht gefunden.", 404);
      if (task.status !== "OFFEN") return err("Aufgabe kann nicht gestartet werden.");
      const hatZuweisung = task.zustaendig_user_id || (await taskAssigneeIds(env, id)).length > 0;
      if (hatZuweisung && !(await isAssignedToTask(env, task, user.id)) && !canAssign) {
        return err("Diese Aufgabe ist bereits jemand anderem zugewiesen.", 403);
      }
      await env.DB.prepare(
        "UPDATE tasks SET status = 'LAEUFT', start_zeit = ?, zustaendig_user_id = ?, zustaendig_name = ? WHERE id = ?"
      )
        .bind(nowIso(), task.zustaendig_user_id || user.id, task.zustaendig_name || meName, id)
        .run();
      if (!hatZuweisung) await setTaskAssignees(env, id, [user.id]);
      return json({ ok: true });
    }

    const taskPauseMatch = path.match(/^\/tasks\/(\d+)\/pause$/);
    if (taskPauseMatch && method === "POST") {
      const id = taskPauseMatch[1];
      const task = await env.DB.prepare("SELECT * FROM tasks WHERE id = ?").bind(id).first();
      if (!task) return err("Aufgabe nicht gefunden.", 404);
      if (task.status !== "LAEUFT") return err("Nur laufende Aufgaben können pausiert werden.");
      if (!(await isAssignedToTask(env, task, user.id)) && !canAssign) return err("Keine Berechtigung.", 403);
      const { verb } = unpackMeta(task.notiz);
      const zusatz = task.start_zeit ? Math.max(0, (Date.now() - new Date(task.start_zeit).getTime()) / 1000) : 0;
      const neuerVerb = Math.round(verb + zusatz);
      await setTaskMeta(env, id, { verb: neuerVerb });
      await env.DB.prepare("UPDATE tasks SET status = 'PAUSIERT' WHERE id = ?").bind(id).run();
      return json({ ok: true });
    }

    const taskResumeMatch = path.match(/^\/tasks\/(\d+)\/resume$/);
    if (taskResumeMatch && method === "POST") {
      const id = taskResumeMatch[1];
      const task = await env.DB.prepare("SELECT * FROM tasks WHERE id = ?").bind(id).first();
      if (!task) return err("Aufgabe nicht gefunden.", 404);
      if (task.status !== "PAUSIERT") return err("Nur pausierte Aufgaben können fortgesetzt werden.");
      if (!(await isAssignedToTask(env, task, user.id)) && !canAssign) return err("Keine Berechtigung.", 403);
      await env.DB.prepare("UPDATE tasks SET status = 'LAEUFT', start_zeit = ? WHERE id = ?")
        .bind(nowIso(), id)
        .run();
      return json({ ok: true });
    }

    const taskCompleteMatch = path.match(/^\/tasks\/(\d+)\/complete$/);
    if (taskCompleteMatch && method === "POST") {
      const id = taskCompleteMatch[1];
      const task = await env.DB.prepare("SELECT * FROM tasks WHERE id = ?").bind(id).first();
      if (!task) return err("Aufgabe nicht gefunden.", 404);
      if (!(await isAssignedToTask(env, task, user.id)) && !canAssign) return err("Keine Berechtigung.", 403);
      const { verb } = unpackMeta(task.notiz);
      let verbrauchte = verb;
      if (task.status === "LAEUFT" && task.start_zeit) {
        verbrauchte += Math.max(0, (Date.now() - new Date(task.start_zeit).getTime()) / 1000);
      }
      await setTaskMeta(env, id, { verb: Math.round(verbrauchte) });
      await env.DB.prepare("UPDATE tasks SET status = 'ERLEDIGT', end_zeit = ? WHERE id = ?")
        .bind(nowIso(), id)
        .run();
      const assignees = await getTaskAssignees(env, id);
      const empfaenger = task.zustaendig_user_id || user.id;
      await verteilePunkte(env, task.punkte, assignees, empfaenger);
      await notifyMany(
        env,
        [task.zugewiesen_von, task.erstellt_von].filter((x) => x && x !== user.id),
        "AUFGABE_ERLEDIGT",
        "Aufgabe erledigt",
        `${meName} hat „${task.titel}" erledigt.${task.punkte ? ` (+${task.punkte} Punkte)` : ""}`,
        "aufgaben"
      );
      return json({ ok: true });
    }

    const taskDeleteMatch = path.match(/^\/tasks\/(\d+)$/);
    if (taskDeleteMatch && method === "DELETE") {
      const id = taskDeleteMatch[1];
      const task = await env.DB.prepare("SELECT * FROM tasks WHERE id = ?").bind(id).first();
      if (!task) return err("Aufgabe nicht gefunden.", 404);
      if (!user.is_admin && task.erstellt_von !== user.id) return err("Keine Berechtigung.", 403);
      await ensureTaskExtras(env);
      const { results: schemFiles } = await env.DB.prepare("SELECT r2_key FROM task_schematics WHERE task_id = ?").bind(id).all();
      for (const f of schemFiles) if (f.r2_key && env.FILES) await env.FILES.delete(f.r2_key);
      await env.DB.prepare("DELETE FROM task_schematics WHERE task_id = ?").bind(id).run();
      await env.DB.prepare("DELETE FROM task_infos WHERE task_id = ?").bind(id).run();
      await env.DB.prepare("DELETE FROM tasks WHERE id = ?").bind(id).run();
      return json({ ok: true });
    }

    // ---- PUNKTE-SHOP ----

    if (path === "/shop/items" && method === "GET") {
      const q = user.is_admin
        ? "SELECT * FROM shop_items ORDER BY aktiv DESC, id DESC"
        : "SELECT * FROM shop_items WHERE aktiv = 1 ORDER BY kosten ASC";
      const { results } = await env.DB.prepare(q).all();
      return json({ items: results });
    }

    if (path === "/shop/items" && method === "POST") {
      if (!user.is_admin) return err("Nur der Admin kann Angebote erstellen.", 403);
      const { titel, beschreibung, kosten } = body;
      if (!titel || !titel.trim()) return err("Titel fehlt.");
      const k = parseInt(kosten);
      if (!k || k <= 0) return err("Bitte gültige Punktekosten angeben.");
      const res = await env.DB.prepare(
        `INSERT INTO shop_items (titel, beschreibung, kosten, aktiv, erstellt_von, erstellt_am) VALUES (?, ?, ?, 1, ?, ?)`
      )
        .bind(titel.trim(), (beschreibung || "").trim(), k, user.id, nowIso())
        .run();
      return json({ id: res.meta.last_row_id });
    }

    const shopToggleMatch = path.match(/^\/shop\/items\/(\d+)\/toggle$/);
    if (shopToggleMatch && method === "POST") {
      if (!user.is_admin) return err("Nur für Admins.", 403);
      const id = shopToggleMatch[1];
      const item = await env.DB.prepare("SELECT * FROM shop_items WHERE id = ?").bind(id).first();
      if (!item) return err("Angebot nicht gefunden.", 404);
      await env.DB.prepare("UPDATE shop_items SET aktiv = ? WHERE id = ?").bind(item.aktiv ? 0 : 1, id).run();
      return json({ ok: true });
    }

    const shopDeleteMatch = path.match(/^\/shop\/items\/(\d+)$/);
    if (shopDeleteMatch && method === "DELETE") {
      if (!user.is_admin) return err("Nur für Admins.", 403);
      await env.DB.prepare("DELETE FROM shop_items WHERE id = ?").bind(shopDeleteMatch[1]).run();
      return json({ ok: true });
    }

    const shopBuyMatch = path.match(/^\/shop\/items\/(\d+)\/kaufen$/);
    if (shopBuyMatch && method === "POST") {
      const id = shopBuyMatch[1];
      const item = await env.DB.prepare("SELECT * FROM shop_items WHERE id = ? AND aktiv = 1").bind(id).first();
      if (!item) return err("Angebot nicht gefunden oder nicht mehr verfügbar.", 404);
      if ((user.punkte || 0) < item.kosten) return err("Nicht genug Punkte für dieses Angebot.");
      await addPunkte(env, user.id, -item.kosten);
      const res = await env.DB.prepare(
        `INSERT INTO shop_kaeufe (item_id, item_titel, kosten, user_id, user_name, status, erstellt_am)
         VALUES (?, ?, ?, ?, ?, 'OFFEN', ?)`
      )
        .bind(item.id, item.titel, item.kosten, user.id, meName, nowIso())
        .run();
      await notifyAdmins(
        env,
        "SHOP_KAUF",
        "Neue Bestellung im Punkte-Shop",
        `${meName} hat „${item.titel}" für ${item.kosten} Punkte gekauft.`,
        "shop",
        user.id
      );
      return json({ id: res.meta.last_row_id });
    }

    if (path === "/shop/kaeufe" && method === "GET") {
      const q = user.is_admin
        ? "SELECT * FROM shop_kaeufe ORDER BY status ASC, id DESC LIMIT 300"
        : "SELECT * FROM shop_kaeufe WHERE user_id = ? ORDER BY id DESC LIMIT 100";
      const stmt = user.is_admin ? env.DB.prepare(q) : env.DB.prepare(q).bind(user.id);
      const { results } = await stmt.all();
      return json({ kaeufe: results });
    }

    const shopFulfilMatch = path.match(/^\/shop\/kaeufe\/(\d+)\/erledigt$/);
    if (shopFulfilMatch && method === "POST") {
      if (!user.is_admin) return err("Nur für Admins.", 403);
      const id = shopFulfilMatch[1];
      const kauf = await env.DB.prepare("SELECT * FROM shop_kaeufe WHERE id = ?").bind(id).first();
      if (!kauf) return err("Bestellung nicht gefunden.", 404);
      await env.DB.prepare("UPDATE shop_kaeufe SET status = 'ABGESCHLOSSEN' WHERE id = ?").bind(id).run();
      await notify(env, kauf.user_id, "SHOP_ERLEDIGT", "Bestellung ausgeliefert", `Deine Bestellung „${kauf.item_titel}" wurde vom Admin freigegeben.`, "shop");
      return json({ ok: true });
    }

    // ---- KALENDER ----

    if (path === "/kalender" && method === "GET") {
      const { results: eintraege } = await env.DB.prepare(
        "SELECT * FROM kalender_eintraege ORDER BY datum ASC, zeit ASC LIMIT 300"
      ).all();
      const out = [];
      for (const e of eintraege) {
        const { base: beschreibungBase, erw } = unpackMeta(e.beschreibung);
        const basis = { ...e, beschreibung: beschreibungBase, erwartete_sekunden: erw };
        if (e.typ === "EVENT") {
          const { results: votes } = await env.DB.prepare(
            "SELECT user_id, antwort, user_name FROM kalender_abstimmung WHERE entry_id = ?"
          ).bind(e.id).all();
          out.push({
            ...basis,
            votes,
            zeit_count: votes.filter((v) => v.antwort === "ZEIT").length,
            keine_zeit_count: votes.filter((v) => v.antwort === "KEINE_ZEIT").length,
            meine_stimme: (votes.find((v) => v.user_id === user.id) || {}).antwort || null,
          });
        } else {
          out.push(basis);
        }
      }
      return json({ eintraege: out });
    }

    if (path === "/kalender" && method === "POST") {
      if (!canKalender) return err("Dafür fehlt dir die Berechtigung.", 403);
      const { typ, titel, beschreibung, datum, zeit } = body;
      if (!titel || !titel.trim()) return err("Titel fehlt.");
      if (!datum) return err("Datum fehlt.");
      const t = typ === "EVENT" ? "EVENT" : "EINTRAG";
      const erwSek = Math.max(0, parseInt(body.erwartete_minuten) || 0) * 60;
      // Dauer wird hinter der eigentlichen Beschreibung (unsichtbar) mitgespeichert —
      // genau wie bei Aufgaben/Gebäuden, damit keine D1-Migration nötig ist.
      const beschreibungWert = packMeta((beschreibung || "").trim(), { erw: erwSek });
      const res = await env.DB.prepare(
        `INSERT INTO kalender_eintraege (typ, titel, beschreibung, datum, zeit, erstellt_von, ersteller_name, erstellt_am)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(t, titel.trim(), beschreibungWert, datum, zeit || null, user.id, meName, nowIso())
        .run();

      if (t === "EVENT") {
        const { results: alle } = await env.DB.prepare("SELECT id FROM users WHERE aktiv = 1 AND freigegeben = 1").all();
        await notifyMany(
          env,
          alle.map((u) => u.id).filter((id) => id !== user.id),
          "EVENT_NEU",
          "Neues Event: " + titel.trim(),
          `${meName} hat ein Event für den ${datum}${zeit ? " um " + zeit + " Uhr" : ""} erstellt. Stimm ab, ob du Zeit hast!`,
          "kalender"
        );
      }
      return json({ id: res.meta.last_row_id });
    }

    const kalenderDeleteMatch = path.match(/^\/kalender\/(\d+)$/);
    if (kalenderDeleteMatch && method === "DELETE") {
      const id = kalenderDeleteMatch[1];
      const entry = await env.DB.prepare("SELECT * FROM kalender_eintraege WHERE id = ?").bind(id).first();
      if (!entry) return err("Eintrag nicht gefunden.", 404);
      if (!user.is_admin && entry.erstellt_von !== user.id) return err("Keine Berechtigung.", 403);
      await env.DB.prepare("DELETE FROM kalender_abstimmung WHERE entry_id = ?").bind(id).run();
      await env.DB.prepare("DELETE FROM kalender_eintraege WHERE id = ?").bind(id).run();
      return json({ ok: true });
    }

    const kalenderVoteMatch = path.match(/^\/kalender\/(\d+)\/vote$/);
    if (kalenderVoteMatch && method === "POST") {
      const id = kalenderVoteMatch[1];
      const entry = await env.DB.prepare("SELECT * FROM kalender_eintraege WHERE id = ? AND typ = 'EVENT'").bind(id).first();
      if (!entry) return err("Event nicht gefunden.", 404);
      const { antwort } = body;
      if (!["ZEIT", "KEINE_ZEIT"].includes(antwort)) return err("Ungültige Abstimmung.");
      await env.DB.prepare(
        `INSERT INTO kalender_abstimmung (entry_id, user_id, antwort, user_name) VALUES (?, ?, ?, ?)
         ON CONFLICT(entry_id, user_id) DO UPDATE SET antwort = excluded.antwort, user_name = excluded.user_name`
      )
        .bind(id, user.id, antwort, meName)
        .run();
      return json({ ok: true });
    }

    // ---- BENACHRICHTIGUNGEN ----

    if (path === "/notifications" && method === "GET") {
      const { results } = await env.DB.prepare(
        "SELECT * FROM benachrichtigungen WHERE user_id = ? ORDER BY id DESC LIMIT 50"
      ).bind(user.id).all();
      return json({ notifications: results });
    }

    if (path === "/notifications/count" && method === "GET") {
      const row = await env.DB.prepare("SELECT COUNT(*) AS c FROM benachrichtigungen WHERE user_id = ? AND gelesen = 0").bind(user.id).first();
      return json({ unread: row.c || 0 });
    }

    if (path === "/notifications/read-all" && method === "POST") {
      await env.DB.prepare("UPDATE benachrichtigungen SET gelesen = 1 WHERE user_id = ? AND gelesen = 0").bind(user.id).run();
      return json({ ok: true });
    }

    const notifReadMatch = path.match(/^\/notifications\/(\d+)\/read$/);
    if (notifReadMatch && method === "POST") {
      await env.DB.prepare("UPDATE benachrichtigungen SET gelesen = 1 WHERE id = ? AND user_id = ?")
        .bind(notifReadMatch[1], user.id).run();
      return json({ ok: true });
    }

    // ---- DOKUMENTE & DATEIEN ----

    if (path === "/dateien" && method === "GET") {
      const { results } = await env.DB.prepare(
        "SELECT id, dateiname, beschreibung, groesse_bytes, content_type, hochgeladen_name, hochgeladen_am FROM dateien ORDER BY id DESC"
      ).all();
      return json({ dateien: results });
    }

    if (path === "/dateien/upload" && method === "POST") {
      if (!user.is_admin) return err("Nur der Admin kann Dateien hochladen.", 403);
      if (!env.FILES) return err("Datei-Speicher (R2) ist nicht eingerichtet. Siehe README.md.", 500);
      if (!contentType.includes("multipart/form-data")) return err("Ungültige Anfrage.");
      const form = await request.formData();
      const file = form.get("datei");
      if (!file || typeof file === "string") return err("Keine Datei ausgewählt.");
      if (file.size > 100 * 1024 * 1024) return err("Datei zu groß (max. 100 MB).");
      const beschreibung = (form.get("beschreibung") || "").toString().slice(0, 500);
      const safeName = sanitizeDateiname(file.name);
      const r2Key = `${Date.now()}-${randHex(6)}-${safeName}`;
      await env.FILES.put(r2Key, file.stream(), {
        httpMetadata: { contentType: file.type || "application/octet-stream" },
      });
      const res = await env.DB.prepare(
        `INSERT INTO dateien (dateiname, beschreibung, groesse_bytes, content_type, r2_key, hochgeladen_von, hochgeladen_name, hochgeladen_am)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(safeName, beschreibung, file.size, file.type || "application/octet-stream", r2Key, user.id, meName, nowIso())
        .run();
      await notifyAllActive(
        env,
        "DATEI_NEU",
        "Neues Dokument verfügbar",
        `${meName} hat „${safeName}" hochgeladen.`,
        "dateien",
        user.id
      );
      return json({ id: res.meta.last_row_id });
    }

    const dateiDownloadMatch = path.match(/^\/dateien\/(\d+)\/download$/);
    if (dateiDownloadMatch && method === "GET") {
      if (!env.FILES) return err("Datei-Speicher (R2) ist nicht eingerichtet.", 500);
      const datei = await env.DB.prepare("SELECT * FROM dateien WHERE id = ?").bind(dateiDownloadMatch[1]).first();
      if (!datei) return err("Datei nicht gefunden.", 404);
      const obj = await env.FILES.get(datei.r2_key);
      if (!obj) return err("Datei nicht mehr im Speicher vorhanden.", 404);
      return new Response(obj.body, {
        headers: {
          "content-type": datei.content_type || "application/octet-stream",
          "content-disposition": `attachment; filename="${datei.dateiname.replace(/"/g, "")}"`,
          "content-length": String(datei.groesse_bytes),
        },
      });
    }

    const dateiDeleteMatch = path.match(/^\/dateien\/(\d+)$/);
    if (dateiDeleteMatch && method === "DELETE") {
      if (!user.is_admin) return err("Nur der Admin kann Dateien löschen.", 403);
      const datei = await env.DB.prepare("SELECT * FROM dateien WHERE id = ?").bind(dateiDeleteMatch[1]).first();
      if (!datei) return err("Datei nicht gefunden.", 404);
      if (env.FILES) await env.FILES.delete(datei.r2_key);
      await env.DB.prepare("DELETE FROM dateien WHERE id = ?").bind(dateiDeleteMatch[1]).run();
      return json({ ok: true });
    }

    // ---- ZEITLOG ----

    // Aktivitätsüberblick: was ist in den letzten Tagen passiert?
    if (path === "/aktivitaet" && method === "GET") {
      await ensureTaskExtras(env);
      const tage = Math.min(60, Math.max(1, parseInt(url.searchParams.get("tage")) || 14));
      const seit = new Date(Date.now() - tage * 86400000).toISOString();
      const ev = [];
      const name = (r) => [r.vorname, r.nachname].filter(Boolean).join(" ") || r.gamertag || "?";
      const { results: neu } = await env.DB.prepare(
        "SELECT t.id, t.titel, t.notiz, t.erstellt_am, u.vorname, u.nachname FROM tasks t LEFT JOIN users u ON u.id = t.erstellt_von WHERE t.erstellt_am >= ? ORDER BY t.id DESC LIMIT 100"
      ).bind(seit).all();
      for (const r of neu) ev.push({ typ: "AUFGABE_NEU", zeit: r.erstellt_am, wer: name(r), titel: r.titel, art: unpackMeta(r.notiz).art || "ANDERES", task_id: r.id });
      const { results: fertig } = await env.DB.prepare(
        "SELECT id, titel, notiz, end_zeit, zustaendig_name FROM tasks WHERE status = 'ERLEDIGT' AND end_zeit >= ? ORDER BY end_zeit DESC LIMIT 100"
      ).bind(seit).all();
      for (const r of fertig) ev.push({ typ: "AUFGABE_ERLEDIGT", zeit: r.end_zeit, wer: r.zustaendig_name || "", titel: r.titel, art: unpackMeta(r.notiz).art || "ANDERES", task_id: r.id });
      const { results: infos } = await env.DB.prepare(
        "SELECT i.id, i.text, i.user_name, i.erstellt_am, t.id AS task_id, t.titel, t.notiz FROM task_infos i JOIN tasks t ON t.id = i.task_id WHERE i.erstellt_am >= ? ORDER BY i.id DESC LIMIT 100"
      ).bind(seit).all();
      for (const r of infos) ev.push({ typ: "INFO", zeit: r.erstellt_am, wer: r.user_name || "?", titel: r.titel, detail: String(r.text).slice(0, 140), art: unpackMeta(r.notiz).art || "ANDERES", task_id: r.task_id });
      const { results: schems } = await env.DB.prepare(
        "SELECT s.id, s.dateiname, s.bloecke_gesamt, s.hochgeladen_name, s.hochgeladen_am, t.id AS task_id, t.titel, t.notiz FROM task_schematics s JOIN tasks t ON t.id = s.task_id WHERE s.hochgeladen_am >= ? ORDER BY s.id DESC LIMIT 100"
      ).bind(seit).all();
      for (const r of schems) ev.push({ typ: "SCHEMATIC", zeit: r.hochgeladen_am, wer: r.hochgeladen_name || "?", titel: r.titel, detail: `${r.dateiname} · ${r.bloecke_gesamt} Blöcke`, art: unpackMeta(r.notiz).art || "ANDERES", task_id: r.task_id });
      const { results: sess } = await env.DB.prepare(
        "SELECT s.gamertag, s.ende, s.dauer_std, u.vorname, u.nachname FROM sessions s LEFT JOIN users u ON u.id = s.user_id WHERE s.status = 'OFF' AND s.ende >= ? ORDER BY s.id DESC LIMIT 100"
      ).bind(seit).all();
      for (const r of sess) ev.push({ typ: "ONLINE", zeit: r.ende, wer: name(r), titel: "", detail: `${(r.dauer_std || 0).toFixed(2)} Std. online` });
      ev.sort((a, b) => String(b.zeit).localeCompare(String(a.zeit)));
      return json({ eintraege: ev.slice(0, 250) });
    }

    // Wochenüberblick: Online-Zeit und Aktivität pro Tag (start = Montag, YYYY-MM-DD)
    if (path === "/woche" && method === "GET") {
      await ensureTaskExtras(env);
      const start = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("start") || "") ? url.searchParams.get("start") : null;
      if (!start) return err("Startdatum fehlt.");
      const tageListe = [];
      for (let i = 0; i < 7; i++) {
        const d = new Date(start + "T12:00:00Z");
        d.setUTCDate(d.getUTCDate() + i);
        tageListe.push(d.toISOString().slice(0, 10));
      }
      const ende = tageListe[6];
      const { results: sess } = await env.DB.prepare(
        "SELECT user_id, gamertag, datum, dauer_std FROM sessions WHERE status = 'OFF' AND datum >= ? AND datum <= ?"
      ).bind(start, ende).all();
      const bis = ende + "T23:59:59.999Z";
      const von = start + "T00:00:00.000Z";
      const zaehle = async (sql) => (await env.DB.prepare(sql).bind(von, bis).all()).results;
      const erledigt = await zaehle("SELECT end_zeit AS z FROM tasks WHERE status = 'ERLEDIGT' AND end_zeit >= ? AND end_zeit <= ?");
      const infos = await zaehle("SELECT erstellt_am AS z FROM task_infos WHERE erstellt_am >= ? AND erstellt_am <= ?");
      const schems = await zaehle("SELECT hochgeladen_am AS z, bloecke_gesamt AS b FROM task_schematics WHERE hochgeladen_am >= ? AND hochgeladen_am <= ?");
      const tage = tageListe.map((datum) => ({
        datum,
        std_gesamt: sess.filter((x) => x.datum === datum).reduce((t, x) => t + (x.dauer_std || 0), 0),
        std_ich: sess.filter((x) => x.datum === datum && x.user_id === user.id).reduce((t, x) => t + (x.dauer_std || 0), 0),
        erledigt: erledigt.filter((x) => String(x.z).slice(0, 10) === datum).length,
        infos: infos.filter((x) => String(x.z).slice(0, 10) === datum).length,
        schematics: schems.filter((x) => String(x.z).slice(0, 10) === datum).length,
      }));
      const proSpieler = new Map();
      for (const x of sess) proSpieler.set(x.gamertag, (proSpieler.get(x.gamertag) || 0) + (x.dauer_std || 0));
      const top = [...proSpieler.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([gamertag, std]) => ({ gamertag, std }));
      return json({
        tage,
        top,
        summe: {
          std_gesamt: tage.reduce((t, x) => t + x.std_gesamt, 0),
          std_ich: tage.reduce((t, x) => t + x.std_ich, 0),
          erledigt: erledigt.length,
          infos: infos.length,
          schematics: schems.length,
          bloecke: schems.reduce((t, x) => t + (x.b || 0), 0),
        },
      });
    }

    if (path === "/zeitlog" && method === "GET") {
      const { results } = await env.DB.prepare(
        "SELECT * FROM sessions WHERE status = 'OFF' ORDER BY id DESC LIMIT 300"
      ).all();
      return json({ zeitlog: results });
    }

    if (path === "/zeitlog/export" && method === "GET") {
      const { results } = await env.DB.prepare(
        "SELECT * FROM sessions WHERE status = 'OFF' ORDER BY id DESC"
      ).all();
      const header = "Datum,Gamertag,Start,Ende,Dauer_Std,Session-ID\n";
      const rows = results
        .map((r) => `${r.datum},${r.gamertag},${r.start},${r.ende},${(r.dauer_std || 0).toFixed(2)},${r.session_code || ""}`)
        .join("\n");
      return new Response(header + rows, {
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": 'attachment; filename="zeitlog.csv"',
        },
      });
    }

    // ---- LEADERBOARD ----

    if (path === "/leaderboard" && method === "GET") {
      const { results: users } = await env.DB.prepare("SELECT * FROM users WHERE aktiv = 1 AND freigegeben = 1").all();
      const rows = [];
      for (const u of users) {
        const gesamt = await totalHoursFor(env, u.gamertag);
        if (gesamt <= 0) continue;
        const sessRow = await env.DB.prepare(
          "SELECT COUNT(*) AS c FROM sessions WHERE gamertag = ? AND status = 'OFF'"
        )
          .bind(u.gamertag)
          .first();
        const heute = await todayHoursFor(env, u.gamertag);
        const open = await openSessionFor(env, u.gamertag);
        rows.push({
          gamertag: u.gamertag,
          name: `${u.vorname} ${u.nachname}`,
          avatar: avatarFor(u),
          gesamt_std: gesamt,
          sessions: sessRow.c,
          avg_std: sessRow.c ? gesamt / sessRow.c : 0,
          heute_std: heute,
          status: open ? "ON" : "OFF",
          via_mc: !!(open && open.quelle === "MC"),
          punkte: u.punkte || 0,
          badge: badgeFor(gesamt).current,
        });
      }
      rows.sort((a, b) => b.gesamt_std - a.gesamt_std);
      rows.forEach((r, i) => (r.rang = i + 1));
      return json({ leaderboard: rows });
    }

    // ---- STATISTIK (Wochendiagramm) ----

    if (path === "/stats/weekly" && method === "GET") {
      const days = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        days.push(d.toISOString().slice(0, 10));
      }
      const out = [];
      for (const d of days) {
        const row = await env.DB.prepare(
          "SELECT COALESCE(SUM(dauer_std),0) AS h FROM sessions WHERE gamertag = ? AND status='OFF' AND datum = ?"
        )
          .bind(user.gamertag, d)
          .first();
        out.push({ datum: d, std: row.h || 0 });
      }
      return json({ weekly: out });
    }

    // ---- LOG & PROFIL-ÜBERSICHT (ab bestimmtem Rang / Admin) ----

    if (path === "/statistik/log" && method === "GET") {
      if (!canSeeStats) return err("Dafür fehlt dir die Berechtigung.", 403);
      const { results: sess } = await env.DB.prepare(
        "SELECT s.*, u.id AS uid, u.vorname, u.nachname FROM sessions s JOIN users u ON u.gamertag = s.gamertag WHERE s.status = 'OFF' ORDER BY s.id DESC LIMIT 300"
      ).all();
      const out = [];
      for (const s of sess) {
        const doneRow = await env.DB.prepare(
          `SELECT COUNT(*) AS c FROM tasks WHERE zustaendig_user_id = ? AND status = 'ERLEDIGT' AND end_zeit >= ? AND end_zeit <= ?`
        )
          .bind(s.uid, s.start, s.ende)
          .first();
        out.push({
          name: `${s.vorname} ${s.nachname}`,
          gamertag: s.gamertag,
          datum: s.datum,
          start: s.start,
          ende: s.ende,
          dauer_std: s.dauer_std,
          aufgaben_erledigt: doneRow.c || 0,
        });
      }
      return json({ log: out });
    }

    if (path === "/statistik/profile" && method === "GET") {
      if (!canSeeStats) return err("Dafür fehlt dir die Berechtigung.", 403);
      const { results: users2 } = await env.DB.prepare(
        `SELECT u.*, r.name AS rank_name, r.farbe AS rank_farbe FROM users u LEFT JOIN ranks r ON r.id = u.rank_id ORDER BY u.vorname`
      ).all();
      const out = [];
      for (const u of users2) {
        const gesamt = await totalHoursFor(env, u.gamertag);
        const erledigt = await completedTasksCountFor(env, u.id);
        out.push({
          vorname: u.vorname,
          nachname: u.nachname,
          gamertag: u.gamertag,
          konto_id: u.konto_id,
          avatar: avatarFor(u),
          rang: u.is_admin ? "Admin" : (u.rank_name || "–"),
          rang_farbe: u.is_admin ? "#f2c744" : (u.rank_farbe || "#9a9ca3"),
          aktiv: !!u.aktiv,
          gesamt_std: gesamt,
          aufgaben_erledigt: erledigt,
          punkte: u.punkte || 0,
        });
      }
      return json({ profile: out });
    }

    // ---- ADMIN ----

    if (path === "/admin/konten" && method === "GET") {
      if (!user.is_admin) return err("Nur für Admins.", 403);
      const { results } = await env.DB.prepare(
        `SELECT u.id, u.vorname, u.nachname, u.gamertag, u.konto_id, u.erstellt, u.aktiv, u.freigegeben, u.is_admin,
                u.letzter_login, u.rank_id, u.punkte, r.name AS rank_name
         FROM users u LEFT JOIN ranks r ON r.id = u.rank_id ORDER BY u.freigegeben ASC, u.id`
      ).all();
      return json({ konten: results });
    }

    const toggleMatch = path.match(/^\/admin\/konten\/(\d+)\/toggle$/);
    if (toggleMatch && method === "POST") {
      if (!user.is_admin) return err("Nur für Admins.", 403);
      const id = toggleMatch[1];
      const target = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first();
      if (!target) return err("Konto nicht gefunden.", 404);
      await env.DB.prepare("UPDATE users SET aktiv = ? WHERE id = ?").bind(target.aktiv ? 0 : 1, id).run();
      return json({ ok: true });
    }

    const addPointsMatch = path.match(/^\/admin\/konten\/(\d+)\/punkte$/);
    if (addPointsMatch && method === "POST") {
      if (!user.is_admin) return err("Nur für Admins.", 403);
      const id = addPointsMatch[1];
      const target = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first();
      if (!target) return err("Konto nicht gefunden.", 404);
      const delta = parseInt(body.punkte);
      if (!Number.isFinite(delta) || delta === 0) return err("Bitte eine gültige Punktzahl ungleich 0 angeben.");
      await addPunkte(env, target.id, delta);
      await notify(
        env,
        target.id,
        "PUNKTE_GUTSCHRIFT",
        delta > 0 ? "Punkte gutgeschrieben" : "Punkte abgezogen",
        `${meName} hat dir ${delta > 0 ? "+" : ""}${delta} Punkte gebucht.`,
        "shop"
      );
      return json({ ok: true });
    }

    const approveMatch = path.match(/^\/admin\/konten\/(\d+)\/approve$/);
    if (approveMatch && method === "POST") {
      if (!user.is_admin) return err("Nur für Admins.", 403);
      const id = approveMatch[1];
      const target = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first();
      if (!target) return err("Konto nicht gefunden.", 404);
      await env.DB.prepare("UPDATE users SET freigegeben = 1 WHERE id = ?").bind(id).run();
      return json({ ok: true });
    }

    const rejectMatch = path.match(/^\/admin\/konten\/(\d+)\/reject$/);
    if (rejectMatch && method === "POST") {
      if (!user.is_admin) return err("Nur für Admins.", 403);
      const id = rejectMatch[1];
      const target = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first();
      if (!target) return err("Konto nicht gefunden.", 404);
      if (target.freigegeben) return err("Konto ist bereits freigegeben.");
      await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(id).run();
      return json({ ok: true });
    }

    const setRankMatch = path.match(/^\/admin\/konten\/(\d+)\/rang$/);
    if (setRankMatch && method === "POST") {
      if (!user.is_admin) return err("Nur für Admins.", 403);
      const id = setRankMatch[1];
      const { rank_id } = body;
      const target = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first();
      if (!target) return err("Konto nicht gefunden.", 404);
      const rank = await env.DB.prepare("SELECT * FROM ranks WHERE id = ?").bind(rank_id).first();
      if (!rank) return err("Rang nicht gefunden.", 404);
      await env.DB.prepare("UPDATE users SET rank_id = ? WHERE id = ?").bind(rank.id, id).run();
      return json({ ok: true });
    }

    return err("Nicht gefunden.", 404);
  } catch (e) {
    return err("Serverfehler: " + e.message, 500);
  }
}
