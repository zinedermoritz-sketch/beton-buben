/* St. Cobble Dorfbau — 3D-Ansicht für Schematics (reines WebGL2, keine Bibliothek)
 *
 *   const v = Viewer3D.create(containerEl, grid);   // grid aus SchematicReader.read(..., { voxels: true })
 *   v.setRange(minEbene, maxEbene, hervorgehobeneEbene);
 *   v.resetView();  v.destroy();
 *
 *   Viewer3D.blockColor("minecraft:oak_planks")  -> [r, g, b]
 *   Viewer3D.layerCounts(grid, y)                -> [[blockId, anzahl], ...]  (Material einer Ebene)
 *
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

  // ---------- Mesh ----------

  const FACES = [
    { n: [1, 0, 0], v: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]], s: 0.8 },
    { n: [-1, 0, 0], v: [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]], s: 0.68 },
    { n: [0, 1, 0], v: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]], s: 1.0 },
    { n: [0, -1, 0], v: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], s: 0.5 },
    { n: [0, 0, 1], v: [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]], s: 0.9 },
    { n: [0, 0, -1], v: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]], s: 0.6 },
  ];
  const MAX_FACES = 3000000;

  function buildMesh(grid) {
    const { sx, sy, sz, data } = grid;
    const sxz = sx * sz;
    const offs = [1, -1, sxz * 0 + sx * sz, -sx * sz, sx, -sx]; // nur Platzhalter, unten explizit geprüft
    function leer(x, y, z) {
      if (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz) return true;
      return data[(y * sz + z) * sx + x] === 0;
    }
    // Pass 1: Flächen zählen
    let faces = 0;
    for (let y = 0; y < sy; y++) for (let z = 0; z < sz; z++) {
      const row = (y * sz + z) * sx;
      for (let x = 0; x < sx; x++) {
        if (!data[row + x]) continue;
        for (let f = 0; f < 6; f++) { const n = FACES[f].n; if (leer(x + n[0], y + n[1], z + n[2])) faces++; }
      }
    }
    if (faces > MAX_FACES) throw new Error("Das Modell ist für die 3D-Ansicht zu groß (" + faces.toLocaleString("de-DE") + " Flächen).");
    const pos = new Int16Array(faces * 16), col = new Uint8Array(faces * 16), idx = new Uint32Array(faces * 6);
    const cols = grid.ids.map(blockColor);
    let fi = 0;
    for (let y = 0; y < sy; y++) for (let z = 0; z < sz; z++) {
      const row = (y * sz + z) * sx;
      for (let x = 0; x < sx; x++) {
        const g = data[row + x];
        if (!g) continue;
        const c = cols[g - 1];
        // leichte Variation pro Block, damit Flächen nicht flach wirken
        const jit = 0.94 + (((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) & 7) / 60;
        for (let f = 0; f < 6; f++) {
          const F = FACES[f], n = F.n;
          if (!leer(x + n[0], y + n[1], z + n[2])) continue;
          const sh = F.s * jit;
          const r = Math.min(255, c[0] * sh), gg = Math.min(255, c[1] * sh), b = Math.min(255, c[2] * sh);
          const vb = fi * 16, base = fi * 4;
          for (let k = 0; k < 4; k++) {
            const v = F.v[k], o = vb + k * 4;
            pos[o] = x + v[0]; pos[o + 1] = y + v[1]; pos[o + 2] = z + v[2]; pos[o + 3] = y;
            col[o] = r; col[o + 1] = gg; col[o + 2] = b; col[o + 3] = 255;
          }
          const io = fi * 6;
          idx[io] = base; idx[io + 1] = base + 1; idx[io + 2] = base + 2;
          idx[io + 3] = base; idx[io + 4] = base + 2; idx[io + 5] = base + 3;
          fi++;
        }
      }
    }
    return { pos, col, idx, faces };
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
in vec4 aPos; in vec4 aCol;
uniform mat4 uMVP; uniform vec2 uRange; uniform float uHi;
out vec3 vCol;
void main(){
  if (aPos.w < uRange.x || aPos.w > uRange.y) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vCol = vec3(0.0); return; }
  vec3 c = aCol.rgb;
  if (uHi >= 0.0 && abs(aPos.w - uHi) < 0.5) c = min(c * 1.3 + 0.07, vec3(1.0));
  vCol = c;
  gl_Position = uMVP * vec4(aPos.xyz, 1.0);
}`;
  const FS = `#version 300 es
precision mediump float;
in vec3 vCol; out vec4 o;
void main(){ o = vec4(vCol, 1.0); }`;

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

    const mesh = buildMesh(grid);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const bPos = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bPos); gl.bufferData(gl.ARRAY_BUFFER, mesh.pos, gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(prog, "aPos");
    gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 4, gl.SHORT, false, 0, 0);
    const bCol = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bCol); gl.bufferData(gl.ARRAY_BUFFER, mesh.col, gl.STATIC_DRAW);
    const aCol = gl.getAttribLocation(prog, "aCol");
    gl.enableVertexAttribArray(aCol); gl.vertexAttribPointer(aCol, 4, gl.UNSIGNED_BYTE, true, 0, 0);
    const bIdx = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bIdx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.idx, gl.STATIC_DRAW);
    const uMVP = gl.getUniformLocation(prog, "uMVP"), uRange = gl.getUniformLocation(prog, "uRange"), uHi = gl.getUniformLocation(prog, "uHi");
    const nIdx = mesh.idx.length;
    mesh.pos = mesh.col = mesh.idx = null; // Speicher freigeben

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

  root.Viewer3D = { create, blockColor, layerCounts };
})(typeof window !== "undefined" ? window : globalThis);
