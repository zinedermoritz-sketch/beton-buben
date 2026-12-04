#!/usr/bin/env node
// St. Cobble Dorfbau — Blockliste aus einem Schematic auslesen (Kommandozeile)
//   node tools/schematic-bloecke.js bauplan.litematic
//   node tools/schematic-bloecke.js bauplan.schem --json
// Nutzt dasselbe Script wie die Webseite (public/schematic-reader.js).
const fs = require("fs");
const path = require("path");
const SchematicReader = require("../public/schematic-reader.js");

const datei = process.argv[2];
const alsJson = process.argv.includes("--json");
if (!datei) {
  console.error("Aufruf: node tools/schematic-bloecke.js <datei.litematic|.schem|.nbt> [--json]");
  process.exit(1);
}

SchematicReader.read(fs.readFileSync(datei), path.basename(datei)).then((r) => {
  if (alsJson) return console.log(JSON.stringify(r, null, 2));
  console.log(`${path.basename(datei)}  (${r.format}, ${r.groesse.x} x ${r.groesse.y} x ${r.groesse.z})`);
  console.log(`Benötigt: ${r.gesamt.toLocaleString("de-DE")} Blöcke, ${r.sorten} Sorten\n`);
  for (const b of r.bloecke) {
    const stacks = Math.floor(b.anzahl / 64), rest = b.anzahl % 64;
    console.log(`${String(b.anzahl).padStart(9)}  ${b.name.padEnd(34)} ${stacks} Stacks + ${rest}`);
  }
}).catch((e) => { console.error("Fehler:", e.message); process.exit(1); });
