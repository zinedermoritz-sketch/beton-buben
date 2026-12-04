// St. Cobble Dorfbau — Frontend
// Icons kommen aus icons.js (ic()), das Schematic-Auslesen aus schematic-reader.js.

const API = "/api";
let state = {
  token: localStorage.getItem("bb_token") || null,
  me: null,
  view: "dashboard",
  tickHandle: null,
  workTimerHandle: null,
  notifHandle: null,
  notifOpen: false,
  lastNotifId: 0,
  notifPermAsked: false,
  zeitstrahlDatum: null,
  zeitstrahlHandle: null,
  tasks: [],                 // Cache der Aufgabenliste (für Filter ohne Neuladen)
  taskFilter: { art: "ALLE", status: "AKTIV" },
  openTasks: new Set(),      // Aufgaben mit aufgeklappten Details
  navWired: false,
};

const $app = document.getElementById("app");
const $topbar = document.getElementById("topbar");   // Seitenleiste
const $pagebar = document.getElementById("pagebar");
const $tabs = document.getElementById("tabs");
const $whoName = document.getElementById("whoName");

// ---------- API-Helfer ----------

async function api(path, opts = {}) {
  const headers = { "content-type": "application/json" };
  if (state.token) headers.authorization = "Bearer " + state.token;
  const res = await fetch(API + path, { ...opts, headers });
  let data = {};
  try { data = await res.json(); } catch {}
  if (!res.ok) throw new Error(data.error || "Fehler (" + res.status + ")");
  return data;
}

// Multipart-Upload (Dateien, Schematics)
async function apiUpload(path, formData) {
  const headers = {};
  if (state.token) headers.authorization = "Bearer " + state.token;
  const res = await fetch(API + path, { method: "POST", headers, body: formData });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Upload fehlgeschlagen.");
  return data;
}

// Download mit Anmelde-Token (Dateien liegen hinter dem Login)
async function apiDownload(path, dateiname) {
  const headers = {};
  if (state.token) headers.authorization = "Bearer " + state.token;
  const res = await fetch(API + path, { headers });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || "Download fehlgeschlagen.");
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = dateiname;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function setToken(token) {
  state.token = token;
  if (token) localStorage.setItem("bb_token", token);
  else localStorage.removeItem("bb_token");
}

// ---------- Formatierung ----------

function fmtStd(h) {
  return (h || 0).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function fmtZahl(n) {
  return (n || 0).toLocaleString("de-DE");
}
function fmtDate(iso) {
  if (!iso) return "–";
  const d = new Date(iso);
  return d.toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });
}
function fmtDatumKurz(datum) {
  if (!datum) return "–";
  const d = new Date(datum + "T00:00:00");
  return d.toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" });
}
function fmtClock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const hh = String(Math.floor(s / 3600)).padStart(2, "0");
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}
// Countdown ab der erwarteten Zeit; läuft bei Überschreitung mit "+" ins Minus.
function fmtCountdown(remainingSeconds) {
  const overtime = remainingSeconds < 0;
  const s = Math.abs(Math.round(remainingSeconds));
  const hh = String(Math.floor(s / 3600)).padStart(2, "0");
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return (overtime ? "+" : "") + `${hh}:${mm}:${ss}`;
}
// Statische HH:MM-Anzeige einer Gesamtdauer
function fmtHM(totalSeconds) {
  const s = Math.max(0, Math.round(totalSeconds || 0));
  const hh = String(Math.floor(s / 3600)).padStart(2, "0");
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  return `${hh}:${mm}`;
}
function fmtTerminKurz(datum, zeit) {
  if (!datum) return "";
  const d = new Date(datum + "T00:00:00");
  const tag = d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
  return zeit ? `${tag} · ${zeit} Uhr` : tag;
}
function fmtBytes(n) {
  if (!n && n !== 0) return "–";
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
  return (n / (1024 * 1024)).toFixed(1) + " MB";
}
// Stacks (64er) + Rest, z. B. "12 Stacks + 20"
function fmtStacks(n) {
  const st = Math.floor(n / 64), rest = n % 64;
  if (!st) return `${rest}`;
  return rest ? `${st} Stacks + ${rest}` : `${st} Stacks`;
}
function blockName(id) {
  return String(id).replace(/^minecraft:/, "").replace(/^[a-z0-9_.-]+:/, "").split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}
function nl2br(escapedText) {
  return String(escapedText || "").replace(/\n/g, "<br>");
}
function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function todayStrLocal() {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

// ---------- Avatare ----------

function avatarHtml(avatar, size) {
  size = size || 28;
  const style = `width:${size}px;height:${size}px;`;
  if (avatar && avatar.typ === "icon") {
    return `<span class="avatar-chip" style="${style}">${ic(avatar.wert, Math.round(size * 0.6))}</span>`;
  }
  if (avatar && avatar.typ === "kopf") {
    return `<img class="avatar-chip" src="${escapeHtml(avatar.wert)}" width="${size}" height="${size}" alt="" loading="lazy" />`;
  }
  return `<span class="avatar-chip" style="${style}">${ic("hardhat", Math.round(size * 0.6))}</span>`;
}

// ---------- Aufgabenarten ----------

const ARTEN = {
  BAUEN:   { label: "Bauen",         icon: "hammer" },
  FARMEN:  { label: "Blöcke farmen", icon: "sprout" },
  ANDERES: { label: "Anderes",       icon: "shapes" },
};
function artChipHtml(art) {
  const a = ARTEN[art] || ARTEN.ANDERES;
  return `<span class="art-chip art-${art in ARTEN ? art : "ANDERES"}">${ic(a.icon, 13)}${a.label}</span>`;
}
function artSelectHtml(name, selected) {
  return `<select name="${name}" class="select-dark art-select" title="Art der Aufgabe">
    ${Object.entries(ARTEN).map(([k, a]) => `<option value="${k}" ${k === selected ? "selected" : ""}>${a.label}</option>`).join("")}
  </select>`;
}

// ---------- Mehrfach-Auswahl (Zuweisung) ----------

function setupAssignmentPicker(root = document) {
  root.querySelectorAll("[data-assignment-picker]").forEach((picker) => {
    const trigger = picker.querySelector("[data-assignment-trigger]");
    const menu = picker.querySelector("[data-assignment-menu]");
    if (!trigger || !menu || picker.dataset.ready) return;
    picker.dataset.ready = "1";
    const update = () => {
      const checked = [...menu.querySelectorAll("input[type=checkbox]:checked")];
      const names = checked.map((x) => x.dataset.name);
      trigger.querySelector(".label").textContent = names.length
        ? names.slice(0, 2).join(", ") + (names.length > 2 ? ` +${names.length - 2}` : "")
        : "Spieler auswählen …";
      trigger.querySelector(".count").textContent = names.length ? `${names.length} ausgewählt` : "";
    };
    trigger.onclick = (e) => {
      e.stopPropagation();
      menu.hidden = !menu.hidden;
    };
    menu.querySelectorAll("input[type=checkbox]").forEach((cb) => cb.onchange = update);
    document.addEventListener("click", (e) => {
      if (!picker.contains(e.target)) menu.hidden = true;
    });
    update();
  });
}

function getSelectedAssignmentIds(form, name = "zustaendig_user_ids") {
  return [...form.querySelectorAll(`input[name="${name}"]:checked`)].map((x) => Number(x.value)).filter(Boolean);
}

function setAssignmentMode(form, multiple) {
  const single = form.querySelector("[data-single-assignment]");
  const picker = form.querySelector("[data-multi-assignment]");
  if (!single || !picker) return;
  single.hidden = multiple;
  picker.classList.toggle("hidden", !multiple);
  form.querySelectorAll("[data-assignment-mode]").forEach((b) => b.classList.toggle("active", b.dataset.assignmentMode === (multiple ? "multiple" : "single")));
  if (!multiple) picker.querySelectorAll("input[type=checkbox]").forEach((x) => x.checked = false);
  if (multiple) single.value = "";
  setupAssignmentPicker(form);
}

function assignmentBoxHtml(users) {
  return `
    <div class="assignment-box">
      <div class="assignment-mode">
        <button type="button" class="active" data-assignment-mode="single">${ic("user", 15)} Eine Person</button>
        <button type="button" data-assignment-mode="multiple">${ic("users", 15)} Mehrere Personen</button>
      </div>
      <select name="zustaendig_user_id" class="select-dark" data-single-assignment>
        <option value="">Niemand zuweisen</option>
        ${users.map((u) => `<option value="${u.id}">${escapeHtml(u.vorname)} ${escapeHtml(u.nachname)}</option>`).join("")}
      </select>
      <div class="assignment-picker hidden" data-multi-assignment data-assignment-picker>
        <button type="button" class="assignment-trigger" data-assignment-trigger><span class="label">Spieler auswählen …</span><span class="count"></span>${ic("chevron-down", 16)}</button>
        <div class="assignment-menu" data-assignment-menu hidden>
          ${users.map((u) => `<label class="assignment-option"><input type="checkbox" name="zustaendig_user_ids" value="${u.id}" data-name="${escapeHtml(u.vorname + " " + u.nachname)}"><span>${escapeHtml(u.vorname)} ${escapeHtml(u.nachname)}<small>${escapeHtml(u.gamertag)}</small></span></label>`).join("")}
        </div>
      </div>
    </div>`;
}

// ---------- Eingabefelder: Zeit, Termin, Link ----------

function getErwarteteMinuten(form) {
  const stdEl = form.querySelector('[name="erwartete_std"]');
  const minEl = form.querySelector('[name="erwartete_min"]');
  const std = Math.max(0, parseInt(stdEl && stdEl.value) || 0);
  const min = Math.max(0, Math.min(59, parseInt(minEl && minEl.value) || 0));
  return std * 60 + min;
}

function zeitEingabeHtml() {
  return `
    <div class="zeit-eingabe" title="Optional: Countdown ab Start. Läuft ins Minus, wenn überschritten.">
      <span class="zeit-label">${ic("hourglass", 15)} Erwartete Zeit</span>
      <div class="zeit-felder">
        <input type="number" name="erwartete_std" min="0" max="99" placeholder="00" class="zeit-teil" inputmode="numeric" />
        <span class="zeit-sep">:</span>
        <input type="number" name="erwartete_min" min="0" max="59" placeholder="00" class="zeit-teil" inputmode="numeric" />
      </div>
    </div>`;
}

function terminEingabeHtml() {
  return `
    <div class="termin-eingabe" title="Optional: Wann ist das geplant? Erscheint dann im Zeitstrahl.">
      <span class="zeit-label">${ic("calendar", 15)} Termin</span>
      <input type="date" name="geplant_datum" class="select-dark" />
      <input type="time" name="geplant_zeit" class="select-dark" />
    </div>`;
}

function linkEingabeHtml() {
  return `<div class="link-eingabe">${ic("link", 16)}<input type="url" name="link" placeholder="Link (optional, z. B. Video oder Bauplan)" /></div>`;
}

function terminBadgeHtml(item) {
  if (!item.geplant_datum) return "";
  return `<span class="meta-item">${ic("calendar", 14)}${escapeHtml(fmtTerminKurz(item.geplant_datum, item.geplant_zeit))}</span>`;
}

// ---------- Timer-Chips ----------

function timerChipHtml(item) {
  const erwartet = item.erwartete_sekunden || 0;
  if (item.status === "LAEUFT" && item.start_zeit) {
    if (erwartet > 0) {
      return `<span class="timer running" data-timer-start="${item.start_zeit}" data-timer-verbraucht="${item.verbrauchte_sekunden || 0}" data-timer-erwartet="${erwartet}">${ic("timer", 15)}<b>${fmtCountdown(erwartet - (item.verbrauchte_sekunden || 0))}</b></span>`;
    }
    return `<span class="timer running" data-timer-start="${item.start_zeit}">${ic("timer", 15)}<b>00:00:00</b></span>`;
  }
  if (item.status === "PAUSIERT" && erwartet > 0) {
    return `<span class="timer paused">${ic("pause", 15)}<b>${fmtCountdown(erwartet - (item.verbrauchte_sekunden || 0))}</b></span>`;
  }
  if (item.status === "OFFEN" && erwartet > 0) {
    return `<span class="timer idle">${ic("hourglass", 15)}<b>${fmtHM(erwartet)}</b></span>`;
  }
  return "";
}

function refreshWorkTimers() {
  document.querySelectorAll("[data-timer-start]").forEach((el) => {
    const out = el.querySelector("b");
    if (!out) return;
    const start = new Date(el.dataset.timerStart).getTime();
    const end = Date.now();
    if (el.dataset.timerErwartet) {
      const erwartet = Number(el.dataset.timerErwartet);
      const verbraucht = Number(el.dataset.timerVerbraucht || 0);
      const laufend = Math.max(0, (end - start) / 1000);
      const remaining = erwartet - verbraucht - laufend;
      out.textContent = fmtCountdown(remaining);
      el.classList.toggle("overtime", remaining < 0);
    } else {
      out.textContent = fmtClock(Math.max(0, end - start));
    }
  });
}

function startWorkTimerTicker() {
  if (state.workTimerHandle) clearInterval(state.workTimerHandle);
  if (!document.querySelector("[data-timer-start]")) return;
  refreshWorkTimers();
  state.workTimerHandle = setInterval(refreshWorkTimers, 1000);
}

// ---------- Navigation ----------

const NAV = [
  { group: "Planen", items: [
    { view: "dashboard", label: "Übersicht", icon: "home" },
    { view: "aufgaben", label: "Aufgaben", icon: "tasks" },
    { view: "zeitstrahl", label: "Zeitstrahl", icon: "clock" },
    { view: "kalender", label: "Kalender", icon: "calendar" },
    { view: "woche", label: "Wochenüberblick", icon: "week" },
    { view: "aktivitaet", label: "Aktivität", icon: "pulse" },
  ] },
  { group: "Crew", items: [
    { view: "shop", label: "Punkte-Shop", icon: "cart" },
    { view: "dateien", label: "Dokumente", icon: "folder" },
    { view: "zeitlog", label: "Zeitlog", icon: "history" },
    { view: "leaderboard", label: "Rangliste", icon: "trophy" },
    { view: "statistik", label: "Statistik", icon: "chart", perm: "stats" },
    { view: "kodex", label: "Kodex", icon: "book" },
  ] },
  { group: "Admin", perm: "admin", items: [
    { view: "admin", label: "Verwaltung", icon: "gear", perm: "admin" },
  ] },
];

function buildNav() {
  $tabs.innerHTML = NAV.map((g) => `
    <div class="nav-group" ${g.perm ? `data-perm="${g.perm}"` : ""}>
      <div class="nav-group-label">${g.group}</div>
      ${g.items.map((i) => `<button class="tab" data-view="${i.view}" ${i.perm ? `data-perm="${i.perm}"` : ""}>${ic(i.icon, 19)}<span>${i.label}</span></button>`).join("")}
    </div>`).join("");
  if (!state.navWired) {
    state.navWired = true;
    $tabs.addEventListener("click", (e) => {
      const btn = e.target.closest(".tab");
      if (!btn) return;
      state.view = btn.dataset.view;
      document.body.classList.remove("nav-open");
      render();
    });
    document.getElementById("menuBtn").addEventListener("click", () => document.body.classList.toggle("nav-open"));
    document.getElementById("navBackdrop").addEventListener("click", () => document.body.classList.remove("nav-open"));
    document.getElementById("logoutBtn").addEventListener("click", () => {
      setToken(null);
      state.me = null;
      if (state.notifHandle) clearInterval(state.notifHandle);
      document.body.classList.remove("nav-open");
      render();
    });
  }
}

function applyTabVisibility() {
  const m = state.me;
  const allowed = { admin: !!m.is_admin, stats: !!(m.is_admin || m.kann_statistiken_sehen) };
  document.querySelectorAll("[data-perm]").forEach((el) => { el.hidden = !allowed[el.dataset.perm]; });
}

function setShell(angemeldet) {
  $topbar.hidden = !angemeldet;
  $pagebar.hidden = !angemeldet;
  document.getElementById("shell").classList.toggle("noauth", !angemeldet);
}

// ---------- Benachrichtigungen ----------

function setupNotifUi() {
  const bell = document.getElementById("notifBell");
  const panel = document.getElementById("notifPanel");
  bell.onclick = async (e) => {
    e.stopPropagation();
    state.notifOpen = !state.notifOpen;
    panel.hidden = !state.notifOpen;
    if (state.notifOpen) await loadNotifPanel();
  };
  document.addEventListener("click", (e) => {
    if (state.notifOpen && !panel.contains(e.target) && !bell.contains(e.target)) {
      state.notifOpen = false;
      panel.hidden = true;
    }
  });
  document.getElementById("notifReadAll").onclick = async (e) => {
    e.stopPropagation();
    try { await api("/notifications/read-all", { method: "POST" }); await loadNotifPanel(); await pollNotifCount(); }
    catch (err) { /* ignore */ }
  };
}

const NOTIF_ICONS = {
  AUFGABE_ZUGEWIESEN: "user-plus", AUFGABE_ERLEDIGT: "check-circle", AUFGABE_INFO: "message",
  AUFGABE_SCHEMATIC: "blueprint", SHOP_KAUF: "cart", SHOP_ERLEDIGT: "check-circle",
  EVENT_NEU: "calendar", DATEI_NEU: "paperclip", PUNKTE_GUTSCHRIFT: "coin",
};
function notifIcon(typ) {
  return `<span class="notif-ic">${ic(NOTIF_ICONS[typ] || "bell", 16)}</span>`;
}

async function loadNotifPanel() {
  const list = document.getElementById("notifList");
  list.innerHTML = `<div class="empty">Lade …</div>`;
  try {
    const { notifications } = await api("/notifications");
    list.innerHTML = notifications.length
      ? notifications.map((n) => `
        <div class="notif-item ${n.gelesen ? "" : "unread"}" data-notif="${n.id}">
          ${notifIcon(n.typ)}
          <div class="notif-body">
            <div class="notif-title">${escapeHtml(n.titel)}</div>
            <div class="notif-text">${escapeHtml(n.text || "")}</div>
            <div class="notif-time">${fmtDate(n.erstellt_am)}</div>
          </div>
        </div>`).join("")
      : `<div class="empty">Noch keine Benachrichtigungen.</div>`;
    list.querySelectorAll("[data-notif]").forEach((el) => el.onclick = async () => {
      try { await api(`/notifications/${el.dataset.notif}/read`, { method: "POST" }); el.classList.remove("unread"); pollNotifCount(); }
      catch {}
    });
  } catch {
    list.innerHTML = `<div class="empty">Konnte Benachrichtigungen nicht laden.</div>`;
  }
}

function updateNotifBadge(count) {
  const badge = document.getElementById("notifBadge");
  if (count > 0) { badge.hidden = false; badge.textContent = count > 99 ? "99+" : count; }
  else { badge.hidden = true; }
}

async function pollNotifCount() {
  try {
    const { unread } = await api("/notifications/count");
    updateNotifBadge(unread);
  } catch { /* offline etc. */ }
}

function startNotifPolling() {
  if (state.notifHandle) clearInterval(state.notifHandle);
  pollNotifCount();
  state.notifHandle = setInterval(async () => {
    try {
      const { notifications } = await api("/notifications");
      const newest = notifications[0];
      if (newest && newest.id > state.lastNotifId) {
        if (state.lastNotifId !== 0) {
          const frisch = notifications.filter((n) => n.id > state.lastNotifId);
          frisch.slice().reverse().forEach(fireBrowserNotification);
        }
        state.lastNotifId = newest.id;
      }
      updateNotifBadge(notifications.filter((n) => !n.gelesen).length);
      if (state.notifOpen) loadNotifPanel();
    } catch { /* offline etc. */ }
  }, 20000);
}

function checkBrowserNotifPermission() {
  if (!("Notification" in window)) return;
  if (Notification.permission === "default" && !state.notifPermAsked) {
    state.notifPermAsked = true;
    Notification.requestPermission();
  }
}

function fireBrowserNotification(n) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  try {
    const notif = new Notification("St. Cobble · " + n.titel, { body: n.text || "", tag: "sc-" + n.id, icon: "favicon-192.png" });
    notif.onclick = () => { window.focus(); };
  } catch { /* Browser blockiert evtl. */ }
}

// ---------- Boot ----------

async function boot() {
  buildNav();
  setupNotifUi();
  const initialNotifPanel = document.getElementById("notifPanel");
  if (initialNotifPanel) initialNotifPanel.hidden = true;
  state.notifOpen = false;

  if (!state.token) {
    renderAuth("login");
    return;
  }
  try {
    state.me = await api("/me");
    setShell(true);
    applyTabVisibility();
    if (!NAV.some((g) => g.items.some((i) => i.view === state.view))) state.view = "dashboard";
    render();
    startNotifPolling();
    checkBrowserNotifPermission();
  } catch {
    setToken(null);
    renderAuth("login");
  }
}

// ---------- Auth-Ansichten ----------

function stopAllTimers() {
  if (state.tickHandle) clearInterval(state.tickHandle);
  if (state.workTimerHandle) clearInterval(state.workTimerHandle);
  if (state.notifHandle) clearInterval(state.notifHandle);
  if (state.zeitstrahlHandle) clearInterval(state.zeitstrahlHandle);
}

function renderAuth(mode) {
  setShell(false);
  stopAllTimers();

  if (mode === "login") {
    $app.innerHTML = `
      <div class="auth-wrap">
        <div class="auth-card">
          <div class="auth-logo"><img src="logo-full.png" alt="St. Cobble Dorfbau" /></div>
          <h1>St. Cobble Dorfbau</h1>
          <div class="subtitle">Melde dich mit deinem Minecraft-Konto an</div>
          <form id="loginForm">
            <label>Minecraft Gamertag</label>
            <input type="text" name="gamertag" autocomplete="username" required />
            <label>Passwort</label>
            <input type="password" name="passwort" autocomplete="current-password" required />
            <button class="btn" type="submit">Anmelden</button>
          </form>
          <div id="authErr"></div>
          <a href="#" class="switch-link" id="toRegister">Noch kein Konto? Jetzt registrieren</a>
        </div>
      </div>`;
    document.getElementById("toRegister").onclick = (e) => { e.preventDefault(); renderAuth("register"); };
    document.getElementById("loginForm").onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      try {
        const data = await api("/login", { method: "POST", body: JSON.stringify({ gamertag: f.get("gamertag"), passwort: f.get("passwort") }) });
        setToken(data.token);
        await boot();
      } catch (err) {
        document.getElementById("authErr").innerHTML = `<div class="error-msg">${escapeHtml(err.message)}</div>`;
      }
    };
  } else {
    $app.innerHTML = `
      <div class="auth-wrap">
        <div class="auth-card">
          <div class="auth-logo"><img src="logo-full.png" alt="St. Cobble Dorfbau" /></div>
          <h1>Neues Konto</h1>
          <div class="subtitle">Werde Teil der Dorfgemeinschaft von St. Cobble</div>
          <form id="regForm">
            <label>Vorname</label>
            <input type="text" name="vorname" required />
            <label>Nachname</label>
            <input type="text" name="nachname" required />
            <label>Minecraft Gamertag</label>
            <input type="text" name="gamertag" required />
            <label>Passwort</label>
            <input type="password" name="passwort" minlength="4" required />
            <button class="btn" type="submit">Konto erstellen</button>
          </form>
          <div id="authErr"></div>
          <a href="#" class="switch-link" id="toLogin">Schon registriert? Zur Anmeldung</a>
        </div>
      </div>`;
    document.getElementById("toLogin").onclick = (e) => { e.preventDefault(); renderAuth("login"); };
    document.getElementById("regForm").onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      try {
        const data = await api("/register", {
          method: "POST",
          body: JSON.stringify({
            vorname: f.get("vorname"), nachname: f.get("nachname"),
            gamertag: f.get("gamertag"), passwort: f.get("passwort"),
          }),
        });
        if (data.pending) {
          $app.innerHTML = `
            <div class="auth-wrap">
              <div class="auth-card">
                <div class="auth-logo big-ic">${ic("hourglass", 44)}</div>
                <h1>Fast geschafft</h1>
                <div class="subtitle">${escapeHtml(data.message)}</div>
                <a href="#" class="switch-link" id="backToLogin">Zurück zur Anmeldung</a>
              </div>
            </div>`;
          document.getElementById("backToLogin").onclick = (e2) => { e2.preventDefault(); renderAuth("login"); };
          return;
        }
        setToken(data.token);
        await boot();
      } catch (err) {
        document.getElementById("authErr").innerHTML = `<div class="error-msg">${escapeHtml(err.message)}</div>`;
      }
    };
  }
}

// ---------- Haupt-Render ----------

function render() {
  if (!state.me) { renderAuth("login"); return; }
  setShell(true);
  $whoName.textContent = `${state.me.vorname} ${state.me.nachname}`;
  document.getElementById("whoRank").textContent = state.me.is_admin ? "Admin" : (state.me.rang ? state.me.rang.name : "");
  document.getElementById("whoAvatar").innerHTML = avatarHtml(state.me.avatar, 36);
  let titel = "";
  document.querySelectorAll(".tab").forEach((b) => {
    const aktiv = b.dataset.view === state.view;
    b.classList.toggle("active", aktiv);
    if (aktiv) titel = b.querySelector("span").textContent;
  });
  document.getElementById("pageTitle").textContent = titel;
  if (state.tickHandle) clearInterval(state.tickHandle);
  if (state.workTimerHandle) clearInterval(state.workTimerHandle);
  if (state.zeitstrahlHandle) clearInterval(state.zeitstrahlHandle);
  window.scrollTo(0, 0);
  if (typeof destroyViewers === "function") destroyViewers();
  $app.onclick = null;
  $app.onchange = null;

  const views = {
    dashboard: renderDashboard,
    aufgaben: renderAufgaben,
    zeitstrahl: renderZeitstrahl,
    shop: renderShop,
    kalender: renderKalender,
    woche: renderWoche,
    aktivitaet: renderAktivitaet,
    dateien: renderDateien,
    zeitlog: renderZeitlog,
    leaderboard: renderLeaderboard,
    statistik: renderStatistik,
    kodex: renderKodex,
    admin: renderAdmin,
  };
  (views[state.view] || renderDashboard)();
}

const STATUS_LABEL = { OFFEN: "Offen", LAEUFT: "Läuft", PAUSIERT: "Pause", ERLEDIGT: "Erledigt" };

// =====================================================================
// AUFGABEN — Art, Infos, Schematics
// =====================================================================

// ---------- Schematic lesen / hochladen ----------

async function readSchematicFile(file) {
  if (!window.SchematicReader) throw new Error("Schematic-Script nicht geladen.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  return window.SchematicReader.read(bytes, file.name);
}

function schematicSummaryHtml(r) {
  return `<b>${fmtZahl(r.gesamt)}</b> Blöcke · ${r.sorten} Sorten · ${r.groesse.x} × ${r.groesse.y} × ${r.groesse.z}`;
}

async function uploadSchematic(taskId, file, result) {
  const fd = new FormData();
  fd.append("datei", file);
  fd.append("bloecke", JSON.stringify(result.bloecke.map((b) => [b.id, b.anzahl])));
  fd.append("format", result.format);
  fd.append("gx", result.groesse.x);
  fd.append("gy", result.groesse.y);
  fd.append("gz", result.groesse.z);
  return apiUpload(`/tasks/${taskId}/schematics`, fd);
}

// Block-Tabelle: list = [[id, anzahl], ...]
function blockTableHtml(list, copyKey) {
  const gesamt = list.reduce((t, [, n]) => t + n, 0);
  return `
    <details class="block-details">
      <summary>${ic("cube", 15)} Blockliste anzeigen <span class="count">${list.length} Sorten</span>${ic("chevron-down", 15, "chev")}</summary>
      <div class="table-wrap block-table">
        <table>
          <thead><tr><th>Block</th><th class="num">Anzahl</th><th class="num">Stacks</th></tr></thead>
          <tbody>${list.map(([id, n]) => `<tr><td>${escapeHtml(blockName(id))}</td><td class="num">${fmtZahl(n)}</td><td class="num dim">${fmtStacks(n)}</td></tr>`).join("")}</tbody>
          <tfoot><tr><td>Gesamt</td><td class="num">${fmtZahl(gesamt)}</td><td class="num dim">${fmtStacks(gesamt)}</td></tr></tfoot>
        </table>
      </div>
      <button type="button" class="btn small secondary" data-act="copy-list" data-key="${copyKey}">${ic("paperclip", 14)} Liste kopieren</button>
    </details>`;
}

// ---------- Karten & Buttons ----------

function taskActionsHtml(t) {
  const id = t.id;
  if (t.status === "OFFEN") return `<button class="btn small" data-act="start" data-id="${id}">${ic("play", 14)} Start</button>`;
  if (t.status === "LAEUFT") return `<button class="btn small secondary" data-act="pause" data-id="${id}">${ic("pause", 14)} Pause</button><button class="btn small success" data-act="complete" data-id="${id}">${ic("check", 14)} Fertig</button>`;
  if (t.status === "PAUSIERT") return `<button class="btn small secondary" data-act="resume" data-id="${id}">${ic("play", 14)} Weiter</button><button class="btn small success" data-act="complete" data-id="${id}">${ic("check", 14)} Fertig</button>`;
  return "";
}

function taskNames(t) {
  const assignees = t.assignees || [];
  if (assignees.length) {
    return assignees.map((a) => `${a.vorname} ${a.nachname}${assignees.length > 1 ? ` (${a.anteil || 100}%)` : ""}`).join(" / ");
  }
  return t.zustaendig_name || "";
}

function taskCardHtml(t, o = {}) {
  const compact = !!o.compact;
  const names = taskNames(t);
  const assignees = t.assignees || [];
  const kannAnnehmen = t.status === "OFFEN" && !assignees.some((a) => a.id === state.me.id);
  const offen = !compact && state.openTasks.has(t.id);
  const kannLoeschen = state.me.is_admin || t.erstellt_von === state.me.id;
  const art = t.art in ARTEN ? t.art : "ANDERES";
  const meta = [
    names ? `<span class="meta-item">${ic("users", 14)}${escapeHtml(names)}</span>` : `<span class="meta-item dim">${ic("user", 14)}Nicht zugewiesen</span>`,
    terminBadgeHtml(t),
    t.bloecke_gesamt ? `<span class="meta-item">${ic("cube", 14)}${fmtZahl(t.bloecke_gesamt)} Blöcke</span>` : "",
    t.schematic_count ? `<span class="meta-item">${ic("blueprint", 14)}${t.schematic_count} Schematic${t.schematic_count > 1 ? "s" : ""}</span>` : "",
    t.info_count ? `<span class="meta-item">${ic("message", 14)}${t.info_count} Info${t.info_count > 1 ? "s" : ""}</span>` : "",
  ].filter(Boolean).join("");
  const splitHint = assignees.length > 1 && t.punkte ? `<span class="meta-item dim">Punkte werden auf ${assignees.length} Spieler verteilt</span>` : "";

  return `
  <article class="task-card status-${t.status} art-${art} ${compact ? "compact" : ""}" data-task="${t.id}">
    <div class="task-main">
      <div class="task-art-icon art-${art}">${ic(ARTEN[art].icon, 20)}</div>
      <div class="task-body">
        <div class="task-title-row">
          <h3 class="task-title">${escapeHtml(t.titel)}</h3>
          ${compact ? "" : artChipHtml(art)}
          ${t.prioritaet === "HOCH" ? `<span class="prio-chip">Hoch</span>` : ""}
          ${t.punkte ? `<span class="punkte-tag">${ic("coin", 13)}${t.punkte}</span>` : ""}
        </div>
        <div class="task-meta-row">${meta}${splitHint}</div>
      </div>
      <div class="task-side">
        <span class="status-pill ${t.status}">${STATUS_LABEL[t.status] || t.status}</span>
        ${timerChipHtml(t)}
      </div>
    </div>
    <div class="task-actions">
      ${kannAnnehmen ? `<button class="btn small" data-act="accept" data-id="${t.id}">${ic("user-plus", 14)} Annehmen</button>` : ""}
      ${taskActionsHtml(t)}
      ${t.link ? `<a class="btn small secondary" href="${escapeHtml(t.link)}" target="_blank" rel="noopener noreferrer">${ic("link", 14)} Link</a>` : ""}
      <span class="grow"></span>
      ${compact ? `<button class="btn small ghost" data-act="goto-aufgaben">${ic("arrow", 14)} Öffnen</button>` : `
        <button class="btn small ghost ${offen ? "open" : ""}" data-act="details" data-id="${t.id}">${ic("chevron-down", 14, "chev")} Details</button>
        ${kannLoeschen ? `<button class="btn small ghost danger-text" data-act="delete" data-id="${t.id}" title="Aufgabe löschen">${ic("trash", 14)}</button>` : ""}`}
    </div>
    ${compact ? "" : `<div class="task-details" data-details="${t.id}" ${offen ? "" : "hidden"}>${offen ? `<div class="empty">Lade …</div>` : ""}</div>`}
  </article>`;
}

// ---------- Details (Infos + Schematics) ----------

state.detailCache = {};

function taskDetailsHtml(t, d) {
  state.detailCache["task-" + t.id] = d.bloecke_summe;
  d.schematics.forEach((s) => { state.detailCache["schem-" + s.id] = s.bloecke; });
  const me = state.me;
  const kannVerwalten = me.is_admin || me.kann_aufgaben_zuweisen;

  const infos = d.infos.length ? d.infos.map((i) => `
    <div class="info-item">
      <div class="info-head">
        <b>${escapeHtml(i.user_name || "?")}</b><span class="dim">${fmtDate(i.erstellt_am)}</span>
        ${(i.user_id === me.id || kannVerwalten) ? `<button class="icon-btn tiny" data-act="info-del" data-id="${i.id}" title="Info löschen">${ic("x", 14)}</button>` : ""}
      </div>
      <div class="info-text">${nl2br(escapeHtml(i.text))}</div>
    </div>`).join("") : `<div class="empty small">Noch keine Infos.</div>`;

  const schem = d.schematics.length ? d.schematics.map((s) => `
    <div class="schem-item">
      <div class="schem-head">
        <span class="schem-ic">${ic("blueprint", 20)}</span>
        <div class="schem-title">
          <b>${escapeHtml(s.dateiname)}</b>
          <span class="dim">${fmtBytes(s.groesse_bytes)} · ${s.groesse.x} × ${s.groesse.y} × ${s.groesse.z} · von ${escapeHtml(s.hochgeladen_name || "?")}</span>
        </div>
        <div class="schem-btns">
          ${s.datei_vorhanden ? `<button class="icon-btn" data-act="schem-dl" data-id="${s.id}" data-name="${escapeHtml(s.dateiname)}" title="Datei herunterladen">${ic("download", 16)}</button>` : ""}
          ${(s.hochgeladen_von === me.id || kannVerwalten) ? `<button class="icon-btn danger-text" data-act="schem-del" data-id="${s.id}" title="Schematic entfernen">${ic("trash", 16)}</button>` : ""}
        </div>
      </div>
      <div class="schem-total"><span>${ic("cube", 15)} <b>${fmtZahl(s.gesamt)}</b> Blöcke</span><span>${s.sorten} Sorten</span><span class="dim">${fmtStacks(s.gesamt)}</span></div>
      ${blockTableHtml(s.bloecke, "schem-" + s.id)}
      ${s.datei_vorhanden ? `<div class="viewer-box" data-viewer-box="${s.id}">${viewerButtonHtml(s.id, s.dateiname)}</div>` : `<div class="dim small-note">Kein 3D-Modell: Die Datei ist nicht gespeichert (nur die Blockliste).</div>`}
    </div>`).join("") : `<div class="empty small">Noch kein Schematic angehängt.</div>`;

  const summe = d.schematics.length > 1 ? `
    <div class="schem-sum">
      <div class="schem-sum-head">${ic("layers", 18)} Insgesamt benötigt</div>
      <div class="schem-total"><span><b>${fmtZahl(d.bloecke_gesamt)}</b> Blöcke</span><span>${d.bloecke_summe.length} Sorten</span><span class="dim">${fmtStacks(d.bloecke_gesamt)}</span></div>
      ${blockTableHtml(d.bloecke_summe, "task-" + t.id)}
    </div>` : "";

  const verwalten = kannVerwalten ? `
    <section class="detail-sec manage">
      <h4>${ic("gear", 16)} Verwalten</h4>
      <div class="manage-grid">
        <label class="mini-field"><span>Art</span>
          <select class="select-dark" data-art-select="${t.id}">
            ${Object.entries(ARTEN).map(([k, a]) => `<option value="${k}" ${k === t.art ? "selected" : ""}>${a.label}</option>`).join("")}
          </select>
        </label>
        <label class="mini-field"><span>Termin</span>
          <span class="termin-quickedit">
            <input type="date" class="select-dark" data-termin-datum="${t.id}" value="${t.geplant_datum || ""}" />
            <input type="time" class="select-dark" data-termin-zeit="${t.id}" value="${t.geplant_zeit || ""}" />
          </span>
        </label>
        <div class="mini-field"><span>Zuweisen</span>
          <div class="assignment-picker" data-assignment-picker>
            <button type="button" class="assignment-trigger" data-assignment-trigger><span class="label">Spieler auswählen …</span><span class="count"></span>${ic("chevron-down", 16)}</button>
            <div class="assignment-menu" data-assignment-menu hidden>
              ${(state.spieler || []).map((u) => `<label class="assignment-option"><input type="checkbox" name="reassign_ids" value="${u.id}" data-name="${escapeHtml(u.vorname + " " + u.nachname)}" ${(t.assignees || []).some((a) => a.id === u.id) ? "checked" : ""}><span>${escapeHtml(u.vorname)} ${escapeHtml(u.nachname)}<small>${escapeHtml(u.gamertag)}</small></span></label>`).join("")}
            </div>
          </div>
          <button type="button" class="btn small secondary" data-act="reassign-save" data-id="${t.id}">${ic("swap", 14)} Neu zuweisen</button>
        </div>
      </div>
    </section>` : "";

  return `
    <div class="details-grid">
      <section class="detail-sec">
        <h4>${ic("message", 16)} Infos <span class="count">${d.infos.length}</span></h4>
        <div class="info-list">${infos}</div>
        <div class="info-add">
          <textarea class="textarea" rows="2" placeholder="Info zur Aufgabe hinzufügen, z. B. Koordinaten, Material, Hinweise …" data-info-input="${t.id}"></textarea>
          <button class="btn small" data-act="info-add" data-id="${t.id}">${ic("plus", 14)} Hinzufügen</button>
        </div>
      </section>
      <section class="detail-sec">
        <h4>${ic("blueprint", 16)} Schematics <span class="count">${d.schematics.length}</span></h4>
        <div class="schem-list">${schem}</div>
        ${summe}
        <div class="schem-add">
          <label class="file-pick">
            ${ic("upload", 16)}<span>Schematic hinzufügen (.litematic, .schem, .nbt)</span>
            <input type="file" accept=".litematic,.schem,.nbt" data-schem-input="${t.id}" />
          </label>
          <div class="schem-preview" data-schem-preview="${t.id}"></div>
        </div>
      </section>
    </div>
    ${verwalten}`;
}

async function loadTaskDetails(id) {
  const box = document.querySelector(`[data-details="${id}"]`);
  if (!box) return;
  const t = state.tasks.find((x) => x.id === id);
  if (!t) return;
  try {
    const d = await api(`/tasks/${id}/details`);
    box.innerHTML = taskDetailsHtml(t, d);
    setupAssignmentPicker(box);
  } catch (e) {
    box.innerHTML = `<div class="error-msg">${escapeHtml(e.message)}</div>`;
  }
}

// ---------- Aufgabenliste mit Filtern ----------

function filteredTasks() {
  const { art, status } = state.taskFilter;
  const rank = { LAEUFT: 0, PAUSIERT: 1, OFFEN: 2, ERLEDIGT: 3 };
  return state.tasks
    .filter((t) => (art === "ALLE" || t.art === art))
    .filter((t) => status === "ALLE" || (status === "AKTIV" ? t.status !== "ERLEDIGT" : t.status === "ERLEDIGT"))
    .sort((a, b) => (rank[a.status] - rank[b.status]) || (b.id - a.id));
}

function taskFilterHtml() {
  const f = state.taskFilter;
  const zaehl = (fn) => state.tasks.filter(fn).length;
  const arten = [["ALLE", "Alle", "layers"], ...Object.entries(ARTEN).map(([k, a]) => [k, a.label, a.icon])];
  const stati = [["AKTIV", "Aktiv"], ["ERLEDIGT", "Erledigt"], ["ALLE", "Alle"]];
  return `
    <div class="filter-bar">
      <div class="seg">
        ${arten.map(([k, l, i]) => `<button type="button" class="seg-btn ${f.art === k ? "active" : ""}" data-filter-art="${k}">${ic(i, 15)}${l}<span class="count">${k === "ALLE" ? state.tasks.length : zaehl((t) => t.art === k)}</span></button>`).join("")}
      </div>
      <div class="seg">
        ${stati.map(([k, l]) => `<button type="button" class="seg-btn ${f.status === k ? "active" : ""}" data-filter-status="${k}">${l}</button>`).join("")}
      </div>
    </div>`;
}

function renderTaskList() {
  destroyViewers();
  const wrap = document.getElementById("taskListWrap");
  if (!wrap) return;
  const liste = filteredTasks();
  wrap.innerHTML = liste.length
    ? `<div class="task-grid">${liste.map((t) => taskCardHtml(t)).join("")}</div>`
    : `<div class="empty">${state.tasks.length ? "Keine Aufgaben für diesen Filter." : "Noch keine Aufgaben. Leg die erste an!"}</div>`;
  liste.filter((t) => state.openTasks.has(t.id)).forEach((t) => loadTaskDetails(t.id));
  startWorkTimerTicker();
}

async function reloadTasks() {
  const { tasks } = await api("/tasks");
  state.tasks = tasks;
  const bar = document.getElementById("taskFilterWrap");
  if (bar) bar.innerHTML = taskFilterHtml();
  renderTaskList();
}

// Gemeinsame Aktionen (Aufgaben-Tab und Übersicht)
async function runTaskAction(act, id, refresh) {
  if (["start", "pause", "resume", "complete"].includes(act)) {
    await api(`/tasks/${id}/${act}`, { method: "POST" });
  } else if (act === "accept") {
    await api(`/tasks/${id}/annehmen`, { method: "POST" });
  } else if (act === "delete") {
    if (!confirm("Aufgabe wirklich löschen? Infos und Schematics gehen mit verloren.")) return;
    await api(`/tasks/${id}`, { method: "DELETE" });
  } else {
    return;
  }
  await refresh();
}

// ---------- Aufgaben-Tab ----------

async function renderAufgaben() {
  $app.innerHTML = `<div class="empty">Lade Aufgabenliste …</div>`;
  const canAssign = state.me.is_admin || state.me.kann_aufgaben_zuweisen;
  const [{ tasks }, spieler] = await Promise.all([
    api("/tasks"),
    canAssign ? api("/users/active") : Promise.resolve({ users: [] }),
  ]);
  state.tasks = tasks;
  state.spieler = spieler.users;
  state.formSchem = null;
  state.pendingSchem = {};

  $app.innerHTML = `
    <div class="page-head">
      <div>
        <h1>Aufgaben</h1>
        <div class="subtitle">Anlegen, starten, erledigen. Zu jeder Aufgabe kann jeder Infos und Schematics hinzufügen. Offene Aufgaben kann sich jeder freiwillig schnappen.</div>
      </div>
    </div>

    <details class="card new-task" ${tasks.length ? "" : "open"}>
      <summary class="card-summary">${ic("plus", 18)}<span>Neue Aufgabe anlegen</span>${ic("chevron-down", 18, "chev")}</summary>
      <form id="taskForm" class="task-form-grid">
        <div class="field span-2"><label>Titel</label><input type="text" name="titel" placeholder="z. B. Marktplatz pflastern" required /></div>
        <div class="field"><label>Art</label>${artSelectHtml("art", "BAUEN")}</div>
        <div class="field"><label>Priorität</label>
          <select name="prioritaet" class="select-dark">
            <option value="NIEDRIG">Niedrig</option>
            <option value="NORMAL" selected>Normal</option>
            <option value="HOCH">Hoch</option>
          </select>
        </div>
        <div class="field span-2"><label>Infos zur Aufgabe (optional)</label><textarea name="info" class="textarea" rows="3" placeholder="Beschreibung, Koordinaten, Material, Hinweise …"></textarea></div>
        <div class="field span-2">
          <label>Schematic (optional)</label>
          <label class="file-pick">
            ${ic("blueprint", 18)}<span id="formSchemLabel">Schematic auswählen (.litematic, .schem, .nbt)</span>
            <input type="file" id="formSchemInput" accept=".litematic,.schem,.nbt" />
          </label>
          <div class="schem-preview" id="formSchemPreview"></div>
        </div>
        <div class="field">${zeitEingabeHtml()}</div>
        <div class="field">${terminEingabeHtml()}</div>
        <div class="field span-2">${linkEingabeHtml()}</div>
        ${canAssign ? `<div class="field span-2"><label>Zuweisen</label>${assignmentBoxHtml(spieler.users)}</div>` : ""}
        ${state.me.is_admin ? `<div class="field"><label>Punkte (nur Admin)</label><input type="number" name="punkte" min="0" placeholder="0" /></div>` : ""}
        <div class="field span-2 form-actions"><button class="btn" type="submit">${ic("plus", 16)} Aufgabe anlegen</button></div>
      </form>
    </details>

    <div id="taskFilterWrap">${taskFilterHtml()}</div>
    <div id="taskListWrap"></div>
  `;

  renderTaskList();

  // ----- Formular -----
  const form = document.getElementById("taskForm");
  form.querySelectorAll("[data-assignment-mode]").forEach((b) => b.onclick = () => {
    setAssignmentMode(form, b.dataset.assignmentMode === "multiple");
  });
  setupAssignmentPicker(form);

  document.getElementById("formSchemInput").onchange = async (e) => {
    const file = e.target.files[0];
    const prev = document.getElementById("formSchemPreview");
    state.formSchem = null;
    if (!file) { prev.innerHTML = ""; return; }
    prev.innerHTML = `<div class="schem-reading">${ic("timer", 16)} Lese Schematic …</div>`;
    try {
      const result = await readSchematicFile(file);
      state.formSchem = { file, result };
      document.getElementById("formSchemLabel").textContent = file.name;
      prev.innerHTML = `<div class="schem-ok">${ic("check-circle", 18)}<div>${schematicSummaryHtml(result)}</div></div>${blockTableHtml(result.bloecke.map((b) => [b.id, b.anzahl]), "form")}`;
      state.detailCache.form = result.bloecke.map((b) => [b.id, b.anzahl]);
    } catch (err) {
      e.target.value = "";
      prev.innerHTML = `<div class="error-msg">${escapeHtml(err.message)}</div>`;
    }
  };

  form.onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    try {
      const { id } = await api("/tasks", {
        method: "POST",
        body: JSON.stringify({
          titel: f.get("titel"),
          art: f.get("art"),
          prioritaet: f.get("prioritaet"),
          info: f.get("info") || "",
          erwartete_minuten: getErwarteteMinuten(form),
          link: f.get("link") || "",
          datum: f.get("geplant_datum") || "",
          zeit: f.get("geplant_zeit") || "",
          zustaendig_user_ids: (() => {
            const multi = getSelectedAssignmentIds(form);
            const single = f.get("zustaendig_user_id");
            return multi.length ? multi : (single ? [Number(single)] : []);
          })(),
          punkte: f.get("punkte") ? Number(f.get("punkte")) : 0,
        }),
      });
      if (state.formSchem) {
        try { await uploadSchematic(id, state.formSchem.file, state.formSchem.result); }
        catch (err2) { alert("Aufgabe angelegt, aber das Schematic konnte nicht hochgeladen werden: " + err2.message); }
      }
      renderAufgaben();
    } catch (err) {
      btn.disabled = false;
      alert(err.message);
    }
  };

  // ----- Klicks in der Liste und den Filtern -----
  $app.onclick = async (e) => {
    const fa = e.target.closest("[data-filter-art]");
    const fs = e.target.closest("[data-filter-status]");
    if (fa) { state.taskFilter.art = fa.dataset.filterArt; document.getElementById("taskFilterWrap").innerHTML = taskFilterHtml(); renderTaskList(); return; }
    if (fs) { state.taskFilter.status = fs.dataset.filterStatus; document.getElementById("taskFilterWrap").innerHTML = taskFilterHtml(); renderTaskList(); return; }

    const b = e.target.closest("[data-act]");
    if (!b) return;
    const act = b.dataset.act;
    const id = Number(b.dataset.id);
    try {
      if (act === "details") {
        const box = document.querySelector(`[data-details="${id}"]`);
        if (state.openTasks.has(id)) { state.openTasks.delete(id); box.hidden = true; b.classList.remove("open"); }
        else { state.openTasks.add(id); box.hidden = false; b.classList.add("open"); box.innerHTML = `<div class="empty">Lade …</div>`; await loadTaskDetails(id); }
      } else if (act === "info-add") {
        const ta = document.querySelector(`[data-info-input="${id}"]`);
        const text = ta.value.trim();
        if (!text) return;
        b.disabled = true;
        await api(`/tasks/${id}/infos`, { method: "POST", body: JSON.stringify({ text }) });
        await reloadTasks();
      } else if (act === "info-del") {
        if (!confirm("Diese Info löschen?")) return;
        await api(`/tasks/infos/${id}`, { method: "DELETE" });
        await reloadTasks();
      } else if (act === "schem-del") {
        if (!confirm("Dieses Schematic von der Aufgabe entfernen?")) return;
        await api(`/tasks/schematics/${id}`, { method: "DELETE" });
        await reloadTasks();
      } else if (act === "view3d") {
        await toggle3dViewer(id, b.dataset.name);
      } else if (act === "schem-dl") {
        await apiDownload(`/tasks/schematics/${id}/download`, b.dataset.name);
      } else if (act === "schem-confirm") {
        const p = state.pendingSchem[id];
        if (!p) return;
        b.disabled = true;
        await uploadSchematic(id, p.file, p.result);
        delete state.pendingSchem[id];
        await reloadTasks();
      } else if (act === "schem-cancel") {
        delete state.pendingSchem[id];
        const inp = document.querySelector(`[data-schem-input="${id}"]`);
        if (inp) inp.value = "";
        document.querySelector(`[data-schem-preview="${id}"]`).innerHTML = "";
      } else if (act === "copy-list") {
        const list = state.detailCache[b.dataset.key] || [];
        const text = list.map(([bid, n]) => `${blockName(bid)}: ${n}`).join("\n");
        await navigator.clipboard.writeText(text);
        const alt = b.innerHTML;
        b.innerHTML = `${ic("check", 14)} Kopiert`;
        setTimeout(() => { b.innerHTML = alt; }, 1500);
      } else if (act === "reassign-save") {
        const box = document.querySelector(`[data-details="${id}"]`);
        const ids = [...box.querySelectorAll('input[name="reassign_ids"]:checked')].map((x) => Number(x.value));
        await api(`/tasks/${id}/zuweisen`, { method: "POST", body: JSON.stringify({ user_ids: ids }) });
        await reloadTasks();
      } else {
        await runTaskAction(act, id, reloadTasks);
      }
    } catch (err) {
      alert(err.message);
      if (b) b.disabled = false;
    }
  };

  // ----- Änderungen: Schematic-Datei, Art, Termin -----
  $app.onchange = async (e) => {
    const inp = e.target.closest("[data-schem-input]");
    if (inp) {
      const id = Number(inp.dataset.schemInput);
      const prev = document.querySelector(`[data-schem-preview="${id}"]`);
      const file = inp.files[0];
      delete state.pendingSchem[id];
      if (!file) { prev.innerHTML = ""; return; }
      prev.innerHTML = `<div class="schem-reading">${ic("timer", 16)} Lese Schematic …</div>`;
      try {
        const result = await readSchematicFile(file);
        state.pendingSchem[id] = { file, result };
        prev.innerHTML = `
          <div class="schem-ok">${ic("check-circle", 18)}<div><b>${escapeHtml(file.name)}</b><br>${schematicSummaryHtml(result)}</div></div>
          <div class="schem-confirm">
            <button class="btn small" data-act="schem-confirm" data-id="${id}">${ic("plus", 14)} An Aufgabe hängen</button>
            <button class="btn small ghost" data-act="schem-cancel" data-id="${id}">Abbrechen</button>
          </div>`;
      } catch (err) {
        inp.value = "";
        prev.innerHTML = `<div class="error-msg">${escapeHtml(err.message)}</div>`;
      }
      return;
    }
    const artSel = e.target.closest("[data-art-select]");
    if (artSel) {
      try { await api(`/tasks/${artSel.dataset.artSelect}/art`, { method: "POST", body: JSON.stringify({ art: artSel.value }) }); await reloadTasks(); }
      catch (err) { alert(err.message); }
      return;
    }
    const tEl = e.target.closest("[data-termin-datum], [data-termin-zeit]");
    if (tEl) {
      const id = tEl.dataset.terminDatum || tEl.dataset.terminZeit;
      const datum = document.querySelector(`[data-termin-datum="${id}"]`).value;
      const zeit = document.querySelector(`[data-termin-zeit="${id}"]`).value;
      try { await api(`/tasks/${id}/termin`, { method: "POST", body: JSON.stringify({ datum, zeit }) }); await reloadTasks(); }
      catch (err) { alert(err.message); }
    }
  };
}

// =====================================================================
// ÜBERSICHT
// =====================================================================

async function renderDashboard(opts = {}) {
  const silent = opts.silent === true;
  if (state.tickHandle) clearInterval(state.tickHandle);
  if (state.workTimerHandle) clearInterval(state.workTimerHandle);

  if (!silent) $app.innerHTML = `<div class="empty">Lade Übersicht …</div>`;
  const me = await api("/me");
  state.me = me;
  applyTabVisibility();
  document.getElementById("whoAvatar").innerHTML = avatarHtml(me.avatar, 36);
  const [{ tasks }, { eintraege }] = await Promise.all([api("/tasks"), api("/kalender")]);
  state.tasks = tasks;

  const meineAufgaben = tasks.filter((t) => (t.zustaendig_user_id === me.id || (t.assignees || []).some((a) => a.id === me.id)) && t.status !== "ERLEDIGT").slice(0, 5);
  const erledigt = tasks.filter((t) => t.status === "ERLEDIGT");
  const offen = tasks.filter((t) => t.status !== "ERLEDIGT");
  const prozent = tasks.length ? Math.round((erledigt.length / tasks.length) * 100) : 0;
  const bloeckeOffen = offen.reduce((s, t) => s + (t.bloecke_gesamt || 0), 0);
  const bloeckeFertig = erledigt.reduce((s, t) => s + (t.bloecke_gesamt || 0), 0);
  const heutigDatum = todayStrLocal();
  const heutigeItems = buildZeitstrahlItems(tasks, eintraege, heutigDatum);

  $app.innerHTML = `
    <div class="page-head">
      <div>
        <h1>Willkommen, ${escapeHtml(me.vorname)}</h1>
        <div class="subtitle">Deine Online-Zeit, deine Aufgaben und der Baufortschritt auf einen Blick.
          ${me.rang ? ` Rang: <span class="rank-chip" style="border-color:${me.rang.farbe};color:${me.rang.farbe}">${escapeHtml(me.rang.name)}</span>` : ""}</div>
      </div>
    </div>

    <div class="stat-row">
      <div class="stat">${ic("clock", 20)}<div><div class="stat-num">${fmtStd(me.heute_std)}</div><div class="stat-label">Std. heute</div></div></div>
      <div class="stat">${ic("chart", 20)}<div><div class="stat-num">${fmtStd(me.gesamt_std)}</div><div class="stat-label">Std. gesamt</div></div></div>
      <div class="stat">${ic("coin", 20)}<div><div class="stat-num">${fmtZahl(me.punkte)}</div><div class="stat-label">Punkte</div></div></div>
      <div class="stat">${ic("tasks", 20)}<div><div class="stat-num">${offen.length}</div><div class="stat-label">Offene Aufgaben</div></div></div>
    </div>

    <div class="grid grid-2">
      <div class="panel">
        <h2>${ic("tasks", 19)} Meine Aufgaben</h2>
        ${meineAufgaben.length
          ? `<div class="task-grid">${meineAufgaben.map((t) => taskCardHtml(t, { compact: true })).join("")}</div>`
          : `<div class="empty">Keine offenen Aufgaben für dich. Schau bei „Aufgaben" vorbei und schnapp dir eine.</div>`}
      </div>

      <div class="panel switch-panel">
        <div class="power-caption">Online-Zeit</div>
        <div id="powerSwitch" class="power-switch ${me.online ? "on" : ""}">${ic("play", 30)}<span>${me.online ? "ON" : "OFF"}</span></div>
        <div class="power-readout" id="liveClock">${me.online ? fmtClock(Date.now() - new Date(me.online_seit)) : "00:00:00"}</div>
        <div class="power-caption">${me.online ? "läuft seit " + fmtDate(me.online_seit) : "Klicke zum Starten"}</div>
      </div>
    </div>

    <div class="panel">
      <div class="toolbar" style="margin-bottom:2px;">
        <h2 style="margin:0;">${ic("clock", 19)} Heutiger Zeitstrahl</h2>
        <button type="button" class="btn small secondary" data-goto-zeitstrahl>Ganzer Zeitstrahl ${ic("arrow", 14)}</button>
      </div>
      <div class="subtitle" style="margin:6px 0 0;">${fmtDatumKurz(heutigDatum)}</div>
      ${zeitstrahlTimelineHtml(heutigeItems, true)}
    </div>

    <div class="panel">
      <h2>${ic("hammer", 19)} Baufortschritt</h2>
      <div class="progress-wrap">
        <div class="progress-count">${erledigt.length} von ${tasks.length} Aufgaben erledigt</div>
        <div class="progress"><div class="progress-fill" style="width:${prozent}%"></div></div>
        <div class="progress-percent">${prozent}%</div>
      </div>
      <div class="mini-stats">
        <span class="mini-stat">${ic("blueprint", 15)} Blöcke in offenen Aufgaben <strong>${fmtZahl(bloeckeOffen)}</strong></span>
        <span class="mini-stat">${ic("check-circle", 15)} Blöcke in erledigten Aufgaben <strong>${fmtZahl(bloeckeFertig)}</strong></span>
      </div>
    </div>

    <div class="grid grid-2">
      <div class="panel">
        <h2>${ic("trophy", 19)} Abzeichen</h2>
        ${me.badge.current
          ? `<div class="badge-row"><span class="badge-icon">${ic(me.badge.current.icon, 28)}</span><div><div class="badge-name">${escapeHtml(me.badge.current.name)}</div>${me.badge.next ? `<div class="badge-next">Nächstes Ziel: ${escapeHtml(me.badge.next.name)} bei ${me.badge.next.std} Std.</div>` : `<div class="badge-next">Höchste Stufe erreicht!</div>`}</div></div>`
          : `<div class="badge-row"><span class="badge-icon">${ic("cube", 28)}</span><div><div class="badge-name">Noch kein Abzeichen</div><div class="badge-next">Erstes Ziel: Grundstein gelegt bei 1 Std.</div></div></div>`}
      </div>

      <div class="panel">
        <h2>${ic("user", 19)} Dein Avatar</h2>
        <div class="subtitle" style="margin-bottom:12px;">Standard ist dein Minecraft-Kopf. Du kannst ihn durch ein Symbol ersetzen.</div>
        <div class="avatar-picker">
          <button class="avatar-opt ${!me.avatar || me.avatar.typ !== "icon" ? "selected" : ""}" data-avatar="" title="Minecraft-Kopf">${avatarHtml({ typ: "kopf", wert: `https://mc-heads.net/avatar/${encodeURIComponent(me.gamertag)}/48` }, 40)}</button>
          ${Icons.AVATARE.map((k) => `<button class="avatar-opt ${me.avatar && me.avatar.wert === k ? "selected" : ""}" data-avatar="${k}">${avatarHtml({ typ: "icon", wert: k }, 40)}</button>`).join("")}
        </div>
      </div>
    </div>
  `;

  document.getElementById("powerSwitch").onclick = async () => {
    try { await api("/session/toggle", { method: "POST" }); renderDashboard(); }
    catch (e) { alert(e.message); }
  };

  document.querySelectorAll("[data-avatar]").forEach((b) => b.onclick = async () => {
    try { await api("/me/avatar", { method: "POST", body: JSON.stringify({ avatar: b.dataset.avatar }) }); renderDashboard(); }
    catch (e) { alert(e.message); }
  });

  document.querySelectorAll("[data-goto-zeitstrahl]").forEach((b) => b.onclick = () => {
    state.zeitstrahlDatum = heutigDatum;
    state.view = "zeitstrahl";
    render();
  });
  wireZeitstrahlLinks();

  $app.onclick = async (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    if (b.dataset.act === "goto-aufgaben") { state.view = "aufgaben"; render(); return; }
    try { await runTaskAction(b.dataset.act, Number(b.dataset.id), () => renderDashboard()); }
    catch (err) { alert(err.message); }
  };

  if (me.online) {
    const since = new Date(me.online_seit).getTime();
    state.tickHandle = setInterval(() => {
      const el = document.getElementById("liveClock");
      if (el) el.textContent = fmtClock(Date.now() - since);
    }, 1000);
  }
  startWorkTimerTicker();

  if (heutigeItems.some((it) => it.status === "LAEUFT")) {
    state.zeitstrahlHandle = setInterval(() => {
      if (state.view === "dashboard") renderDashboard({ silent: true });
    }, 20000);
  }
}

// =====================================================================
// ZEITSTRAHL (24-Stunden-Tagesplan für Aufgaben & Kalender)
// =====================================================================

const ZEITSTRAHL_GOTO_VIEW = { task: "aufgaben", kalender: "kalender", event: "kalender" };
function wireZeitstrahlLinks() {
  document.querySelectorAll("[data-zsgoto]").forEach((el) => el.onclick = () => {
    state.view = ZEITSTRAHL_GOTO_VIEW[el.dataset.zsgoto] || "dashboard";
    render();
  });
}

function buildZeitstrahlItems(tasks, eintraege, datum) {
  const items = [];
  tasks.forEach((t) => {
    if (t.geplant_datum === datum && t.geplant_zeit) {
      items.push({
        kind: "task", art: t.art, id: t.id, titel: t.titel, zeit: t.geplant_zeit, status: t.status,
        erwartetSek: t.erwartete_sekunden || 0,
        verbrauchtSek: t.verbrauchte_sekunden || 0,
        startZeitIso: t.start_zeit || null,
      });
    }
  });
  eintraege.forEach((e) => {
    if (e.datum === datum && e.zeit) {
      items.push({
        kind: e.typ === "EVENT" ? "event" : "kalender",
        id: e.id, titel: e.titel, zeit: e.zeit, status: "",
        erwartetSek: e.erwartete_sekunden || 0, verbrauchtSek: 0, startZeitIso: null,
      });
    }
  });
  return items;
}

async function renderZeitstrahl(opts = {}) {
  const silent = opts.silent === true;
  if (state.zeitstrahlHandle) clearInterval(state.zeitstrahlHandle);
  if (!silent) $app.innerHTML = `<div class="empty">Lade Zeitstrahl …</div>`;
  if (!state.zeitstrahlDatum) state.zeitstrahlDatum = todayStrLocal();
  const datum = state.zeitstrahlDatum;
  const [{ tasks }, { eintraege }] = await Promise.all([api("/tasks"), api("/kalender")]);
  const items = buildZeitstrahlItems(tasks, eintraege, datum);
  const istHeute = datum === todayStrLocal();

  $app.innerHTML = `
    <div class="page-head">
      <div>
        <h1>Zeitstrahl</h1>
        <div class="subtitle">Geplante Aufgaben und Kalender-Einträge im 24-Stunden-Überblick. Termin und Dauer legst du beim Anlegen fest (oder später in den Details der Aufgabe). Läuft etwas länger als geplant, wächst der Balken rot weiter. Ein Klick auf einen Balken öffnet den passenden Bereich.</div>
      </div>
    </div>

    <div class="panel">
      <div class="zeitstrahl-nav">
        <button type="button" class="btn small secondary" id="zsPrev">${ic("chevron-left", 14)} Vorheriger Tag</button>
        <input type="date" id="zsDatum" value="${datum}" class="select-dark" />
        <button type="button" class="btn small secondary" id="zsToday">Heute</button>
        <button type="button" class="btn small secondary" id="zsNext">Nächster Tag ${ic("chevron-right", 14)}</button>
      </div>
      <div class="subtitle" style="margin:10px 0 0;">${fmtDatumKurz(datum)}</div>
      ${zeitstrahlTimelineHtml(items, istHeute)}
      <div class="zeitstrahl-legende">
        <span><i class="lg-BAUEN"></i> Bauen</span>
        <span><i class="lg-FARMEN"></i> Blöcke farmen</span>
        <span><i class="lg-ANDERES"></i> Anderes</span>
        <span><i class="lg-kalender"></i> Kalender-Eintrag</span>
        <span><i class="lg-event"></i> Event</span>
        <span><i class="lg-laeuft"></i> läuft gerade</span>
        <span><i class="lg-over"></i> über der geplanten Zeit</span>
      </div>
    </div>
  `;

  document.getElementById("zsDatum").onchange = (e) => { state.zeitstrahlDatum = e.target.value || todayStrLocal(); renderZeitstrahl(); };
  document.getElementById("zsToday").onclick = () => { state.zeitstrahlDatum = todayStrLocal(); renderZeitstrahl(); };
  document.getElementById("zsPrev").onclick = () => { state.zeitstrahlDatum = shiftDatum(state.zeitstrahlDatum, -1); renderZeitstrahl(); };
  document.getElementById("zsNext").onclick = () => { state.zeitstrahlDatum = shiftDatum(state.zeitstrahlDatum, 1); renderZeitstrahl(); };
  wireZeitstrahlLinks();

  if (items.some((it) => it.status === "LAEUFT")) {
    state.zeitstrahlHandle = setInterval(() => {
      if (state.view === "zeitstrahl") renderZeitstrahl({ silent: true });
    }, 20000);
  }
}

function shiftDatum(datum, deltaDays) {
  const d = new Date(datum + "T00:00:00");
  d.setDate(d.getDate() + deltaDays);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

function zeitToMinuten(zeit) {
  const [h, m] = zeit.split(":").map(Number);
  return h * 60 + (m || 0);
}

function berechneAktuelleSekunden(it, jetztMs) {
  let sek = it.verbrauchtSek || 0;
  if (it.status === "LAEUFT" && it.startZeitIso) {
    sek += Math.max(0, (jetztMs - new Date(it.startZeitIso).getTime()) / 1000);
  }
  return sek;
}

// Überlappende Termine bekommen eigene Spuren (wie ein kleines Gantt-Diagramm).
function zeitstrahlTimelineHtml(items, istHeute) {
  if (!items.length) return `<div class="empty" style="margin-top:14px;">Für diesen Tag sind noch keine Termine geplant.</div>`;

  const jetztMs = Date.now();
  const sorted = [...items].sort((a, b) => zeitToMinuten(a.zeit) - zeitToMinuten(b.zeit));
  const laneEnden = [];
  sorted.forEach((it) => {
    const start = zeitToMinuten(it.zeit);
    const aktuelleSek = berechneAktuelleSekunden(it, jetztMs);
    const geplantDauerMin = it.erwartetSek > 0 ? it.erwartetSek / 60 : 30;
    const isOvertime = it.erwartetSek > 0 && aktuelleSek > it.erwartetSek;
    const ende = start + Math.max(10, geplantDauerMin, aktuelleSek / 60);
    it._start = start; it._ende = ende; it._overtime = isOvertime;
    let lane = laneEnden.findIndex((e) => e <= start);
    if (lane === -1) { lane = laneEnden.length; laneEnden.push(ende); } else laneEnden[lane] = ende;
    it._lane = lane;
  });
  const laneHoehe = 54;
  const gesamtHoehe = laneEnden.length * laneHoehe + 24;
  const stunden = Array.from({ length: 25 }, (_, i) => i);
  const jetztMin = new Date().getHours() * 60 + new Date().getMinutes();

  return `
    <div class="zeitstrahl-wrap">
      <div class="zeitstrahl-hours">
        ${stunden.map((h) => `<span class="zeitstrahl-hour" style="left:${(h / 24) * 100}%">${String(h).padStart(2, "0")}</span>`).join("")}
      </div>
      <div class="zeitstrahl-track" style="height:${gesamtHoehe}px">
        ${stunden.map((h) => `<div class="zeitstrahl-gridline" style="left:${(h / 24) * 100}%"></div>`).join("")}
        ${istHeute ? `<div class="zeitstrahl-nowline" style="left:${(jetztMin / 1440) * 100}%" title="Jetzt"></div>` : ""}
        ${sorted.map((it) => {
          const left = (it._start / 1440) * 100;
          const width = Math.max(0.9, ((it._ende - it._start) / 1440) * 100);
          const top = it._lane * laneHoehe + 14;
          const cls = [
            it.kind === "task" ? "task art-" + (it.art || "ANDERES") : it.kind,
            (it.status === "ERLEDIGT") ? "fertig" : "",
            it.status === "LAEUFT" ? "laeuft" : "",
            it._overtime ? "overtime" : "",
          ].filter(Boolean).join(" ");
          return `<div class="zeitstrahl-block ${cls}" data-zsgoto="${it.kind}" style="left:${left}%;width:${width}%;top:${top}px;height:${laneHoehe - 12}px" title="${escapeHtml(it.titel)} · ${it.zeit} Uhr${it._overtime ? " · über der geplanten Zeit" : ""}">
            <span class="zeitstrahl-block-zeit">${it.zeit}</span>
            <span class="zeitstrahl-block-titel">${escapeHtml(it.titel)}</span>
          </div>`;
        }).join("")}
      </div>
    </div>`;
}

// ---------- Punkte-Shop ----------

async function renderShop() {
  $app.innerHTML = `<div class="empty">Lade Shop …</div>`;
  const [{ items }, { kaeufe }] = await Promise.all([api("/shop/items"), api("/shop/kaeufe")]);

  $app.innerHTML = `
    <div class="page-head"><div><h1>Punkte-Shop</h1>
    <div class="subtitle">Du hast <strong>${ic("coin", 15)} ${state.me.punkte}</strong> Punkte. Gib sie hier aus!</div></div></div>

    ${state.me.is_admin ? `
    <div class="panel">
      <h2>Neues Angebot erstellen</h2>
      <form id="shopForm" class="task-form">
        <input type="text" name="titel" placeholder="z. B. Diamantschwert" required />
        <input type="text" name="beschreibung" placeholder="Was bekommt man dafür?" style="flex:2;min-width:220px;" />
        <input type="number" name="kosten" min="1" placeholder="Punktekosten" class="num-input" style="width:120px;height:40px;" required />
        <button class="btn small" type="submit">Angebot anlegen</button>
      </form>
    </div>` : ""}

    <div class="panel">
      <h2>Angebote</h2>
      ${items.length ? `<div class="shop-grid">${items.map((i) => shopItemHtml(i)).join("")}</div>` : `<div class="empty">Noch keine Angebote im Shop.</div>`}
    </div>

    <div class="panel">
      <h2>${state.me.is_admin ? "Alle Bestellungen" : "Deine Bestellungen"}</h2>
      ${kaeufe.length ? `
      <div class="table-wrap">
        <table>
          <thead><tr>${state.me.is_admin ? "<th>Spieler</th>" : ""}<th>Angebot</th><th>Kosten</th><th>Datum</th><th>Status</th>${state.me.is_admin ? "<th></th>" : ""}</tr></thead>
          <tbody>${kaeufe.map((k) => `<tr>
            ${state.me.is_admin ? `<td>${escapeHtml(k.user_name)}</td>` : ""}
            <td>${escapeHtml(k.item_titel)}</td><td>${ic("coin", 14)} ${k.kosten}</td><td>${fmtDate(k.erstellt_am)}</td>
            <td>${k.status === "ABGESCHLOSSEN" ? `${ic("check-circle", 15)} Ausgeliefert` : `${ic("hourglass", 15)} Offen`}</td>
            ${state.me.is_admin ? `<td>${k.status === "OFFEN" ? `<button class="btn small secondary" data-fulfil="${k.id}">Als erledigt markieren</button>` : ""}</td>` : ""}
          </tr>`).join("")}</tbody>
        </table>
      </div>` : `<div class="empty">Noch keine Bestellungen.</div>`}
    </div>
  `;

  if (state.me.is_admin) {
    document.getElementById("shopForm").onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      try {
        await api("/shop/items", { method: "POST", body: JSON.stringify({ titel: f.get("titel"), beschreibung: f.get("beschreibung"), kosten: Number(f.get("kosten")) }) });
        renderShop();
      } catch (err) { alert(err.message); }
    };
    document.querySelectorAll("[data-toggleitem]").forEach((b) => b.onclick = async () => { try { await api(`/shop/items/${b.dataset.toggleitem}/toggle`, { method: "POST" }); renderShop(); } catch (e) { alert(e.message); } });
    document.querySelectorAll("[data-delitem]").forEach((b) => b.onclick = async () => {
      if (!confirm("Angebot wirklich löschen?")) return;
      try { await api(`/shop/items/${b.dataset.delitem}`, { method: "DELETE" }); renderShop(); } catch (e) { alert(e.message); }
    });
    document.querySelectorAll("[data-fulfil]").forEach((b) => b.onclick = async () => {
      try { await api(`/shop/kaeufe/${b.dataset.fulfil}/erledigt`, { method: "POST" }); renderShop(); } catch (e) { alert(e.message); }
    });
  }
  document.querySelectorAll("[data-buy]").forEach((b) => b.onclick = async () => {
    if (!confirm(`Für ${b.dataset.kosten} Punkte kaufen?`)) return;
    try { await api(`/shop/items/${b.dataset.buy}/kaufen`, { method: "POST" }); state.me = await api("/me"); renderShop(); }
    catch (e) { alert(e.message); }
  });
}

function shopItemHtml(i) {
  const leistbar = state.me.punkte >= i.kosten;
  return `<div class="shop-card ${i.aktiv ? "" : "inaktiv"}">
    <div class="shop-card-title">${escapeHtml(i.titel)}</div>
    ${i.beschreibung ? `<div class="shop-card-desc">${escapeHtml(i.beschreibung)}</div>` : ""}
    <div class="shop-card-foot">
      <span class="punkte-tag big">${ic("coin", 14)} ${i.kosten}</span>
      ${state.me.is_admin
        ? `<span class="shop-admin-actions"><button class="btn small secondary" data-toggleitem="${i.id}">${i.aktiv ? "Deaktivieren" : "Aktivieren"}</button> <button class="btn small secondary" data-delitem="${i.id}">${ic("trash", 14)}</button></span>`
        : `<button class="btn small" data-buy="${i.id}" data-kosten="${i.kosten}" ${i.aktiv && leistbar ? "" : "disabled"}>${!i.aktiv ? "Nicht verfügbar" : leistbar ? "Kaufen" : "Zu wenig Punkte"}</button>`}
    </div>
  </div>`;
}


// ---------- Kalender ----------

async function renderKalender() {
  $app.innerHTML = `<div class="empty">Lade Kalender …</div>`;
  const { eintraege } = await api("/kalender");
  const heute = todayStrLocal();
  const kommend = eintraege.filter((e) => e.datum >= heute);
  const vergangen = eintraege.filter((e) => e.datum < heute);

  $app.innerHTML = `
    <div class="page-head"><div><h1>Kalender</h1>
    <div class="subtitle">Termine & Events der Dorfgemeinschaft. Bei Events kannst du abstimmen, ob du Zeit hast. Trag optional eine Dauer ein, dann erscheint der Termin auch im Zeitstrahl.</div></div></div>

    ${state.me.kann_kalender_erstellen || state.me.is_admin ? `
    <div class="panel">
      <h2>Neuen Eintrag erstellen</h2>
      <form id="kalForm" class="task-form" style="flex-wrap:wrap;">
        <select name="typ" class="select-dark">
          <option value="EINTRAG">Eintrag</option>
          <option value="EVENT">Event (mit Abstimmung)</option>
        </select>
        <input type="text" name="titel" placeholder="Titel" required style="flex:1;min-width:180px;" />
        <input type="date" name="datum" class="select-dark" required />
        <input type="time" name="zeit" class="select-dark" />
        ${zeitEingabeHtml()}
        <input type="text" name="beschreibung" placeholder="Beschreibung (optional, mehrere Zeilen möglich)" style="flex:2;min-width:220px;" />
        <button class="btn small" type="submit">Eintragen</button>
      </form>
    </div>` : ""}

    <div class="panel">
      <h2>Kommende Termine</h2>
      ${kommend.length ? `<div class="kalender-list">${kommend.map(kalenderItemHtml).join("")}</div>` : `<div class="empty">Keine kommenden Termine.</div>`}
    </div>

    ${vergangen.length ? `
    <div class="panel">
      <h2>Vergangen</h2>
      <div class="kalender-list">${vergangen.slice().reverse().slice(0, 10).map(kalenderItemHtml).join("")}</div>
    </div>` : ""}
  `;

  if (state.me.kann_kalender_erstellen || state.me.is_admin) {
    document.getElementById("kalForm").onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      try {
        await api("/kalender", {
          method: "POST",
          body: JSON.stringify({
            typ: f.get("typ"),
            titel: f.get("titel"),
            datum: f.get("datum"),
            zeit: f.get("zeit") || null,
            beschreibung: f.get("beschreibung"),
            erwartete_minuten: getErwarteteMinuten(e.target),
          }),
        });
        renderKalender();
      } catch (err) { alert(err.message); }
    };
  }
  document.querySelectorAll("[data-kaldelete]").forEach((b) => b.onclick = async () => {
    if (!confirm("Eintrag wirklich löschen?")) return;
    try { await api(`/kalender/${b.dataset.kaldelete}`, { method: "DELETE" }); renderKalender(); } catch (e) { alert(e.message); }
  });
  document.querySelectorAll("[data-vote]").forEach((b) => b.onclick = async () => {
    try { await api(`/kalender/${b.dataset.entry}/vote`, { method: "POST", body: JSON.stringify({ antwort: b.dataset.vote }) }); renderKalender(); }
    catch (e) { alert(e.message); }
  });
}

function kalenderDauerBadgeHtml(e) {
  if (!e.erwartete_sekunden) return "";
  return `<div class="kalender-meta">${ic("hourglass", 14)} Dauer: ${fmtHM(e.erwartete_sekunden)} Std.</div>`;
}

function kalenderItemHtml(e) {
  const kannLoeschen = state.me.is_admin || e.erstellt_von === state.me.id;
  if (e.typ === "EVENT") {
    return `<div class="kalender-item event">
      <div class="kalender-datum">${fmtDatumKurz(e.datum)}${e.zeit ? " · " + e.zeit + " Uhr" : ""}</div>
      <div class="kalender-titel">${ic("star", 15)} ${escapeHtml(e.titel)} ${kannLoeschen ? `<button class="ghost-btn tiny" data-kaldelete="${e.id}">${ic("trash", 14)}</button>` : ""}</div>
      ${e.beschreibung ? `<div class="kalender-desc">${nl2br(escapeHtml(e.beschreibung))}</div>` : ""}
      ${kalenderDauerBadgeHtml(e)}
      <div class="kalender-meta">von ${escapeHtml(e.ersteller_name || "?")}</div>
      <div class="vote-row">
        <button class="btn small ${e.meine_stimme === 'ZEIT' ? '' : 'secondary'}" data-vote="ZEIT" data-entry="${e.id}">${ic("check-circle", 15)} Zeit (${e.zeit_count})</button>
        <button class="btn small ${e.meine_stimme === 'KEINE_ZEIT' ? '' : 'secondary'}" data-vote="KEINE_ZEIT" data-entry="${e.id}">${ic("x-circle", 15)} Keine Zeit (${e.keine_zeit_count})</button>
      </div>
    </div>`;
  }
  return `<div class="kalender-item">
    <div class="kalender-datum">${fmtDatumKurz(e.datum)}${e.zeit ? " · " + e.zeit + " Uhr" : ""}</div>
    <div class="kalender-titel">${escapeHtml(e.titel)} ${kannLoeschen ? `<button class="ghost-btn tiny" data-kaldelete="${e.id}">${ic("trash", 14)}</button>` : ""}</div>
    ${e.beschreibung ? `<div class="kalender-desc">${nl2br(escapeHtml(e.beschreibung))}</div>` : ""}
    ${kalenderDauerBadgeHtml(e)}
    <div class="kalender-meta">von ${escapeHtml(e.ersteller_name || "?")}</div>
  </div>`;
}


// ---------- Dokumente & Dateien ----------

function dateiIcon(contentType) {
  const t = contentType || "";
  if (t.startsWith("image/")) return ic("image", 18);
  if (t.includes("zip") || t.includes("rar") || t.includes("7z")) return ic("archive", 18);
  return ic("file", 18);
}

async function renderDateien() {
  $app.innerHTML = `<div class="empty">Lade Dokumente …</div>`;
  const { dateien } = await api("/dateien");

  $app.innerHTML = `
    <div class="page-head"><div><h1>Dokumente & Dateien</h1>
    <div class="subtitle">${state.me.is_admin ? "Lade Baupläne, Regeln oder sonstige Dokumente hoch — die ganze Dorfgemeinschaft kann sie hier herunterladen." : "Hier findest du alle Dokumente, die der Admin hochgeladen hat."}</div></div></div>

    ${state.me.is_admin ? `
    <div class="panel">
      <h2>Neue Datei hochladen</h2>
      <form id="dateiForm" class="task-form" style="flex-wrap:wrap;">
        <input type="file" name="datei" id="dateiInput" required style="flex:1;min-width:220px;" />
        <input type="text" name="beschreibung" placeholder="Beschreibung (optional)" style="flex:2;min-width:220px;" />
        <button class="btn small" type="submit">Hochladen</button>
      </form>
      <div id="dateiUploadStatus" class="subtitle" style="margin:10px 0 0;"></div>
    </div>` : ""}

    <div class="panel">
      <h2>Alle Dokumente (${dateien.length})</h2>
      ${dateien.length ? `<ul class="task-list">${dateien.map(dateiItemHtml).join("")}</ul>` : `<div class="empty">Noch keine Dateien hochgeladen.</div>`}
    </div>
  `;

  if (state.me.is_admin) {
    document.getElementById("dateiForm").onsubmit = async (e) => {
      e.preventDefault();
      const form = e.target;
      const fileInput = document.getElementById("dateiInput");
      if (!fileInput.files.length) return;
      const statusEl = document.getElementById("dateiUploadStatus");
      const fd = new FormData();
      fd.append("datei", fileInput.files[0]);
      fd.append("beschreibung", form.beschreibung.value || "");
      statusEl.textContent = "Lade hoch …";
      try {
        const headers = {};
        if (state.token) headers.authorization = "Bearer " + state.token;
        const res = await fetch(API + "/dateien/upload", { method: "POST", headers, body: fd });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Upload fehlgeschlagen.");
        statusEl.textContent = "";
        renderDateien();
      } catch (err) {
        statusEl.textContent = "";
        alert(err.message);
      }
    };
  }

  document.querySelectorAll("[data-dateidownload]").forEach((b) => b.onclick = async () => {
    const id = b.dataset.dateidownload;
    const name = b.dataset.dateiname;
    const originalText = b.innerHTML;
    b.textContent = "Lädt …";
    try {
      const headers = {};
      if (state.token) headers.authorization = "Bearer " + state.token;
      const res = await fetch(`${API}/dateien/${id}/download`, { headers });
      if (!res.ok) throw new Error("Download fehlgeschlagen.");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(err.message);
    } finally {
      b.innerHTML = originalText;
    }
  });

  document.querySelectorAll("[data-dateidelete]").forEach((b) => b.onclick = async () => {
    if (!confirm("Diese Datei wirklich löschen?")) return;
    try { await api(`/dateien/${b.dataset.dateidelete}`, { method: "DELETE" }); renderDateien(); }
    catch (e) { alert(e.message); }
  });
}

function dateiItemHtml(d) {
  return `<li class="task-item">
    <span class="titel">${dateiIcon(d.content_type)} ${escapeHtml(d.dateiname)}<span class="punkte-tag">${fmtBytes(d.groesse_bytes)}</span>
      ${d.beschreibung ? `<div class="task-meta">${escapeHtml(d.beschreibung)}</div>` : ""}
      <div class="task-meta">von ${escapeHtml(d.hochgeladen_name || "?")} · ${fmtDate(d.hochgeladen_am)}</div>
    </span>
    <button class="btn small secondary" data-dateidownload="${d.id}" data-dateiname="${escapeHtml(d.dateiname)}">${ic("download", 14)} Download</button>
    ${state.me.is_admin ? `<button class="btn small secondary" data-dateidelete="${d.id}">${ic("trash", 14)}</button>` : ""}
  </li>`;
}

// ---------- Kodex ----------

// ---------- Kodex ----------

function renderKodex() {
  $app.innerHTML = `
    <div class="page-head"><div><h1>Der Kodex von St. Cobble</h1>
    <div class="subtitle">Verabschiedet vom Dorfrat, ratifiziert von der Dorfgemeinschaft, ignoriert von allen — wie es sich für ein anständiges Dorf gehört.</div></div></div>

    <div class="panel kodex-panel">
      <h2>Präambel</h2>
      <p>Wir, die freien Bürger und Leibeigenen von St. Cobble, verpflichten uns hiermit feierlich, dieses Dorf zu errichten —
      Balken für Balken, Brotzeit für Brotzeit. Dieser Kodex regelt, was Excel-Tabellen nicht regeln konnten:
      unsere Dorfehre.</p>
    </div>

    <div class="panel kodex-panel">
      <h2>Die 12 Gebote des Dorfes</h2>
      <ol class="kodex-list">
        <li><strong>Du sollst die Stoppuhr ehren.</strong> Wer „ON" schaltet und dann zum Marktplatz schlendern geht, betrügt nicht die Dorfkasse — er betrügt das ganze Dorf.</li>
        <li><strong>Du sollst keine schiefen Fachwerkbalken setzen.</strong> Häuser, die schief sind, werden im Kodex-Gericht öffentlich besprochen (bei Bedarf mit Bauplan-Diagramm).</li>
        <li><strong>Du sollst deine Aufgaben nicht auf ewig „LÄUFT" stehen lassen.</strong> Niemand glaubt dir, dass du seit drei Tagen an einem Brunnen baust.</li>
        <li><strong>Du sollst Punkte nicht erschleichen.</strong> Selbst-Zuweisung von Bonuspunkten führt zur sofortigen Rückstufung zum Leibeigenen.</li>
        <li><strong>Du sollst den Admin nicht anschreien</strong>, wenn dein Shop-Kauf noch „offen" ist. Die Lieferkette ist ehrenamtlich, nicht der Kaufmannsbund.</li>
        <li><strong>Du sollst zu Events abstimmen</strong>, auch wenn die Antwort „keine Zeit, ich melke gerade die Kühe" lautet. Ehrlichkeit vor Höflichkeit.</li>
        <li><strong>Du sollst dein Dorf nicht heimlich verlassen</strong>, ohne wenigstens ein Meme als Abschiedsgeschenk am Marktplatz zu hinterlassen.</li>
        <li><strong>Du sollst keine Blöcke stehlen</strong>, die für die Kirche oder die Stadtmauer vorgesehen sind — auch nicht „nur ausleihen".</li>
        <li><strong>Du sollst dein Avatar-Symbol mit Bedacht wählen.</strong> Eine Krone als Leibeigener wirft Fragen auf, ist aber nicht verboten.</li>
        <li><strong>Du sollst die Rangliste nicht anzweifeln</strong>, nur weil du auf Platz 7 stehst. Die Dorfchronik lügt nicht (meistens).</li>
        <li><strong>Du sollst dem Dorf Ehre erweisen</strong>, wenn ein Gebäude fertiggestellt wird. Ein kurzes „nice, St. Cobble wächst!" reicht völlig.</li>
        <li><strong>Du sollst diesen Kodex weitererzählen</strong> — mündlich, feierlich, am besten mit Echo-Effekt im Voice-Chat.</li>
      </ol>
    </div>

    <div class="panel kodex-panel">
      <h2>Strafenkatalog (unverbindlich, aber gefürchtet)</h2>
      <ul class="kodex-list">
        <li>Aufgabe erstellt und nie gestartet – 1× Brot backen für alle Online-Mitglieder</li>
        <li>Gebäude schief gebaut – öffentliches Foto in der Rangliste-Ehrentafel (fiktiv, aber schmerzhaft)</li>
        <li>Shop-Punkte verprasst und dann „Kredit" gefordert – Rang-Degradierung um eine Stufe (symbolisch)</li>
        <li>Diesen Kodex ungelesen weggeklickt – nichts, wir merken es eh nicht</li>
      </ul>
    </div>

    <div class="panel kodex-panel">
      <h2>Schlussformel</h2>
      <p>Erhoben von Kelle und Axt, besiegelt mit virtuellem Lehm und Cobblestone — dieser Kodex tritt mit sofortiger Wirkung in Kraft
      und bleibt gültig, bis das Dorf eröffnet, das WLAN ausfällt oder jemand eine bessere Idee hat.
      Möge eure Online-Zeit lang und eure Aufgabenliste kurz sein.</p>
    </div>
  `;
}


// ---------- Zeitlog, Rangliste, Statistik, Verwaltung ----------

async function renderZeitlog() {
  $app.innerHTML = `<div class="empty">Lade Zeitlog …</div>`;
  const { zeitlog } = await api("/zeitlog");

  $app.innerHTML = `
    <div class="toolbar">
      <div><h1>Zeitlog</h1><div class="subtitle" style="margin-bottom:0;">Alle abgeschlossenen Online-Sessions</div></div>
      <a class="btn small secondary" href="${API}/zeitlog/export" target="_blank">CSV exportieren</a>
    </div>
    <div class="panel table-wrap">
      ${zeitlog.length ? `
      <table>
        <thead><tr><th>Datum</th><th>Gamertag</th><th>Start</th><th>Ende</th><th>Dauer (Std.)</th><th>Session</th></tr></thead>
        <tbody>${zeitlog.map((s) => `<tr>
          <td>${s.datum}</td><td>${escapeHtml(s.gamertag)}</td>
          <td>${fmtDate(s.start)}</td><td>${fmtDate(s.ende)}</td>
          <td>${fmtStd(s.dauer_std)}</td><td>${s.session_code || "–"}</td>
        </tr>`).join("")}</tbody>
      </table>` : `<div class="empty">Noch keine Sessions abgeschlossen.</div>`}
    </div>
  `;
}

// ---------- Leaderboard ----------

async function renderLeaderboard() {
  $app.innerHTML = `<div class="empty">Lade Rangliste …</div>`;
  const { leaderboard } = await api("/leaderboard");

  $app.innerHTML = `
    <h1>Zeit-Rangliste</h1>
    <div class="subtitle">Wer hat am meisten an St. Cobble gebaut?</div>
    <div class="panel table-wrap">
      ${leaderboard.length ? leaderboardTableHtml(leaderboard, true) : `<div class="empty">Noch keine Bauzeit erfasst.</div>`}
    </div>
  `;
}

function leaderboardTableHtml(rows, full = false) {
  return `<table>
    <thead><tr><th>Rang</th><th>Spieler</th><th>Std. gesamt</th>${full ? "<th>Sessions</th><th>Ø Session</th><th>Heute</th>" : ""}<th>Punkte</th><th>Status</th></tr></thead>
    <tbody>${rows.map((r) => `<tr class="rank-${r.rang}">
      <td class="rang-num">#${r.rang}</td>
      <td class="spieler-cell">${avatarHtml(r.avatar, 22)} ${escapeHtml(r.name)} <span style="color:var(--text-dim)">(${escapeHtml(r.gamertag)})</span> ${r.badge ? ic(r.badge.icon, 16) : ""}</td>
      <td>${fmtStd(r.gesamt_std)}</td>
      ${full ? `<td>${r.sessions}</td><td>${fmtStd(r.avg_std)}</td><td>${fmtStd(r.heute_std)}</td>` : ""}
      <td>${ic("coin", 14)} ${r.punkte}</td>
      <td><span class="online-dot ${r.status === "ON" ? "on" : ""}"></span>${r.status}${r.via_mc ? " " + ic("pickaxe", 14) : ""}</td>
    </tr>`).join("")}</tbody>
  </table>`;
}

// ---------- Statistik (Log + Profile) — ab bestimmtem Rang / Admin ----------

async function renderStatistik() {
  if (!(state.me.is_admin || state.me.kann_statistiken_sehen)) { $app.innerHTML = `<div class="empty">Kein Zugriff.</div>`; return; }
  $app.innerHTML = `<div class="empty">Lade Statistik …</div>`;
  const [{ log }, { profile }] = await Promise.all([api("/statistik/log"), api("/statistik/profile")]);

  $app.innerHTML = `
    <h1>Statistik</h1>
    <div class="subtitle">Aktivitätslog & Profile aller registrierten Spieler.</div>

    <div class="panel">
      <h2>Profile</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Konto-ID</th><th>Name</th><th>Gamertag</th><th>Rang</th><th>Std. gesamt</th><th>Punkte</th><th>Aufgaben erledigt</th><th>Status</th></tr></thead>
          <tbody>${profile.map((p) => `<tr>
            <td>${p.konto_id}</td><td class="spieler-cell">${avatarHtml(p.avatar, 20)} ${escapeHtml(p.vorname)} ${escapeHtml(p.nachname)}</td><td>${escapeHtml(p.gamertag)}</td>
            <td><span class="rank-chip" style="border-color:${p.rang_farbe};color:${p.rang_farbe}">${escapeHtml(p.rang)}</span></td>
            <td>${fmtStd(p.gesamt_std)}</td><td>${ic("coin", 14)} ${p.punkte}</td><td>${p.aufgaben_erledigt}</td>
            <td>${p.aktiv ? '<span class="online-dot on"></span>Aktiv' : '<span class="online-dot off"></span>Gesperrt'}</td>
          </tr>`).join("")}</tbody>
        </table>
      </div>
    </div>

    <div class="panel">
      <h2>Aktivitätslog</h2>
      <div class="subtitle" style="margin-bottom:12px;">Wer war wann wie lange online und wie viele Aufgaben hat er in dieser Zeit erledigt.</div>
      <div class="table-wrap">
        ${log.length ? `<table>
          <thead><tr><th>Name</th><th>Datum</th><th>Von</th><th>Bis</th><th>Dauer (Std.)</th><th>Aufgaben erledigt</th></tr></thead>
          <tbody>${log.map((l) => `<tr>
            <td>${escapeHtml(l.name)} <span style="color:var(--text-dim)">(${escapeHtml(l.gamertag)})</span></td>
            <td>${l.datum}</td><td>${fmtDate(l.start)}</td><td>${fmtDate(l.ende)}</td>
            <td>${fmtStd(l.dauer_std)}</td><td>${l.aufgaben_erledigt}</td>
          </tr>`).join("")}</tbody>
        </table>` : `<div class="empty">Noch keine abgeschlossenen Sessions.</div>`}
      </div>
    </div>
  `;
}

// ---------- Admin ----------

async function renderAdmin() {
  if (!state.me.is_admin) { $app.innerHTML = `<div class="empty">Kein Zugriff.</div>`; return; }
  $app.innerHTML = `<div class="empty">Lade Verwaltung …</div>`;
  const [{ konten }, { ranks }] = await Promise.all([api("/admin/konten"), api("/ranks")]);
  const pending = konten.filter((k) => !k.freigegeben);
  const aktive = konten.filter((k) => k.freigegeben);

  $app.innerHTML = `
    <h1>Verwaltung</h1>
    <div class="subtitle">Konten freigeben, sperren, Ränge verteilen & verwalten.</div>

    ${pending.length ? `
    <div class="panel">
      <h2>${ic("hourglass", 19)} Wartet auf Freigabe (${pending.length})</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Konto-ID</th><th>Name</th><th>Gamertag</th><th>Erstellt</th><th></th></tr></thead>
          <tbody>${pending.map((k) => `<tr>
            <td>${k.konto_id}</td><td>${escapeHtml(k.vorname)} ${escapeHtml(k.nachname)}</td><td>${escapeHtml(k.gamertag)}</td>
            <td>${fmtDate(k.erstellt)}</td>
            <td><button class="btn small" data-approve="${k.id}">Freigeben</button> <button class="btn small secondary" data-reject="${k.id}">Ablehnen</button></td>
          </tr>`).join("")}</tbody>
        </table>
      </div>
    </div>` : ""}

    <div class="panel">
      <h2>Konten (${aktive.length})</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Konto-ID</th><th>Name</th><th>Gamertag</th><th>Punkte</th><th>Punkte buchen</th><th>Rang</th><th>Letzter Login</th><th>Status</th><th></th></tr></thead>
          <tbody>${aktive.map((k) => `<tr>
            <td>${k.konto_id}</td><td>${escapeHtml(k.vorname)} ${escapeHtml(k.nachname)}</td><td>${escapeHtml(k.gamertag)}</td>
            <td>${ic("coin", 14)} ${k.punkte || 0}</td>
            <td>
              <div class="admin-points-control">
                <input type="number" step="1" class="num-input" data-points-input="${k.id}" placeholder="±Punkte" />
                <button class="btn small secondary" data-points-add="${k.id}">Buchen</button>
              </div>
            </td>
            <td>${k.is_admin ? `<span class="rank-chip" style="border-color:var(--yellow);color:var(--yellow)">Admin</span>` : `
              <select class="select-dark select-inline" data-rangwahl="${k.id}">
                ${ranks.map((r) => `<option value="${r.id}" ${r.id === k.rank_id ? "selected" : ""}>${escapeHtml(r.name)}</option>`).join("")}
              </select>`}</td>
            <td>${k.letzter_login ? fmtDate(k.letzter_login) : "–"}</td>
            <td>${k.aktiv ? '<span class="online-dot on"></span>Aktiv' : '<span class="online-dot off"></span>Gesperrt'}</td>
            <td>${k.is_admin ? "" : `<button class="btn small secondary" data-toggle="${k.id}">${k.aktiv ? "Sperren" : "Freigeben"}</button>`}</td>
          </tr>`).join("")}</tbody>
        </table>
      </div>
    </div>

    <div class="panel">
      <h2>Ränge & Berechtigungen</h2>
      <div class="subtitle" style="margin-bottom:12px;">„Leibeigener" ist immer der niedrigste Rang (Standard für neue Konten) und lässt sich nicht löschen.</div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Rang</th><th>Stufe</th><th>Aufgaben zuweisen</th><th>Statistik/Log sehen</th><th>Kalender erstellen</th><th>Farbe</th><th></th></tr></thead>
          <tbody>${ranks.map((r) => `<tr data-rankrow="${r.id}">
            <td><span class="rank-chip" style="border-color:${r.farbe};color:${r.farbe}">${escapeHtml(r.name)}</span></td>
            <td>${(r.name === "Leibeigener" || r.name === "Sklave") ? "0" : `<input type="number" min="1" class="num-input" data-rf-level="${r.id}" value="${r.level}" />`}</td>
            <td><input type="checkbox" data-rf-assign="${r.id}" ${r.kann_aufgaben_zuweisen ? "checked" : ""} /></td>
            <td><input type="checkbox" data-rf-stats="${r.id}" ${r.kann_statistiken_sehen ? "checked" : ""} /></td>
            <td><input type="checkbox" data-rf-kalender="${r.id}" ${r.kann_kalender_erstellen ? "checked" : ""} /></td>
            <td><input type="color" data-rf-farbe="${r.id}" value="${r.farbe}" /></td>
            <td>${(r.name === "Leibeigener" || r.name === "Sklave") ? "" : `<button class="btn small secondary" data-rankdel="${r.id}">${ic("trash", 14)}</button>`}</td>
          </tr>`).join("")}</tbody>
        </table>
      </div>
      <form id="rankForm" class="task-form" style="margin-top:16px;">
        <input type="text" name="name" placeholder="Neuer Rang, z. B. Vorarbeiter" required />
        <input type="number" name="level" min="1" placeholder="Stufe" value="1" style="width:90px;" required />
        <label class="check-label"><input type="checkbox" name="kann_aufgaben_zuweisen" /> Zuweisen</label>
        <label class="check-label"><input type="checkbox" name="kann_statistiken_sehen" /> Statistik</label>
        <label class="check-label"><input type="checkbox" name="kann_kalender_erstellen" /> Kalender</label>
        <input type="color" name="farbe" value="#b9c4f2" />
        <button class="btn small" type="submit">Rang anlegen</button>
      </form>
    </div>
  `;

  document.querySelectorAll("[data-toggle]").forEach((b) => b.onclick = async () => {
    await api(`/admin/konten/${b.dataset.toggle}/toggle`, { method: "POST" });
    renderAdmin();
  });
  document.querySelectorAll("[data-points-add]").forEach((b) => b.onclick = async () => {
    const input = document.querySelector(`[data-points-input="${b.dataset.pointsAdd}"]`);
    const punkte = Number(input?.value || 0);
    if (!Number.isInteger(punkte) || punkte === 0) return alert("Bitte eine ganze Zahl ungleich 0 eingeben (negativ zum Abziehen).");
    try { await api(`/admin/konten/${b.dataset.pointsAdd}/punkte`, { method: "POST", body: JSON.stringify({ punkte }) }); renderAdmin(); }
    catch (e) { alert(e.message); }
  });

  document.querySelectorAll("[data-approve]").forEach((b) => b.onclick = async () => {
    try { await api(`/admin/konten/${b.dataset.approve}/approve`, { method: "POST" }); renderAdmin(); }
    catch (e) { alert(e.message); }
  });
  document.querySelectorAll("[data-reject]").forEach((b) => b.onclick = async () => {
    if (!confirm("Diese Registrierung wirklich ablehnen und löschen?")) return;
    try { await api(`/admin/konten/${b.dataset.reject}/reject`, { method: "POST" }); renderAdmin(); }
    catch (e) { alert(e.message); }
  });
  document.querySelectorAll("[data-rangwahl]").forEach((sel) => sel.onchange = async () => {
    try { await api(`/admin/konten/${sel.dataset.rangwahl}/rang`, { method: "POST", body: JSON.stringify({ rank_id: Number(sel.value) }) }); }
    catch (e) { alert(e.message); renderAdmin(); }
  });

  function collectRankPayload(id) {
    const row = document.querySelector(`[data-rankrow="${id}"]`);
    const levelEl = row.querySelector(`[data-rf-level="${id}"]`);
    return {
      level: levelEl ? Number(levelEl.value) : undefined,
      kann_aufgaben_zuweisen: row.querySelector(`[data-rf-assign="${id}"]`).checked,
      kann_statistiken_sehen: row.querySelector(`[data-rf-stats="${id}"]`).checked,
      kann_kalender_erstellen: row.querySelector(`[data-rf-kalender="${id}"]`).checked,
      farbe: row.querySelector(`[data-rf-farbe="${id}"]`).value,
    };
  }
  document.querySelectorAll("[data-rf-assign], [data-rf-stats], [data-rf-kalender], [data-rf-farbe], [data-rf-level]").forEach((el) => {
    el.onchange = async () => {
      const id = el.dataset.rfAssign || el.dataset.rfStats || el.dataset.rfKalender || el.dataset.rfFarbe || el.dataset.rfLevel;
      try { await api(`/ranks/${id}`, { method: "POST", body: JSON.stringify(collectRankPayload(id)) }); }
      catch (e) { alert(e.message); renderAdmin(); }
    };
  });
  document.querySelectorAll("[data-rankdel]").forEach((b) => b.onclick = async () => {
    if (!confirm("Diesen Rang wirklich löschen?")) return;
    try { await api(`/ranks/${b.dataset.rankdel}`, { method: "DELETE" }); renderAdmin(); }
    catch (e) { alert(e.message); }
  });
  document.getElementById("rankForm").onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      await api("/ranks", {
        method: "POST",
        body: JSON.stringify({
          name: f.get("name"),
          level: Number(f.get("level")),
          kann_aufgaben_zuweisen: f.get("kann_aufgaben_zuweisen") === "on",
          kann_statistiken_sehen: f.get("kann_statistiken_sehen") === "on",
          kann_kalender_erstellen: f.get("kann_kalender_erstellen") === "on",
          farbe: f.get("farbe"),
        }),
      });
      renderAdmin();
    } catch (err) { alert(err.message); }
  };
}


// =====================================================================
// 3D-MODELL & MATERIAL PRO EBENE
// =====================================================================

state.viewers = {};

function destroyViewers() {
  Object.values(state.viewers).forEach((v) => { try { v.destroy(); } catch { /* egal */ } });
  state.viewers = {};
}

function viewerButtonHtml(sid, name) {
  return `<button type="button" class="btn small secondary" data-act="view3d" data-id="${sid}" data-name="${escapeHtml(name)}">${ic("cube3d", 14)} 3D-Modell anzeigen</button>`;
}

async function apiBytes(path) {
  const headers = {};
  if (state.token) headers.authorization = "Bearer " + state.token;
  const res = await fetch(API + path, { headers });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || "Datei konnte nicht geladen werden.");
  }
  return new Uint8Array(await res.arrayBuffer());
}

async function toggle3dViewer(sid, name) {
  const box = document.querySelector(`[data-viewer-box="${sid}"]`);
  if (!box) return;
  if (state.viewers[sid]) {
    state.viewers[sid].destroy();
    delete state.viewers[sid];
    box.innerHTML = viewerButtonHtml(sid, name);
    return;
  }
  box.innerHTML = `<div class="schem-reading">${ic("timer", 16)} Erstelle 3D-Modell … (bei großen Bauten kann das einen Moment dauern)</div>`;
  await new Promise((r) => setTimeout(r, 40));
  try {
    const bytes = await apiBytes(`/tasks/schematics/${sid}/download`);
    const res = await window.SchematicReader.read(bytes, name, { voxels: true });
    const grid = res.grid;
    box.innerHTML = `
      <div class="viewer-wrap">
        <div class="viewer-head">
          <b>${ic("cube3d", 16)} 3D-Modell</b>
          <span class="dim viewer-info"></span>
          <span class="grow"></span>
          <button type="button" class="btn small ghost" data-v3d="reset">${ic("rotate", 14)} Ansicht</button>
          <button type="button" class="btn small ghost" data-act="view3d" data-id="${sid}" data-name="${escapeHtml(name)}">${ic("x", 14)} Schließen</button>
        </div>
        <div class="viewer-stage"></div>
        <div class="viewer-controls">
          <div class="seg">
            <button type="button" class="seg-btn active" data-v3d-mode="bis">Bis Ebene</button>
            <button type="button" class="seg-btn" data-v3d-mode="nur">Nur Ebene</button>
          </div>
          <button type="button" class="icon-btn tiny" data-v3d-step="-1" title="Ebene tiefer">${ic("chevron-down", 14)}</button>
          <input type="range" class="viewer-range" min="0" max="${grid.sy - 1}" value="0" />
          <button type="button" class="icon-btn tiny" data-v3d-step="1" title="Ebene höher">${ic("chevron-up", 14)}</button>
          <span class="viewer-layer-label"></span>
        </div>
        <div class="viewer-layer-table"></div>
        <div class="dim small-note">Ziehen = drehen · Mausrad oder zwei Finger = zoomen · Shift + Ziehen = verschieben. Die Farben sind Näherungswerte der Blöcke.</div>
      </div>`;
    const viewer = window.Viewer3D.create(box.querySelector(".viewer-stage"), grid);
    state.viewers[sid] = viewer;
    box.querySelector(".viewer-info").textContent = `${grid.sx} × ${grid.sy} × ${grid.sz} · ${fmtZahl(viewer.faces)} Flächen`;

    // Start bei der obersten Ebene, in der wirklich Blöcke liegen
    const proEbene = grid.sx * grid.sz;
    let topLayer = grid.sy - 1;
    while (topLayer > 0 && !grid.data.subarray(topLayer * proEbene, (topLayer + 1) * proEbene).some((v) => v)) topLayer--;
    let mode = "bis", layer = topLayer;
    const range = box.querySelector(".viewer-range");
    const update = () => {
      layer = Math.max(0, Math.min(grid.sy - 1, layer));
      range.value = layer;
      if (mode === "bis") viewer.setRange(0, layer, layer);
      else viewer.setRange(layer, layer, -1);
      box.querySelector(".viewer-layer-label").textContent = `Ebene ${layer + 1} / ${grid.sy}`;
      const rows = window.Viewer3D.layerCounts(grid, layer);
      const summe = rows.reduce((t, [, n]) => t + n, 0);
      box.querySelector(".viewer-layer-table").innerHTML = rows.length ? `
        <div class="layer-head">${ic("layers", 15)} Material in Ebene ${layer + 1}<span class="count">${fmtZahl(summe)} Blöcke · ${rows.length} Sorten</span></div>
        <div class="layer-grid">${rows.map(([id, n]) => {
          const c = window.Viewer3D.blockColor(id);
          return `<div class="layer-row"><i class="swatch" style="background:rgb(${c[0]},${c[1]},${c[2]})"></i><span class="layer-name">${escapeHtml(blockName(id))}</span><b>${fmtZahl(n)}</b><span class="dim">${fmtStacks(n)}</span></div>`;
        }).join("")}</div>` : `<div class="empty small">Diese Ebene ist leer.</div>`;
    };
    range.oninput = () => { layer = Number(range.value); update(); };
    box.querySelectorAll("[data-v3d-mode]").forEach((btn) => btn.onclick = () => {
      mode = btn.dataset.v3dMode;
      box.querySelectorAll("[data-v3d-mode]").forEach((x) => x.classList.toggle("active", x === btn));
      update();
    });
    box.querySelectorAll("[data-v3d-step]").forEach((btn) => btn.onclick = () => { layer += Number(btn.dataset.v3dStep); update(); });
    box.querySelector('[data-v3d="reset"]').onclick = () => viewer.resetView();
    update();
  } catch (err) {
    box.innerHTML = `<div class="error-msg">${escapeHtml(err.message)}</div>${viewerButtonHtml(sid, name)}`;
  }
}


// =====================================================================
// WOCHENÜBERBLICK & AKTIVITÄT
// =====================================================================

function mondayOf(datum) {
  const d = new Date(datum + "T00:00:00");
  return shiftDatum(datum, -((d.getDay() + 6) % 7));
}

const WOCHENTAGE = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

async function renderWoche() {
  $app.innerHTML = `<div class="empty">Lade Wochenüberblick …</div>`;
  if (!state.wocheStart) state.wocheStart = mondayOf(todayStrLocal());
  const start = state.wocheStart;
  const [{ tasks }, { eintraege }, w] = await Promise.all([api("/tasks"), api("/kalender"), api("/woche?start=" + start)]);
  const heute = todayStrLocal();
  const maxStd = Math.max(1, ...w.tage.map((t) => t.std_gesamt));
  const ohneTermin = tasks.filter((t) => t.status !== "ERLEDIGT" && !t.geplant_datum);
  const ende = shiftDatum(start, 6);

  const tageHtml = w.tage.map((tag, i) => {
    const items = [
      ...tasks.filter((t) => t.geplant_datum === tag.datum).map((t) => ({ zeit: t.geplant_zeit || "", titel: t.titel, cls: `art-${t.art} status-${t.status}`, ziel: "aufgaben", icon: ARTEN[t.art] ? ARTEN[t.art].icon : "shapes" })),
      ...eintraege.filter((e) => e.datum === tag.datum).map((e) => ({ zeit: e.zeit || "", titel: e.titel, cls: e.typ === "EVENT" ? "event" : "kalender", ziel: "kalender", icon: e.typ === "EVENT" ? "star" : "calendar" })),
    ].sort((a, b) => (a.zeit || "99").localeCompare(b.zeit || "99"));
    return `
      <div class="week-day ${tag.datum === heute ? "today" : ""}">
        <div class="week-day-head"><b>${WOCHENTAGE[i]}</b><span>${tag.datum.slice(8, 10)}.${tag.datum.slice(5, 7)}.</span></div>
        <div class="week-hours" title="Online-Zeit der Crew an diesem Tag">
          <div class="week-hours-bar"><i style="width:${Math.round((tag.std_gesamt / maxStd) * 100)}%"></i></div>
          <span>${fmtStd(tag.std_gesamt)} Std.</span>
        </div>
        <div class="week-items">
          ${items.length ? items.map((it) => `<button type="button" class="week-item ${it.cls}" data-wgoto="${it.ziel}">${ic(it.icon, 13)}<span class="wi-text">${it.zeit ? `<small>${it.zeit}</small>` : ""}${escapeHtml(it.titel)}</span></button>`).join("") : `<div class="week-empty">–</div>`}
        </div>
        <div class="week-foot">${tag.erledigt ? `<span>${ic("check-circle", 12)} ${tag.erledigt}</span>` : ""}${tag.infos ? `<span>${ic("message", 12)} ${tag.infos}</span>` : ""}${tag.schematics ? `<span>${ic("blueprint", 12)} ${tag.schematics}</span>` : ""}</div>
      </div>`;
  }).join("");

  const topMax = Math.max(0.01, ...w.top.map((t) => t.std));
  $app.innerHTML = `
    <div class="page-head"><div><h1>Wochenüberblick</h1>
      <div class="subtitle">Geplante Aufgaben (nach Art gefärbt), Kalender-Einträge und die Online-Zeit der Crew pro Tag.</div></div></div>

    <div class="zeitstrahl-nav" style="margin-bottom:16px;">
      <button type="button" class="btn small secondary" id="wkPrev">${ic("chevron-left", 14)} Vorige Woche</button>
      <div class="week-range">${fmtDatumKurz(start)} bis ${fmtDatumKurz(ende)}</div>
      <button type="button" class="btn small secondary" id="wkToday">Diese Woche</button>
      <button type="button" class="btn small secondary" id="wkNext">Nächste Woche ${ic("chevron-right", 14)}</button>
    </div>

    <div class="stat-row">
      <div class="stat">${ic("users", 20)}<div><div class="stat-num">${fmtStd(w.summe.std_gesamt)}</div><div class="stat-label">Crew-Stunden</div></div></div>
      <div class="stat">${ic("user", 20)}<div><div class="stat-num">${fmtStd(w.summe.std_ich)}</div><div class="stat-label">Deine Stunden</div></div></div>
      <div class="stat">${ic("check-circle", 20)}<div><div class="stat-num">${w.summe.erledigt}</div><div class="stat-label">Aufgaben erledigt</div></div></div>
      <div class="stat">${ic("blueprint", 20)}<div><div class="stat-num">${fmtZahl(w.summe.bloecke)}</div><div class="stat-label">Blöcke in neuen Schematics</div></div></div>
    </div>

    <div class="week-grid">${tageHtml}</div>

    <div class="grid grid-2" style="margin-top:18px;">
      <div class="panel">
        <h2>${ic("trophy", 19)} Fleißigste dieser Woche</h2>
        ${w.top.length ? w.top.map((t, i) => `<div class="top-row"><span class="rang-num">${i + 1}</span><span class="top-name">${escapeHtml(t.gamertag)}</span><div class="progress"><div class="progress-fill" style="width:${Math.round((t.std / topMax) * 100)}%"></div></div><b>${fmtStd(t.std)} Std.</b></div>`).join("") : `<div class="empty">Diese Woche noch keine Online-Zeit.</div>`}
      </div>
      <div class="panel">
        <h2>${ic("tasks", 19)} Ohne Termin <span class="count">${ohneTermin.length}</span></h2>
        ${ohneTermin.length ? `<div class="week-items">${ohneTermin.slice(0, 8).map((t) => `<button type="button" class="week-item art-${t.art} status-${t.status}" data-wgoto="aufgaben">${ic(ARTEN[t.art] ? ARTEN[t.art].icon : "shapes", 13)}<span class="wi-text">${escapeHtml(t.titel)}</span></button>`).join("")}</div>${ohneTermin.length > 8 ? `<div class="dim small-note">… und ${ohneTermin.length - 8} weitere</div>` : ""}` : `<div class="empty">Alle offenen Aufgaben haben einen Termin.</div>`}
      </div>
    </div>`;

  document.getElementById("wkPrev").onclick = () => { state.wocheStart = shiftDatum(start, -7); renderWoche(); };
  document.getElementById("wkNext").onclick = () => { state.wocheStart = shiftDatum(start, 7); renderWoche(); };
  document.getElementById("wkToday").onclick = () => { state.wocheStart = mondayOf(todayStrLocal()); renderWoche(); };
  $app.onclick = (e) => {
    const g = e.target.closest("[data-wgoto]");
    if (g) { state.view = g.dataset.wgoto; render(); }
  };
}

const AKT_TYPEN = {
  AUFGABE_NEU: { icon: "plus", text: "hat eine Aufgabe angelegt:", gruppe: "AUFGABEN" },
  AUFGABE_ERLEDIGT: { icon: "check-circle", text: "hat erledigt:", gruppe: "AUFGABEN" },
  INFO: { icon: "message", text: "hat eine Info hinzugefügt bei", gruppe: "INFOS" },
  SCHEMATIC: { icon: "blueprint", text: "hat ein Schematic hinzugefügt bei", gruppe: "SCHEMATICS" },
  ONLINE: { icon: "timer", text: "war online", gruppe: "ONLINE" },
};

async function renderAktivitaet() {
  $app.innerHTML = `<div class="empty">Lade Aktivität …</div>`;
  if (!state.aktFilter) state.aktFilter = "ALLE";
  if (!state.aktTage) state.aktTage = 14;
  const { eintraege } = await api("/aktivitaet?tage=" + state.aktTage);

  const filter = [["ALLE", "Alles", "layers"], ["AUFGABEN", "Aufgaben", "tasks"], ["INFOS", "Infos", "message"], ["SCHEMATICS", "Schematics", "blueprint"], ["ONLINE", "Online-Zeit", "timer"]];
  const sichtbar = eintraege.filter((e) => state.aktFilter === "ALLE" || (AKT_TYPEN[e.typ] || {}).gruppe === state.aktFilter);
  const proTag = new Map();
  sichtbar.forEach((e) => {
    const d = new Date(e.zeit);
    const key = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    if (!proTag.has(key)) proTag.set(key, []);
    proTag.get(key).push(e);
  });
  const heute = todayStrLocal(), gestern = shiftDatum(heute, -1);
  const zaehl = (g) => eintraege.filter((e) => (AKT_TYPEN[e.typ] || {}).gruppe === g).length;

  $app.innerHTML = `
    <div class="page-head"><div><h1>Aktivität</h1>
      <div class="subtitle">Was in den letzten Tagen passiert ist: neue und erledigte Aufgaben, Infos, Schematics und Online-Zeiten.</div></div></div>

    <div class="stat-row">
      <div class="stat">${ic("tasks", 20)}<div><div class="stat-num">${zaehl("AUFGABEN")}</div><div class="stat-label">Aufgaben-Ereignisse</div></div></div>
      <div class="stat">${ic("message", 20)}<div><div class="stat-num">${zaehl("INFOS")}</div><div class="stat-label">Neue Infos</div></div></div>
      <div class="stat">${ic("blueprint", 20)}<div><div class="stat-num">${zaehl("SCHEMATICS")}</div><div class="stat-label">Neue Schematics</div></div></div>
      <div class="stat">${ic("timer", 20)}<div><div class="stat-num">${zaehl("ONLINE")}</div><div class="stat-label">Online-Sitzungen</div></div></div>
    </div>

    <div class="filter-bar">
      <div class="seg">${filter.map(([k, l, i]) => `<button type="button" class="seg-btn ${state.aktFilter === k ? "active" : ""}" data-akt-filter="${k}">${ic(i, 15)}${l}</button>`).join("")}</div>
      <div class="seg">${[7, 14, 30].map((n) => `<button type="button" class="seg-btn ${state.aktTage === n ? "active" : ""}" data-akt-tage="${n}">${n} Tage</button>`).join("")}</div>
    </div>

    ${proTag.size ? [...proTag.entries()].map(([tag, liste]) => `
      <div class="act-day">
        <div class="act-day-head">${tag === heute ? "Heute" : tag === gestern ? "Gestern" : fmtDatumKurz(tag)}<span class="count">${liste.length}</span></div>
        <div class="act-list">
          ${liste.map((e) => {
            const t = AKT_TYPEN[e.typ] || { icon: "dot", text: "" };
            const art = e.art && ARTEN[e.art] ? e.art : "";
            const uhr = new Date(e.zeit).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
            return `<div class="act-item ${art ? "art-" + art : ""}">
              <span class="act-ic">${ic(t.icon, 16)}</span>
              <div class="act-body">
                <div><b>${escapeHtml(e.wer || "Jemand")}</b> ${t.text}${e.titel ? ` <button type="button" class="act-link" data-wgoto="aufgaben">${escapeHtml(e.titel)}</button>` : ""}${art ? ` ${artChipHtml(art)}` : ""}</div>
                ${e.detail ? `<div class="act-detail">${escapeHtml(e.detail)}</div>` : ""}
              </div>
              <span class="act-time">${uhr}</span>
            </div>`;
          }).join("")}
        </div>
      </div>`).join("") : `<div class="empty">Keine Aktivität in diesem Zeitraum.</div>`}
  `;

  $app.onclick = (e) => {
    const f = e.target.closest("[data-akt-filter]");
    const t = e.target.closest("[data-akt-tage]");
    const g = e.target.closest("[data-wgoto]");
    if (f) { state.aktFilter = f.dataset.aktFilter; renderAktivitaet(); }
    else if (t) { state.aktTage = Number(t.dataset.aktTage); renderAktivitaet(); }
    else if (g) { state.view = g.dataset.wgoto; render(); }
  };
}


boot();
