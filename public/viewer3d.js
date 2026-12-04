/* St. Cobble Dorfbau — 3D-Ansicht für Schematics (reines WebGL2, keine Bibliothek)
 *
 *   const v = Viewer3D.create(containerEl, grid);   // grid aus SchematicReader.read(..., { voxels: true })
 *   v.setRange(minEbene, maxEbene, hervorgehobeneEbene);
 *   v.resetView();  v.destroy();
 *
 *   Viewer3D.blockColor("minecraft:oak_planks")  -> [r, g, b]
 *   Viewer3D.layerCounts(grid, y)                -> [[blockId, anzahl], ...]  (Material einer Ebene)
 *
 * Blöcke werden mit 16×16-Pixel-Texturen gezeichnet, die beim Öffnen per Code erzeugt werden
 * (Holz, Stein, Ziegel, Kopfstein, Erze, Glas, Laub ...), dazu Ambient Occlusion in den Ecken.
 * Es werden nur sichtbare Außenflächen gezeichnet. Bedienung: Ziehen = drehen,
 * Mausrad oder zwei Finger = zoomen, Shift/rechte Maustaste = verschieben.
 */
(function (root) {
  "use strict";

  // ---------- Farben ----------

  const DYE = {
    white: [233, 236, 236], orange: [240, 118, 19], magenta: [189, 68, 179], light_blue: [58, 175, 217],
    yellow: [248, 197, 39], lime: [112, 185, 25], pink: [237, 141, 172], gray: [62, 68, 71],
    light_gray: [142, 142, 134], cyan: [21, 137, 145], purple: [121, 42, 172], blue: [53, 57, 157],
    brown: [114, 71, 40], green: [84, 109, 27], red: [160, 39, 34], black: [20, 21, 25],
  };
  const DYE_KEYS = Object.keys(DYE).sort((a, b) => b.length - a.length); // light_blue vor blue
  const WOOD = {
    oak: [184, 148, 95], spruce: [122, 90, 52], birch: [216, 203, 139], jungle: [160, 115, 80],
    acacia: [168, 90, 50], dark_oak: [66, 43, 20], mangrove: [117, 54, 48], cherry: [228, 180, 176],
    bamboo: [193, 173, 80], crimson: [101, 48, 70], warped: [43, 104, 99], pale_oak: [225, 215, 205],
  };
  const WOOD_KEYS = Object.keys(WOOD).sort((a, b) => b.length - a.length);
  const MAT = [
    [/grass_block|moss/, [94, 156, 72]],
    [/leaves|azalea|fern|vine|kelp|seagrass/, [58, 122, 46]],
    [/podzol|mycelium/, [110, 85, 60]],
    [/dirt|mud|rooted/, [134, 96, 67]],
    [/red_sand/, [190, 102, 33]],
    [/sandstone/, [216, 203, 155]],
    [/sand/, [219, 207, 155]],
    [/gravel/, [131, 127, 126]],
    [/deepslate/, [74, 74, 80]],
    [/blackstone|basalt/, [48, 42, 48]],
    [/obsidian/, [20, 18, 30]],
    [/andesite/, [136, 136, 136]],
    [/diorite/, [188, 188, 188]],
    [/granite/, [150, 103, 86]],
    [/tuff/, [108, 109, 102]],
    [/cobblestone/, [122, 122, 122]],
    [/stone|smooth_stone/, [128, 128, 128]],
    [/nether_brick/, [66, 28, 32]],
    [/brick/, [150, 87, 74]],
    [/netherrack/, [111, 54, 53]],
    [/quartz/, [235, 229, 222]],
    [/prismarine/, [99, 156, 151]],
    [/purpur|end_stone/, [220, 223, 158]],
    [/snow|powder_snow/, [248, 253, 253]],
    [/ice/, [145, 183, 253]],
    [/water/, [50, 90, 200]],
    [/lava|magma/, [220, 100, 20]],
    [/copper/, [192, 107, 79]],
    [/iron|anvil|chain|cauldron|hopper/, [190, 190, 190]],
    [/gold/, [246, 208, 61]],
    [/diamond/, [93, 219, 213]],
    [/emerald/, [42, 203, 87]],
    [/lapis/, [38, 67, 138]],
    [/redstone|repeater|comparator/, [170, 20, 10]],
    [/coal|charcoal/, [30, 30, 30]],
    [/glowstone|lantern|torch|shroomlight|sea_lantern|lamp/, [250, 215, 120]],
    [/glass|pane/, [190, 225, 235]],
    [/hay|wheat/, [190, 160, 20]],
    [/pumpkin/, [198, 118, 24]],
    [/melon/, [110, 150, 30]],
    [/bookshelf|barrel|chest|crafting|furnace|loom|lectern/, [150, 110, 65]],
    [/bone/, [225, 222, 200]],
    [/wool|carpet/, [233, 236, 236]],
    [/concrete|terracotta/, [150, 150, 150]],
  ];
  const cache = new Map();

  function hashColor(name) {
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    const hue = h % 360;
    // HSL (s=.35, l=.55) -> RGB
    const c = 0.65 * 0.7, x = c * (1 - Math.abs(((hue / 60) % 2) - 1)), m = 0.55 - c / 2;
    const [r, g, b] = hue < 60 ? [c, x, 0] : hue < 120 ? [x, c, 0] : hue < 180 ? [0, c, x] : hue < 240 ? [0, x, c] : hue < 300 ? [x, 0, c] : [c, 0, x];
    return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
  }

  function blockColor(id) {
    const name = String(id).replace(/^[a-z0-9_.-]+:/, "");
    if (cache.has(name)) return cache.get(name);
    let col = null;
    const dye = DYE_KEYS.find((k) => name.startsWith(k + "_") || name.includes("_" + k + "_") || name.endsWith("_" + k));
    if (dye && /wool|concrete|terracotta|glass|carpet|bed|banner|candle|shulker|powder/.test(name)) {
      col = DYE[dye].slice();
      if (/terracotta/.test(name)) col = col.map((v) => Math.round(v * 0.72));
      if (/glass/.test(name)) col = col.map((v) => Math.round(v * 0.55 + 100));
    }
    if (!col) {
      const wood = WOOD_KEYS.find((k) => name.startsWith(k + "_"));
      if (wood && /planks|slab|stairs|fence|door|button|plate|sign|trapdoor|log|wood|stem|hyphae/.test(name)) {
        col = WOOD[wood].slice();
        if (/log|wood|stem|hyphae/.test(name)) col = col.map((v) => Math.round(v * 0.72));
      }
    }
    if (!col) { const m = MAT.find(([rx]) => rx.test(name)); if (m) col = m[1].slice(); }
    if (!col) col = hashColor(name);
    cache.set(name, col);
    return col;
  }

  // ---------- Material pro Ebene ----------

  function layerCounts(grid, y) {
    const norm = root.SchematicReader && root.SchematicReader.itemName ? root.SchematicReader.itemName : (x) => x;
    const per = grid.sx * grid.sz, base = y * per, m = new Map();
    for (let i = 0; i < per; i++) {
      const g = grid.data[base + i];
      if (g) m.set(g, (m.get(g) || 0) + grid.weights[i]);
    }
    const out = new Map();
    for (const [g, n] of m) {
      const id = norm(grid.ids[g - 1]);
      out.set(id, (out.get(id) || 0) + n);
    }
    return [...out.entries()].sort((a, b) => b[1] - a[1]);
  }

  // ---------- Texturen ----------
  // Jeder Block bekommt eine 16×16-Textur (oben / Seite / unten), die beim Öffnen der
  // 3D-Ansicht per Code gezeichnet wird (kein Download, keine Minecraft-Dateien nötig).
  // Ein Tile ist ein Schlüssel wie "planks:184,148,95" -> Zeichenfunktion + Zahlen.

  const TS = 16;

  function hashStr(s) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
    return h;
  }
  function mkRng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const addC = (c, d) => [c[0] + d, c[1] + d, c[2] + d];
  const mulC = (c, f) => [c[0] * f, c[1] * f, c[2] * f];
  const mixC = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const col3 = (a, i) => [a[i || 0], a[(i || 0) + 1], a[(i || 0) + 2]];

  function put(px, x, y, c, a) {
    if (x < 0 || y < 0 || x >= TS || y >= TS) return;
    const o = (y * TS + x) * 4;
    px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; px[o + 3] = a === undefined ? 255 : a;
  }
  function get(px, x, y) { const o = (y * TS + x) * 4; return [px[o], px[o + 1], px[o + 2]]; }

  // Weiche Flecken (Raster aus cell×cell-Pixeln) + feines Rauschen.
  function blotch(px, c, amp, rnd, cell, fine) {
    const n = Math.ceil(TS / cell), g = [];
    for (let i = 0; i < n * n; i++) g.push(rnd());
    const f = fine === undefined ? amp * 0.35 : fine;
    for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
      const v = (g[((y / cell) | 0) * n + ((x / cell) | 0)] - 0.5) * 2 * amp + (rnd() - 0.5) * 2 * f;
      put(px, x, y, addC(c, v));
    }
  }
  function specks(px, rnd, n, f) {
    for (let i = 0; i < n; i++) {
      const x = (rnd() * TS) | 0, y = (rnd() * TS) | 0;
      put(px, x, y, mulC(get(px, x, y), f));
    }
  }
  function border(px, top, bottom) {
    for (let i = 0; i < TS; i++) {
      put(px, i, 0, mulC(get(px, i, 0), top)); put(px, 0, i, mulC(get(px, 0, i), top));
      put(px, i, TS - 1, mulC(get(px, i, TS - 1), bottom)); put(px, TS - 1, i, mulC(get(px, TS - 1, i), bottom));
    }
  }
  function mossify(px, rnd, n) {
    for (let i = 0; i < n; i++) {
      const x = (rnd() * TS) | 0, y = (rnd() * TS) | 0;
      put(px, x, y, mixC(get(px, x, y), [78, 120, 46], 0.7));
    }
  }

  // Zellmuster (Kopfstein, Kies, Prismarin): toroidal, damit die Kacheln nahtlos sind.
  function cells(px, c, rnd, n, brd, amp) {
    const pts = [];
    for (let i = 0; i < n; i++) pts.push([rnd() * TS, rnd() * TS, (rnd() - 0.5) * 2 * amp]);
    for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
      let d1 = 1e9, d2 = 1e9, k = 0;
      for (let i = 0; i < n; i++) {
        let dx = Math.abs(x + 0.5 - pts[i][0]), dy = Math.abs(y + 0.5 - pts[i][1]);
        dx = Math.min(dx, TS - dx); dy = Math.min(dy, TS - dy);
        const d = Math.hypot(dx, dy);
        if (d < d1) { d2 = d1; d1 = d; k = i; } else if (d < d2) d2 = d;
      }
      let v = addC(c, pts[k][2] + (rnd() - 0.5) * 8);
      if (d2 - d1 < 1.0) v = mulC(v, 1 - brd);
      else if (d2 - d1 < 1.7) v = mulC(v, 1 - brd * 0.35);
      put(px, x, y, v);
    }
  }

  function bricks(px, c, rnd, rowH, bw, mortar) {
    const nb = Math.ceil(TS / bw) * (TS / rowH), shift = [];
    for (let i = 0; i < nb + 8; i++) shift.push((rnd() - 0.5) * 22);
    for (let y = 0; y < TS; y++) {
      const r = (y / rowH) | 0, ly = y % rowH, off = (r % 2) * (bw / 2);
      for (let x = 0; x < TS; x++) {
        const xi = (x + off) % TS, bi = (xi / bw) | 0, lx = xi % bw;
        if (ly === rowH - 1 || lx === bw - 1) put(px, x, y, addC(mortar, (rnd() - 0.5) * 8));
        else put(px, x, y, addC(c, shift[r * 4 + bi] + (rnd() - 0.5) * 9));
      }
    }
  }

  const PAINT = {
    noise(px, a, r) { blotch(px, col3(a), a[3] || 12, r, 2); },
    flat(px, a, r) { const amp = a[3] === undefined ? 3 : a[3]; blotch(px, col3(a), amp, r, 4, amp * 0.5); },
    wool(px, a, r) {
      blotch(px, col3(a), 6, r, 1, 2);
      for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) if ((x + y) % 2 === 0) put(px, x, y, mulC(get(px, x, y), 0.96));
    },
    smooth(px, a, r) { blotch(px, col3(a), 3, r, 4, 2); border(px, 0.9, 0.9); },
    stone(px, a, r) { blotch(px, col3(a), a[3] || 9, r, 2, 5); specks(px, r, 10, 0.88); specks(px, r, 6, 1.1); },
    cells(px, a, r) { cells(px, col3(a), r, a[3], a[4], a[5]); if (a[6]) mossify(px, r, 26); },
    bricks(px, a, r) {
      const c = col3(a), mortar = a[6] ? [168, 160, 150] : mulC(c, 0.62);
      bricks(px, c, r, a[3], a[4], mortar);
      if (a[5]) mossify(px, r, 22);
    },
    planks(px, a, r) {
      const c = col3(a);
      for (let b = 0; b < 4; b++) {
        const d = (r() - 0.5) * 16, joint = (r() * TS) | 0;
        for (let ly = 0; ly < 4; ly++) for (let x = 0; x < TS; x++) {
          let v = addC(c, d + (r() - 0.5) * 7);
          if (ly === 3) v = mulC(v, 0.78);
          else if (x === joint) v = mulC(v, 0.82);
          put(px, x, b * 4 + ly, v);
        }
        for (let s = 0; s < 3; s++) {
          const sx = (r() * TS) | 0, len = 3 + ((r() * 6) | 0), sy = b * 4 + ((r() * 3) | 0);
          for (let i = 0; i < len; i++) put(px, (sx + i) % TS, sy, mulC(get(px, (sx + i) % TS, sy), 0.92));
        }
      }
    },
    logside(px, a, r) {
      const c = col3(a), colD = [];
      for (let x = 0; x < TS; x++) colD.push((r() - 0.5) * 22);
      for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) put(px, x, y, addC(c, colD[x] + (r() - 0.5) * 10));
      for (let i = 0; i < 10; i++) {
        const x = (r() * TS) | 0, y = (r() * TS) | 0, len = 2 + ((r() * 4) | 0);
        for (let k = 0; k < len; k++) put(px, x, (y + k) % TS, mulC(get(px, x, (y + k) % TS), 0.82));
      }
    },
    logtop(px, a, r) {
      const bark = col3(a), inner = col3(a, 3);
      for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
        const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
        let v;
        if (d >= 6) v = addC(bark, (r() - 0.5) * 14);
        else {
          v = addC(inner, (r() - 0.5) * 8);
          if ((d >= 2.5 && d < 3.5) || (d >= 4.5 && d < 5.5)) v = mulC(v, 0.86);
          else if (d < 1.5) v = mulC(v, 0.9);
        }
        put(px, x, y, v);
      }
    },
    grasstop(px, a, r) { blotch(px, [100, 160, 68], 13, r, 2, 6); specks(px, r, 14, 0.9); },
    grassside(px, a, r) {
      PAINT.dirt(px, [134, 96, 67], r);
      const g = col3(a);
      for (let x = 0; x < TS; x++) {
        const h = 3 + (r() < 0.5 ? 1 : 0) + (r() < 0.2 ? 1 : 0);
        for (let y = 0; y < h; y++) put(px, x, y, addC(g, (r() - 0.5) * 18));
      }
    },
    dirt(px, a, r) {
      blotch(px, col3(a), 9, r, 2, 5);
      specks(px, r, 10, 0.82); specks(px, r, 7, 1.15);
    },
    sand(px, a, r) { blotch(px, col3(a), 5, r, 1, 4); specks(px, r, 8, 0.93); },
    glass(px, a, r) {
      const c = col3(a), stain = a[3];
      for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
        const edge = x === 0 || y === 0 || x === TS - 1 || y === TS - 1;
        const shine = (x === 3 && y === 2) || (x === 2 && y === 3) || (x === 4 && y === 3) || (x === 3 && y === 4) || (x === 5 && y === 5);
        if (edge) put(px, x, y, mulC(c, stain ? 0.9 : 1.0), 255);
        else if (shine) put(px, x, y, mulC(c, 1.12), 255);
        else if (stain && (x + y) % 4 === 0) put(px, x, y, c, 255);
        else put(px, x, y, c, 0);
      }
    },
    leaves(px, a, r) {
      const c = col3(a);
      blotch(px, c, 20, r, 2, 12);
      for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
        if (r() < 0.14) put(px, x, y, mulC(c, 0.4), 0);
      }
    },
    ore(px, a, r) {
      PAINT.stone(px, col3(a), r);
      const spot = col3(a, 3);
      for (let i = 0; i < 6; i++) {
        const cx = 2 + ((r() * 11) | 0), cy = 2 + ((r() * 11) | 0);
        const pts = [[0, 0], [1, 0], [0, 1], r() < 0.5 ? [1, 1] : [-1, 0]];
        pts.forEach(([dx, dy]) => put(px, cx + dx, cy + dy, mulC(spot, 0.85 + r() * 0.3)));
      }
    },
    metal(px, a, r) {
      blotch(px, col3(a), 4, r, 4, 2);
      for (let i = 0; i < TS; i++) {
        put(px, i, 0, mulC(get(px, i, 0), 1.16)); put(px, 0, i, mulC(get(px, 0, i), 1.16));
        put(px, i, TS - 1, mulC(get(px, i, TS - 1), 0.82)); put(px, TS - 1, i, mulC(get(px, TS - 1, i), 0.82));
      }
    },
    netherrack(px, a, r) { blotch(px, col3(a), 13, r, 2, 7); specks(px, r, 16, 0.75); specks(px, r, 6, 1.2); },
    obsidian(px, a, r) {
      blotch(px, [22, 18, 32], 6, r, 2, 3);
      for (let i = 0; i < 14; i++) put(px, (r() * TS) | 0, (r() * TS) | 0, [56, 36, 88]);
    },
    sandside(px, a, r) {
      blotch(px, col3(a), 5, r, 2, 3);
      for (let x = 0; x < TS; x++) {
        put(px, x, 2, mulC(get(px, x, 2), 0.88)); put(px, x, 13, mulC(get(px, x, 13), 0.93));
      }
    },
    bookside(px, a, r) {
      PAINT.planks(px, [184, 148, 95], r);
      const pal = [[140, 40, 36], [48, 76, 138], [60, 110, 56], [196, 160, 50], [92, 60, 40], [150, 150, 150], [110, 50, 120]];
      [[3, 6], [9, 12]].forEach(([y0, y1]) => {
        let x = 0;
        while (x < TS) {
          const w = 1 + ((r() * 2) | 0), c = pal[(r() * pal.length) | 0], top = y0 + ((r() * 2) | 0);
          for (let k = 0; k < w && x + k < TS; k++) for (let y = top; y <= y1; y++) put(px, x + k, y, mulC(c, 0.85 + r() * 0.3));
          x += w;
        }
      });
    },
    craftside(px, a, r) {
      PAINT.planks(px, [150, 108, 62], r);
      [[2, 3, [130, 130, 135]], [6, 2, [170, 60, 50]], [10, 3, [60, 90, 160]], [13, 2, [200, 200, 200]]].forEach(([x, w, c]) => {
        for (let y = 3; y < 10; y++) for (let k = 0; k < w; k++) put(px, x + k, y, mulC(c, 0.9 + r() * 0.2));
      });
    },
    crafttop(px, a, r) {
      PAINT.planks(px, [184, 148, 95], r);
      for (let i = 2; i < 14; i++) {
        [5, 10].forEach((k) => { put(px, i, k, [70, 50, 30]); put(px, k, i, [70, 50, 30]); });
      }
      for (let i = 2; i < 14; i++) { put(px, i, 2, [70, 50, 30]); put(px, i, 13, [70, 50, 30]); put(px, 2, i, [70, 50, 30]); put(px, 13, i, [70, 50, 30]); }
    },
    furnacefront(px, a, r) {
      cells(px, [128, 128, 128], r, 9, 0.3, 14);
      for (let y = 4; y < 13; y++) for (let x = 3; x < 13; x++) {
        const edge = x === 3 || x === 12 || y === 4 || y === 12;
        put(px, x, y, edge ? [60, 60, 60] : [24, 22, 24]);
      }
      for (let x = 4; x < 12; x += 2) for (let y = 5; y < 9; y++) put(px, x, y, [52, 52, 54]);
      for (let x = 4; x < 12; x++) put(px, x, 11, [44, 40, 40]);
    },
    chest(px, a, r) {
      PAINT.planks(px, col3(a), r);
      for (let i = 0; i < TS; i++) {
        put(px, i, 0, mulC(get(px, i, 0), 0.55)); put(px, 0, i, mulC(get(px, 0, i), 0.55));
        put(px, i, TS - 1, mulC(get(px, i, TS - 1), 0.55)); put(px, TS - 1, i, mulC(get(px, TS - 1, i), 0.55));
        put(px, i, 6, mulC(get(px, i, 6), 0.6));
      }
      for (let y = 5; y < 9; y++) for (let x = 7; x < 9; x++) put(px, x, y, y === 8 ? [60, 60, 60] : [190, 190, 190]);
    },
    barrelside(px, a, r) {
      const c = col3(a);
      for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
        let v = addC(c, ((x / 4) | 0) % 2 ? 6 : -4 + (r() - 0.5) * 8);
        if (x % 4 === 3) v = mulC(v, 0.78);
        put(px, x, y, v);
      }
      [3, 12].forEach((by) => { for (let x = 0; x < TS; x++) { put(px, x, by, [70, 62, 56]); put(px, x, by + 1, [96, 88, 80]); } });
    },
    barreltop(px, a, r) {
      PAINT.planks(px, col3(a), r);
      for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
        const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
        if (d < 4) put(px, x, y, d < 3 ? [38, 28, 18] : [90, 66, 40]);
        else if (d >= 7) put(px, x, y, mulC(get(px, x, y), 0.7));
      }
    },
    hayside(px, a, r) {
      for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
        let v = addC([196, 164, 28], (x % 2 ? 8 : -8) + (r() - 0.5) * 16);
        if (y === 4 || y === 5 || y === 10 || y === 11) v = mixC(v, [140, 74, 30], 0.75);
        put(px, x, y, v);
      }
    },
    haytop(px, a, r) {
      blotch(px, [186, 156, 30], 14, r, 2, 6);
      for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
        const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
        if (d < 1.5 || (d >= 3.5 && d < 4.5)) put(px, x, y, mulC(get(px, x, y), 0.8));
      }
    },
    pumpkinside(px, a, r) {
      for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
        const ridge = [0, 3, 4, 7, 8, 11, 12, 15].includes(x) ? 0.88 : 1.0;
        put(px, x, y, mulC(addC([200, 118, 24], (r() - 0.5) * 14), ridge));
      }
    },
    pumpkintop(px, a, r) {
      PAINT.pumpkinside(px, a, r);
      for (let y = 6; y < 10; y++) for (let x = 6; x < 10; x++) put(px, x, y, y < 8 ? [96, 110, 40] : [120, 86, 40]);
    },
    melonside(px, a, r) {
      for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
        const band = ((x / 2) | 0) % 2;
        put(px, x, y, addC(band ? [124, 160, 36] : [86, 120, 28], (r() - 0.5) * 14));
      }
    },
    melontop(px, a, r) {
      blotch(px, [112, 146, 32], 10, r, 2, 5);
      for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
        const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
        if (d >= 6) put(px, x, y, [70, 100, 24]);
      }
    },
    tntside(px, a, r) {
      for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
        let v = addC([200, 50, 40], (r() - 0.5) * 10);
        if (y >= 5 && y <= 10) v = addC([226, 216, 200], (r() - 0.5) * 6);
        if (y >= 6 && y <= 9 && [3, 4, 5, 7, 8, 11, 12].includes(x) && y !== 8) v = [50, 40, 40];
        put(px, x, y, v);
      }
    },
    tnttop(px, a, r) {
      blotch(px, [168, 150, 120], 6, r, 2, 3);
      for (let y = 6; y < 10; y++) for (let x = 6; x < 10; x++) put(px, x, y, [60, 50, 44]);
    },
    glow(px, a, r) { cells(px, col3(a), r, a[3] || 10, a[4] || 0.25, a[5] || 18); },
    lava(px, a, r) { blotch(px, [226, 100, 20], 34, r, 3, 18); },
    ice(px, a, r) {
      blotch(px, col3(a), 6, r, 4, 3);
      for (let i = 0; i < 12; i++) put(px, i + 2, 13 - i, [226, 240, 255]);
    },
    bone(px, a, r) {
      for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) put(px, x, y, addC([226, 222, 200], (x % 4 < 2 ? 8 : -10) + (r() - 0.5) * 8));
    },
    sponge(px, a, r) {
      blotch(px, [200, 190, 70], 12, r, 2, 8);
      for (let i = 0; i < 12; i++) { const x = (r() * 14) | 0, y = (r() * 14) | 0; put(px, x, y, [120, 112, 40]); put(px, x + 1, y, [140, 130, 50]); }
    },
  };

  function paintTile(key) {
    const i = key.indexOf(":");
    const kind = i < 0 ? key : key.slice(0, i);
    const args = i < 0 ? [] : key.slice(i + 1).split(",").map(Number);
    const px = new Uint8ClampedArray(TS * TS * 4);
    (PAINT[kind] || PAINT.noise)(px, args, mkRng(hashStr(key)));
    return px;
  }

  // ---------- Block -> Tiles (oben, Seite, unten) ----------

  const K = (kind, c, ...rest) => kind + ":" + (c ? c.map(Math.round).join(",") : "") + (rest.length ? (c ? "," : "") + rest.join(",") : "");
  const ORE_SPOT = {
    coal: [28, 28, 30], iron: [216, 175, 147], copper: [208, 120, 70], gold: [252, 238, 75], redstone: [200, 24, 12],
    emerald: [23, 221, 98], lapis: [34, 70, 176], diamond: [93, 219, 213], quartz: [236, 230, 222],
  };
  const RAW_METAL = /^(iron|gold|diamond|emerald|lapis|redstone|coal|netherite|copper|raw_iron|raw_gold|raw_copper|amethyst)_block$|copper/;

  function woodKeyOf(name) {
    const n = name.replace(/^stripped_/, "");
    return WOOD_KEYS.find((k) => n.startsWith(k + "_"));
  }

  function tilesOf(name) {
    const col = blockColor(name);
    const one = (k) => [k, k, k];
    let m;

    // Glas
    if (/glass/.test(name)) {
      const stained = /stained/.test(name) ? 1 : 0;
      const c = /tinted/.test(name) ? [70, 60, 80] : col;
      return one(K("glass", c, stained));
    }
    // Wolle, Beton, Terrakotta & Co.
    if (/concrete_powder/.test(name)) return one(K("noise", col, 7));
    if (/concrete/.test(name)) return one(K("flat", col, 3));
    if (/glazed_terracotta/.test(name)) return one(K("smooth", col));
    if (/terracotta/.test(name)) return one(K("flat", col, 4));
    if (/(wool|carpet|bed|banner|candle)$/.test(name)) return one(K("wool", col));
    if (/shulker_box/.test(name)) return one(K("flat", col, 4));

    // Holz
    const wk = woodKeyOf(name);
    if (wk && /(log|wood|stem|hyphae)$/.test(name)) {
      const stripped = /^stripped_/.test(name);
      const inner = WOOD[wk], bark = stripped ? mulC(inner, 0.94) : col;
      const top = K("logtop", [...bark, ...inner]);
      return [top, K("logside", bark), top];
    }
    if (wk && /(planks|slab|stairs|fence|fence_gate|door|trapdoor|sign|button|pressure_plate)$/.test(name)) {
      return one(K("planks", WOOD[wk]));
    }
    if (/leaves$/.test(name) || /azalea$/.test(name)) return one(K("leaves", col));

    // Erde & Oberfläche
    if (name === "grass_block") return [K("grasstop"), K("grassside", [94, 156, 72]), K("dirt", [134, 96, 67])];
    if (name === "podzol") return [K("noise", [96, 66, 34], 14), K("grassside", [96, 66, 34]), K("dirt", [134, 96, 67])];
    if (name === "mycelium") return [K("noise", [112, 98, 114], 10), K("grassside", [112, 98, 114]), K("dirt", [134, 96, 67])];
    if (name === "moss_block") return one(K("noise", [86, 130, 48], 12));
    if (/^(dirt|coarse_dirt|rooted_dirt|dirt_path|farmland)$/.test(name)) return one(K("dirt", /farmland/.test(name) ? [110, 76, 46] : col));
    if (name === "mud") return one(K("flat", [62, 54, 58], 5));
    if (/^(red_)?sand$/.test(name)) return one(K("sand", col));
    if (name === "gravel") return one(K("cells", col, 26, 0.12, 14, 0));
    if (/^(snow|snow_block|powder_snow)$/.test(name)) return one(K("flat", [248, 253, 253], 3));
    if (/ice$/.test(name)) return one(K("ice", /blue/.test(name) ? [90, 140, 240] : /packed/.test(name) ? [130, 170, 240] : [145, 183, 253]));
    if (name === "clay") return one(K("flat", [160, 166, 180], 4));

    // Ziegel
    if (/brick/.test(name)) {
      const red = /^(brick|bricks|brick_[a-z]+)$/.test(name) || /^mud_brick/.test(name);
      const moss = /mossy/.test(name) ? 1 : 0;
      return one(K("bricks", col, red || /nether/.test(name) ? 4 : 8, 8, moss, red ? 1 : 0));
    }
    // Kopfstein
    if (/cobble|cobbled/.test(name)) return one(K("cells", col, 9, 0.38, 16, /mossy/.test(name) ? 1 : 0));
    // Sandstein
    if (/sandstone/.test(name)) {
      if (/^(smooth_|cut_|chiseled_)/.test(name)) return one(K("smooth", col));
      return [K("smooth", col), K("sandside", col), K("smooth", col)];
    }
    if (/prismarine/.test(name)) return one(K("cells", col, 8, 0.2, 12, 0));
    if (/quartz/.test(name) && !/_ore$/.test(name)) return one(K("smooth", col));

    // Erze
    if (/_ore$/.test(name)) {
      const kind = Object.keys(ORE_SPOT).find((k) => name.includes(k)) || "iron";
      const spot = /nether_gold/.test(name) ? ORE_SPOT.gold : ORE_SPOT[kind];
      const base = /^deepslate_/.test(name) ? [74, 74, 80] : /^nether_/.test(name) ? [111, 54, 53] : [128, 128, 128];
      return one(K("ore", [...base, ...spot]));
    }
    // Metall-/Mineralblöcke
    if (RAW_METAL.test(name) && !/_ore$/.test(name)) {
      let c = col;
      if (/oxidized/.test(name)) c = [82, 162, 132]; else if (/weathered/.test(name)) c = [108, 153, 110]; else if (/exposed/.test(name)) c = [161, 125, 103];
      return one(K("metal", c));
    }

    // Spezialblöcke
    if (name === "bookshelf") return [K("planks", WOOD.oak), K("bookside"), K("planks", WOOD.oak)];
    if (name === "crafting_table") return [K("crafttop"), K("craftside"), K("planks", WOOD.oak)];
    if (/^(furnace|blast_furnace|smoker)$/.test(name)) return [K("smooth", [128, 128, 128]), K("furnacefront"), K("smooth", [128, 128, 128])];
    if (/chest$/.test(name)) return one(K("chest", /ender/.test(name) ? [30, 60, 62] : [150, 110, 65]));
    if (name === "barrel") return [K("barreltop", [140, 104, 60]), K("barrelside", [140, 104, 60]), K("barreltop", [140, 104, 60])];
    if (name === "hay_block") return [K("haytop"), K("hayside"), K("haytop")];
    if (/pumpkin|jack_o_lantern/.test(name)) return [K("pumpkintop"), K("pumpkinside"), K("pumpkinside")];
    if (name === "melon") return [K("melontop"), K("melonside"), K("melontop")];
    if (name === "tnt") return [K("tnttop"), K("tntside"), K("tnttop")];
    if (/^(glowstone|shroomlight)$/.test(name)) return one(K("glow", col, 10, 0.25, 18));
    if (name === "sea_lantern") return one(K("glow", [200, 232, 226], 7, 0.3, 12));
    if (/^(lava|magma_block)$/.test(name)) return one(K("lava"));
    if (name === "bone_block") return one(K("bone"));
    if (name === "sponge" || name === "wet_sponge") return one(K("sponge"));
    if (name === "obsidian" || name === "crying_obsidian") return one(K("obsidian"));
    if (/netherrack|nether_wart_block|warped_wart_block/.test(name)) return one(K("netherrack", col));

    // Steinsorten
    if ((m = /^(polished_|smooth_|chiseled_)/.exec(name))) return one(K("smooth", col));
    if (/stone|andesite|diorite|granite|deepslate|tuff|calcite|basalt|dripstone/.test(name)) {
      return one(K("stone", col, /deepslate|blackstone|basalt/.test(name) ? 6 : /diorite|granite|andesite/.test(name) ? 13 : 9));
    }

    // Rest: Farbe mit leichtem Rauschen
    return one(K("noise", col, 12));
  }

  // ---------- Texturatlas (2D-Array-Textur: eine Ebene pro Tile) ----------

  function makeAtlas(grid, maxLayers) {
    const keys = [K("noise", [128, 128, 128], 16)], index = new Map([[keys[0], 0]]);
    const layer = (k) => {
      let i = index.get(k);
      if (i === undefined) {
        if (keys.length >= maxLayers) return 0;
        i = keys.length; keys.push(k); index.set(k, i);
      }
      return i;
    };
    const per = grid.ids.map((id) => tilesOf(String(id).replace(/^[a-z0-9_.-]+:/, "")).map(layer));
    const data = new Uint8Array(keys.length * TS * TS * 4);
    keys.forEach((k, i) => data.set(paintTile(k), i * TS * TS * 4));
    return { per, data, count: keys.length };
  }

  // ---------- Mesh ----------

  // v = Eckpunkte, s = Helligkeit der Seite, a = Achse der Normalen
  const FACES = [
    { n: [1, 0, 0], a: 0, v: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]], s: 0.8 },
    { n: [-1, 0, 0], a: 0, v: [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]], s: 0.68 },
    { n: [0, 1, 0], a: 1, v: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]], s: 1.0 },
    { n: [0, -1, 0], a: 1, v: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], s: 0.5 },
    { n: [0, 0, 1], a: 2, v: [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]], s: 0.9 },
    { n: [0, 0, -1], a: 2, v: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]], s: 0.6 },
  ];
  // Textur-Koordinaten (u, v) eines Eckpunkts, so dass Seitenflächen aufrecht stehen.
  function cornerUV(f, v) {
    switch (f) {
      case 0: return [1 - v[2], v[1]];
      case 1: return [v[2], v[1]];
      case 2: case 3: return [v[0], v[2]];
      case 4: return [v[0], v[1]];
      default: return [1 - v[0], v[1]];
    }
  }
  const AO = [1.0, 0.84, 0.69, 0.55];
  const TRANSPARENT = /glass|leaves|^ice$|iron_bars|scaffolding/;
  const MAX_FACES = 3000000;

  function buildMesh(grid, atlas) {
    const { sx, sy, sz, data } = grid;
    const trans = grid.ids.map((id) => TRANSPARENT.test(String(id).replace(/^[a-z0-9_.-]+:/, "")));
    function sichtbar(g, x, y, z) {
      if (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz) return true;
      const ng = data[(y * sz + z) * sx + x];
      if (!ng) return true;
      if (ng === g) return false;
      return trans[ng - 1];
    }
    function fest(x, y, z) {
      if (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz) return 0;
      const g = data[(y * sz + z) * sx + x];
      return g && !trans[g - 1] ? 1 : 0;
    }
    // Pass 1: Flächen zählen
    let faces = 0;
    for (let y = 0; y < sy; y++) for (let z = 0; z < sz; z++) {
      const row = (y * sz + z) * sx;
      for (let x = 0; x < sx; x++) {
        const g = data[row + x];
        if (!g) continue;
        for (let f = 0; f < 6; f++) { const n = FACES[f].n; if (sichtbar(g, x + n[0], y + n[1], z + n[2])) faces++; }
      }
    }
    if (faces > MAX_FACES) throw new Error("Das Modell ist für die 3D-Ansicht zu groß (" + faces.toLocaleString("de-DE") + " Flächen).");
    const pos = new Int16Array(faces * 16), tex = new Uint16Array(faces * 8), idx = new Uint32Array(faces * 6);
    const ao = [0, 0, 0, 0];
    let fi = 0;
    for (let y = 0; y < sy; y++) for (let z = 0; z < sz; z++) {
      const row = (y * sz + z) * sx;
      for (let x = 0; x < sx; x++) {
        const g = data[row + x];
        if (!g) continue;
        const layers = atlas.per[g - 1];
        // minimale Variation pro Block, damit Flächen nicht flach wirken
        const jit = 0.97 + (((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) & 7) / 120;
        const p = [x, y, z];
        for (let f = 0; f < 6; f++) {
          const F = FACES[f], n = F.n;
          if (!sichtbar(g, x + n[0], y + n[1], z + n[2])) continue;
          const layer = layers[f === 2 ? 0 : f === 3 ? 2 : 1];
          const t1 = (F.a + 1) % 3, t2 = (F.a + 2) % 3;
          const vb = fi * 16, tb = fi * 8, base = fi * 4;
          for (let k = 0; k < 4; k++) {
            const v = F.v[k];
            // Ambient Occlusion: Nachbarn vor dem Eckpunkt
            const d1 = v[t1] * 2 - 1, d2 = v[t2] * 2 - 1;
            const b = [p[0] + n[0], p[1] + n[1], p[2] + n[2]];
            const s1c = b.slice(), s2c = b.slice(), cc = b.slice();
            s1c[t1] += d1; s2c[t2] += d2; cc[t1] += d1; cc[t2] += d2;
            const s1 = fest(s1c[0], s1c[1], s1c[2]), s2 = fest(s2c[0], s2c[1], s2c[2]), c = fest(cc[0], cc[1], cc[2]);
            const occ = s1 && s2 ? 3 : s1 + s2 + c;
            ao[k] = AO[occ];
            const uv = cornerUV(f, v), o = vb + k * 4, to = tb + k * 2;
            pos[o] = x + v[0]; pos[o + 1] = y + v[1]; pos[o + 2] = z + v[2]; pos[o + 3] = y;
            tex[to] = layer | (uv[0] << 14) | ((1 - uv[1]) << 15);
            tex[to + 1] = Math.min(255, Math.round(F.s * jit * ao[k] * 255));
          }
          const io = fi * 6;
          if (ao[0] + ao[2] > ao[1] + ao[3]) {
            idx[io] = base + 1; idx[io + 1] = base + 2; idx[io + 2] = base + 3;
            idx[io + 3] = base + 1; idx[io + 4] = base + 3; idx[io + 5] = base;
          } else {
            idx[io] = base; idx[io + 1] = base + 1; idx[io + 2] = base + 2;
            idx[io + 3] = base; idx[io + 4] = base + 2; idx[io + 5] = base + 3;
          }
          fi++;
        }
      }
    }
    return { pos, tex, idx, faces };
  }

  // ---------- Matrizen (spaltenweise) ----------

  function mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  }
  function perspective(fovy, asp, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    return new Float32Array([f / asp, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
  }
  function lookAt(e, t) {
    let zx = e[0] - t[0], zy = e[1] - t[1], zz = e[2] - t[2];
    let l = Math.hypot(zx, zy, zz) || 1; zx /= l; zy /= l; zz /= l;
    let xx = zz, xy = 0, xz = -zx; // up = (0,1,0) x z
    l = Math.hypot(xx, xz) || 1; xx /= l; xz /= l;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return new Float32Array([
      xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
      -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1,
    ]);
  }

  // ---------- Viewer ----------

  const VS = `#version 300 es
in vec4 aPos; in uvec2 aTex;
uniform mat4 uMVP; uniform vec2 uRange; uniform float uHi;
out vec2 vUV; flat out float vLayer; out float vShade; out float vHi;
void main(){
  if (aPos.w < uRange.x || aPos.w > uRange.y) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vUV = vec2(0.0); vLayer = 0.0; vShade = 0.0; vHi = 0.0; return; }
  uint f = aTex.x;
  vUV = vec2(float((f >> 14u) & 1u), float((f >> 15u) & 1u));
  vLayer = float(f & 16383u);
  vShade = float(aTex.y) / 255.0;
  vHi = (uHi >= 0.0 && abs(aPos.w - uHi) < 0.5) ? 1.0 : 0.0;
  gl_Position = uMVP * vec4(aPos.xyz, 1.0);
}`;
  const FS = `#version 300 es
precision highp float;
precision mediump sampler2DArray;
uniform sampler2DArray uTex;
in vec2 vUV; flat in float vLayer; in float vShade; in float vHi; out vec4 o;
void main(){
  vec4 t = texture(uTex, vec3(vUV, vLayer));
  if (t.a < 0.4) discard;
  vec3 c = t.rgb * vShade;
  if (vHi > 0.5) c = min(c * 1.25 + 0.06, vec3(1.0));
  o = vec4(c, 1.0);
}`;

  function create(container, grid, opts) {
    opts = opts || {};
    const canvas = document.createElement("canvas");
    canvas.className = "viewer3d-canvas";
    canvas.style.cssText = "width:100%;height:100%;display:block;touch-action:none;cursor:grab;";
    container.appendChild(canvas);
    const gl = canvas.getContext("webgl2", { antialias: true });
    if (!gl) { canvas.remove(); throw new Error("Dein Browser unterstützt WebGL2 nicht (3D-Ansicht nicht möglich)."); }

    function shader(type, src) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    }
    const prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);

    // Texturen: ein Tile pro Ebene einer 2D-Array-Textur (Mipmaps ohne Nachbar-Bluten)
    const atlas = makeAtlas(grid, Math.min(16000, gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS) || 256));
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
    gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, TS, TS, atlas.count, 0, gl.RGBA, gl.UNSIGNED_BYTE, atlas.data);
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
    const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
    if (aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    gl.uniform1i(gl.getUniformLocation(prog, "uTex"), 0);

    const mesh = buildMesh(grid, atlas);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const bPos = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bPos); gl.bufferData(gl.ARRAY_BUFFER, mesh.pos, gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(prog, "aPos");
    gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 4, gl.SHORT, false, 0, 0);
    const bTex = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bTex); gl.bufferData(gl.ARRAY_BUFFER, mesh.tex, gl.STATIC_DRAW);
    const aTex = gl.getAttribLocation(prog, "aTex");
    gl.enableVertexAttribArray(aTex); gl.vertexAttribIPointer(aTex, 2, gl.UNSIGNED_SHORT, 0, 0);
    const bIdx = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bIdx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.idx, gl.STATIC_DRAW);
    const uMVP = gl.getUniformLocation(prog, "uMVP"), uRange = gl.getUniformLocation(prog, "uRange"), uHi = gl.getUniformLocation(prog, "uHi");
    const nIdx = mesh.idx.length;
    mesh.pos = mesh.tex = mesh.idx = null; // Speicher freigeben

    const size = Math.max(grid.sx, grid.sy, grid.sz);
    const cam = { yaw: 0.8, pitch: 0.55, dist: size * 1.6, tx: grid.sx / 2, ty: grid.sy / 2.4, tz: grid.sz / 2 };
    const range = { min: 0, max: grid.sy - 1, hi: -1 };
    let dirty = true, dead = false;

    function draw() {
      if (dead) return;
      requestAnimationFrame(draw);
      if (!dirty) return;
      dirty = false;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(10, Math.round(canvas.clientWidth * dpr)), h = Math.max(10, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h);
      gl.clearColor(0.04, 0.06, 0.12, 1);
      gl.enable(gl.DEPTH_TEST);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const cp = Math.cos(cam.pitch);
      const eye = [cam.tx + cam.dist * cp * Math.sin(cam.yaw), cam.ty + cam.dist * Math.sin(cam.pitch), cam.tz + cam.dist * cp * Math.cos(cam.yaw)];
      const mvp = mul(perspective(0.8, w / h, Math.max(0.3, size / 300), size * 12 + cam.dist), lookAt(eye, [cam.tx, cam.ty, cam.tz]));
      gl.uniformMatrix4fv(uMVP, false, mvp);
      gl.uniform2f(uRange, range.min, range.max);
      gl.uniform1f(uHi, range.hi);
      gl.bindVertexArray(vao);
      gl.drawElements(gl.TRIANGLES, nIdx, gl.UNSIGNED_INT, 0);
    }
    requestAnimationFrame(draw);

    // Bedienung
    const ptrs = new Map();
    let pinch = 0;
    canvas.addEventListener("pointerdown", (e) => { canvas.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, e); canvas.style.cursor = "grabbing"; });
    canvas.addEventListener("pointerup", (e) => { ptrs.delete(e.pointerId); pinch = 0; canvas.style.cursor = "grab"; });
    canvas.addEventListener("pointercancel", (e) => { ptrs.delete(e.pointerId); pinch = 0; });
    canvas.addEventListener("pointermove", (e) => {
      const prev = ptrs.get(e.pointerId);
      if (!prev) return;
      if (ptrs.size === 2) {
        ptrs.set(e.pointerId, e);
        const [a, b] = [...ptrs.values()];
        const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        if (pinch) cam.dist = Math.min(size * 6, Math.max(size * 0.15, cam.dist * (pinch / d)));
        pinch = d; dirty = true;
        return;
      }
      const dx = e.clientX - prev.clientX, dy = e.clientY - prev.clientY;
      ptrs.set(e.pointerId, e);
      if (e.shiftKey || e.buttons === 2) {
        const k = cam.dist * 0.0015;
        cam.tx -= (Math.cos(cam.yaw) * dx) * k; cam.tz += (Math.sin(cam.yaw) * dx) * k; cam.ty += dy * k;
      } else {
        cam.yaw -= dx * 0.008;
        cam.pitch = Math.max(-1.5, Math.min(1.5, cam.pitch + dy * 0.008));
      }
      dirty = true;
    });
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      cam.dist = Math.min(size * 6, Math.max(size * 0.15, cam.dist * (e.deltaY > 0 ? 1.1 : 0.9)));
      dirty = true;
    }, { passive: false });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => { dirty = true; }) : null;
    if (ro) ro.observe(canvas);

    return {
      faces: mesh.faces,
      setRange(min, max, hi) { range.min = min; range.max = max; range.hi = hi === undefined ? -1 : hi; dirty = true; },
      resetView() { Object.assign(cam, { yaw: 0.8, pitch: 0.55, dist: size * 1.6, tx: grid.sx / 2, ty: grid.sy / 2.4, tz: grid.sz / 2 }); dirty = true; },
      destroy() {
        dead = true;
        if (ro) ro.disconnect();
        const ext = gl.getExtension("WEBGL_lose_context");
        if (ext) ext.loseContext();
        canvas.remove();
      },
    };
  }

  root.Viewer3D = { create, blockColor, layerCounts, _test: { tilesOf, paintTile, makeAtlas, buildMesh, TS } };
})(typeof window !== "undefined" ? window : globalThis);
