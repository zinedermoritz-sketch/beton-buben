/* St. Cobble Dorfbau — Schematic-Auslese-Script
 *
 * Liest ein Schematic aus und zählt, wie viele Blöcke von welcher Sorte
 * benötigt werden. Läuft im Browser (window.SchematicReader) UND in Node.js
 * (siehe tools/schematic-bloecke.js), es sind keine Pakete nötig.
 *
 * Unterstützte Formate:
 *   .litematic  (Litematica)
 *   .schem      (Sponge Schematic v1/v2/v3 — WorldEdit, FAWE, Litematica-Export)
 *   .nbt        (Vanilla-Strukturblock)
 * Nicht unterstützt: das uralte .schematic (MCEdit, nummerische Block-IDs).
 *
 * Ergebnis von SchematicReader.read(bytes, dateiname):
 *   {
 *     format:  "litematic" | "schem" | "nbt",
 *     groesse: { x, y, z },          // Abmessungen
 *     gesamt:  12345,                // benötigte Blöcke insgesamt (ohne Luft)
 *     sorten:  17,                   // Anzahl verschiedener Blocksorten
 *     bloecke: [{ id, name, anzahl }, ...]   // absteigend nach Menge
 *   }
 */
(function (root) {
  "use strict";

  // ---------- Gzip ----------

  async function gunzip(bytes) {
    const istGzip = bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
    if (!istGzip) return bytes;
    if (typeof DecompressionStream !== "undefined") {
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }
    if (typeof require === "function") {
      const zlib = require("zlib");
      return new Uint8Array(zlib.gunzipSync(Buffer.from(bytes)));
    }
    throw new Error("Dieser Browser kann die Datei nicht entpacken (DecompressionStream fehlt).");
  }

  // ---------- NBT-Parser ----------
  // LongArrays werden als Uint32Array (lo, hi, lo, hi, ...) geliefert — das
  // ist deutlich schneller als BigInt und reicht fürs Bit-Auslesen völlig.

  function parseNbt(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const dec = new TextDecoder("utf-8");
    let p = 0;

    function str() {
      const len = dv.getUint16(p); p += 2;
      const s = dec.decode(bytes.subarray(p, p + len)); p += len;
      return s;
    }

    function payload(type) {
      switch (type) {
        case 1: { const v = dv.getInt8(p); p += 1; return v; }
        case 2: { const v = dv.getInt16(p); p += 2; return v; }
        case 3: { const v = dv.getInt32(p); p += 4; return v; }
        case 4: { const hi = dv.getInt32(p), lo = dv.getUint32(p + 4); p += 8; return hi * 4294967296 + lo; }
        case 5: { const v = dv.getFloat32(p); p += 4; return v; }
        case 6: { const v = dv.getFloat64(p); p += 8; return v; }
        case 7: { const n = dv.getInt32(p); p += 4; const a = bytes.subarray(p, p + n); p += n; return a; }
        case 8: return str();
        case 9: {
          const t = dv.getInt8(p); p += 1;
          const n = dv.getInt32(p); p += 4;
          const arr = new Array(n);
          for (let i = 0; i < n; i++) arr[i] = payload(t);
          return arr;
        }
        case 10: {
          const o = {};
          for (;;) {
            const t = dv.getInt8(p); p += 1;
            if (t === 0) break;
            const name = str();
            o[name] = payload(t);
          }
          return o;
        }
        case 11: {
          const n = dv.getInt32(p); p += 4;
          const a = new Int32Array(n);
          for (let i = 0; i < n; i++) { a[i] = dv.getInt32(p); p += 4; }
          return a;
        }
        case 12: {
          const n = dv.getInt32(p); p += 4;
          const w = new Uint32Array(n * 2);
          for (let i = 0; i < n; i++) {
            w[i * 2 + 1] = dv.getUint32(p);      // hi
            w[i * 2] = dv.getUint32(p + 4);      // lo
            p += 8;
          }
          return w;
        }
        default: throw new Error("Unbekannter NBT-Tag " + type);
      }
    }

    const rootType = dv.getInt8(p); p += 1;
    if (rootType !== 10) throw new Error("Keine gültige NBT-Datei.");
    str(); // Name des Root-Tags
    return payload(10);
  }

  // ---------- Block-Namen & Sonderregeln ----------

  const LUFT = new Set(["minecraft:air", "minecraft:cave_air", "minecraft:void_air", "minecraft:structure_void", "minecraft:light"]);
  // Technische Blöcke/Flüssigkeiten, die man nicht als Material braucht.
  const IGNORIEREN = new Set([
    "minecraft:water", "minecraft:lava", "minecraft:bubble_column", "minecraft:fire", "minecraft:soul_fire",
    "minecraft:piston_head", "minecraft:moving_piston", "minecraft:nether_portal", "minecraft:end_portal",
    "minecraft:end_gateway", "minecraft:jigsaw", "minecraft:structure_block",
  ]);

  // Blöcke, die im Item-Inventar anders heißen als im Weltzustand.
  function itemName(name) {
    if (name === "minecraft:wall_torch") return "minecraft:torch";
    if (name === "minecraft:soul_wall_torch") return "minecraft:soul_torch";
    if (name === "minecraft:redstone_wall_torch") return "minecraft:redstone_torch";
    if (name === "minecraft:redstone_wire") return "minecraft:redstone";
    if (name === "minecraft:tripwire") return "minecraft:string";
    if (name === "minecraft:kelp_plant") return "minecraft:kelp";
    if (name === "minecraft:tall_seagrass") return "minecraft:seagrass";
    if (/_wall_(sign|hanging_sign|banner|head|skull)$/.test(name)) return name.replace("_wall_", "_");
    if (/^minecraft:potted_/.test(name)) return "minecraft:flower_pot";
    if (/^minecraft:(water|lava|powder_snow)_cauldron$/.test(name)) return "minecraft:cauldron";
    return name;
  }

  function parseState(raw) {
    // "minecraft:oak_stairs[facing=north,half=bottom]" -> { name, props }
    const i = raw.indexOf("[");
    if (i === -1) return { name: raw, props: {} };
    const name = raw.slice(0, i);
    const props = {};
    raw.slice(i + 1, raw.lastIndexOf("]")).split(",").forEach((kv) => {
      const [k, v] = kv.split("=");
      if (k) props[k] = v;
    });
    return { name, props };
  }

  // Wie viele Items braucht ein Block-Zustand? 0 = zählt nicht.
  function gewicht(name, props) {
    if (LUFT.has(name) || IGNORIEREN.has(name)) return 0;
    if (props.half === "upper") return 0;                         // Türen, hohe Pflanzen: nur untere Hälfte
    if (props.part === "foot") return 0;                          // Betten: nur Kopfteil
    if (props.type === "double" && /_slab$/.test(name)) return 2; // Doppelstufe = 2 Stufen
    if (name === "minecraft:sea_pickle") return parseInt(props.pickles) || 1;
    if (name === "minecraft:snow") return parseInt(props.layers) || 1;
    if (/^minecraft:(candle|[a-z_]+_candle)$/.test(name)) return parseInt(props.candles) || 1;
    return 1;
  }

  function schoenerName(id) {
    return id.replace(/^minecraft:/, "").replace(/^[a-z0-9_.-]+:/, "").split("_")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  }

  // Sammelt Zähler pro Item-Name.
  function Zaehler() {
    const map = new Map();
    return {
      add(rawState, anzahl) {
        if (!anzahl) return;
        const { name, props } = parseState(rawState);
        const w = gewicht(name, props);
        if (!w) return;
        const id = itemName(name);
        map.set(id, (map.get(id) || 0) + anzahl * w);
      },
      ergebnis() {
        const bloecke = [...map.entries()]
          .map(([id, anzahl]) => ({ id, name: schoenerName(id), anzahl }))
          .sort((a, b) => b.anzahl - a.anzahl || a.id.localeCompare(b.id));
        return { bloecke, gesamt: bloecke.reduce((s, b) => s + b.anzahl, 0), sorten: bloecke.length };
      },
    };
  }

  function zustandText(entry) {
    // {Name, Properties:{k:v}} -> "name[k=v,...]"
    const props = entry.Properties || {};
    const keys = Object.keys(props);
    return entry.Name + (keys.length ? "[" + keys.map((k) => k + "=" + props[k]).join(",") + "]" : "");
  }

  // ---------- Litematica ----------

  function readLitematic(nbt) {
    const regions = nbt.Regions;
    if (!regions) throw new Error("Keine gültige .litematic-Datei (Regions fehlen).");
    const z = Zaehler();
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

    for (const name of Object.keys(regions)) {
      const r = regions[name];
      const sx = r.Size.x, sy = r.Size.y, sz = r.Size.z;
      const pos = r.Position || { x: 0, y: 0, z: 0 };
      const ex = pos.x + (sx < 0 ? sx + 1 : sx - 1), ey = pos.y + (sy < 0 ? sy + 1 : sy - 1), ez = pos.z + (sz < 0 ? sz + 1 : sz - 1);
      minX = Math.min(minX, pos.x, ex); maxX = Math.max(maxX, pos.x, ex);
      minY = Math.min(minY, pos.y, ey); maxY = Math.max(maxY, pos.y, ey);
      minZ = Math.min(minZ, pos.z, ez); maxZ = Math.max(maxZ, pos.z, ez);

      const palette = r.BlockStatePalette || [];
      const volumen = Math.abs(sx) * Math.abs(sy) * Math.abs(sz);
      const bits = Math.max(2, Math.ceil(Math.log2(palette.length || 1)));
      const maske = (2 ** bits) - 1;
      const woerter = r.BlockStates; // Uint32Array (lo, hi, ...)
      const zaehl = new Float64Array(palette.length);

      for (let i = 0; i < volumen; i++) {
        const bit = i * bits;
        const w = Math.floor(bit / 32), o = bit % 32;
        let v = woerter[w] >>> o;
        if (o + bits > 32) v |= woerter[w + 1] << (32 - o);
        v &= maske;
        if (v < zaehl.length) zaehl[v]++;
      }
      palette.forEach((entry, idx) => z.add(zustandText(entry), zaehl[idx]));
    }
    const groesse = nbt.Metadata && nbt.Metadata.EnclosingSize
      ? { x: nbt.Metadata.EnclosingSize.x, y: nbt.Metadata.EnclosingSize.y, z: nbt.Metadata.EnclosingSize.z }
      : { x: maxX - minX + 1, y: maxY - minY + 1, z: maxZ - minZ + 1 };
    return { format: "litematic", groesse, ...z.ergebnis() };
  }

  // ---------- Sponge .schem ----------

  function readSchem(nbt) {
    const s = nbt.Schematic || nbt;
    const bl = s.Blocks && s.Blocks.Palette ? s.Blocks : s;       // v3 verschachtelt, v1/v2 flach
    const palette = bl.Palette;
    const daten = bl.Data || bl.BlockData;
    if (!palette || !daten) throw new Error("Keine gültige .schem-Datei (Palette/Blockdaten fehlen).");
    const nachId = [];
    for (const key of Object.keys(palette)) nachId[palette[key]] = key;
    const zaehl = new Float64Array(nachId.length);
    // VarInt-Folge
    let i = 0;
    while (i < daten.length) {
      let wert = 0, shift = 0, b;
      do {
        b = daten[i++];
        wert |= (b & 0x7f) << shift;
        shift += 7;
      } while ((b & 0x80) && i < daten.length);
      if (wert < zaehl.length) zaehl[wert]++;
    }
    const z = Zaehler();
    nachId.forEach((key, idx) => { if (key) z.add(key, zaehl[idx]); });
    return { format: "schem", groesse: { x: s.Width, y: s.Height, z: s.Length }, ...z.ergebnis() };
  }

  // ---------- Vanilla-Struktur (.nbt) ----------

  function readStruktur(nbt) {
    const palette = nbt.palette || (nbt.palettes && nbt.palettes[0]);
    if (!palette || !nbt.blocks) throw new Error("Keine gültige Struktur-Datei.");
    const zaehl = new Float64Array(palette.length);
    for (const b of nbt.blocks) if (b.state < zaehl.length) zaehl[b.state]++;
    const z = Zaehler();
    palette.forEach((entry, idx) => z.add(zustandText(entry), zaehl[idx]));
    const size = nbt.size || [0, 0, 0];
    return { format: "nbt", groesse: { x: size[0], y: size[1], z: size[2] }, ...z.ergebnis() };
  }

  // ---------- Einstieg ----------

  async function read(bytes, dateiname) {
    if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
    const name = String(dateiname || "").toLowerCase();
    if (name.endsWith(".schematic")) {
      throw new Error("Das alte .schematic-Format wird nicht unterstützt. Bitte als .litematic oder .schem speichern.");
    }
    const nbt = parseNbt(await gunzip(bytes));
    if (nbt.Regions) return readLitematic(nbt);
    if ((nbt.Schematic || nbt).Palette || (nbt.Schematic && nbt.Schematic.Blocks)) return readSchem(nbt);
    if (nbt.blocks && (nbt.palette || nbt.palettes)) return readStruktur(nbt);
    throw new Error("Unbekanntes Schematic-Format. Erlaubt: .litematic, .schem, .nbt");
  }

  const api = { read, parseNbt };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SchematicReader = api;
})(typeof window !== "undefined" ? window : globalThis);
