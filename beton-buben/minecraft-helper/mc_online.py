#!/usr/bin/env python3
"""St. Cobble Dorfbau - Minecraft-Helfer.
Erkennt einen laufenden Minecraft-Client und meldet dich auf der Webseite als ONLINE an
(beim Beenden von Minecraft automatisch wieder ab). Nur Python 3 noetig, keine Pakete.
Start:  python mc_online.py     (beim ersten Start werden URL/Gamertag/Passwort abgefragt)
"""
import json, os, platform, subprocess, sys, time, urllib.request, urllib.error
CFG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "config.json")
INTERVAL = 30
KEYS = ("minecraft", "lunarclient", "lunar client", "badlion", "prismlauncher", "tlauncher")

def minecraft_laeuft():
    try:
        if platform.system() == "Windows":
            ps = ("Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(javaw?|Minecraft.*)\\.exe$' } "
                  "| ForEach-Object { $_.Name + ' ' + $_.CommandLine }")
            out = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True, timeout=20).stdout
        else:
            out = subprocess.run(["ps", "-eo", "args"], capture_output=True, text=True, timeout=20).stdout
    except Exception:
        return None
    for line in out.lower().splitlines():
        if ("java" in line or "minecraft" in line) and any(k in line for k in KEYS) and "mc_online" not in line:
            return True
    return False

def call(cfg, path, data, token=None):
    req = urllib.request.Request(cfg["url"].rstrip("/") + "/api" + path, data=json.dumps(data).encode(),
                                 headers={"Content-Type": "application/json", **({"Authorization": "Bearer " + token} if token else {})})
    with urllib.request.urlopen(req, timeout=15) as r:
        return json.loads(r.read().decode())

def main():
    if not os.path.exists(CFG):
        cfg = {"url": input("Webseiten-URL (z.B. https://deine-seite.pages.dev): ").strip(),
               "gamertag": input("Gamertag: ").strip(), "passwort": input("Passwort: ").strip()}
        json.dump(cfg, open(CFG, "w"), indent=2)
    cfg = json.load(open(CFG))
    token, zuletzt = None, None
    print("St. Cobble Minecraft-Helfer laeuft. Beenden mit Strg+C.")
    try:
        while True:
            laeuft = minecraft_laeuft()
            if laeuft is not None and (laeuft or zuletzt):
                try:
                    if not token:
                        token = call(cfg, "/login", {"gamertag": cfg["gamertag"], "passwort": cfg["passwort"]})["token"]
                    call(cfg, "/mc/heartbeat", {"running": laeuft}, token)
                    if laeuft != zuletzt:
                        print(time.strftime("%H:%M:%S"), "Minecraft erkannt -> ONLINE" if laeuft else "Minecraft beendet -> OFFLINE")
                    zuletzt = laeuft
                except urllib.error.HTTPError as e:
                    token = None
                    print("Fehler:", e.code, e.read().decode()[:120])
                except Exception as e:
                    print("Fehler:", e)
            time.sleep(INTERVAL)
    except KeyboardInterrupt:
        if zuletzt and token:
            try: call(cfg, "/mc/heartbeat", {"running": False}, token)
            except Exception: pass

if __name__ == "__main__":
    main()
