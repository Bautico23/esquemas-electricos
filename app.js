'use strict';
/* Editor de esquemas eléctricos: todo corre en el navegador, sin servidor. */

const G = 20;                      // paso de la cuadrícula
const $ = s => document.querySelector(s);
const svg = $('#cv'), world = $('#world');
const LS_DOC = 'esquemas.doc', LS_THEME = 'esquemas.tema', LS_GRID = 'esquemas.grilla', LS_LANG = 'esquemas.idioma';
// localStorage puede faltar (modo privado, archivos locales en algunos navegadores).
const store = {
  get(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* sin lugar o sin permiso */ } },
};

let doc;                           // { title, style, comps:[], wires:[] }
let sel = new Set();               // ids seleccionados
let tool = 'select';               // select | wire | text
let view = { x: 0, y: 0, z: 1 };
let undoStack = [], redoStack = [], lastSnap = '';
let draw = null;                   // cable que se está dibujando
let placing = null;                // componente que se está por colocar
let act = null;                    // acción del puntero en curso
let pinch = null, hover = null, clip = null;
let sim = null;                    // estado de la simulación (sim.js)
let labelBoxes = [];
let idn = 1;
let showGrid = store.get(LS_GRID) !== '0';
let lastTouch = matchMedia('(pointer: coarse)').matches;
const ptrs = new Map();

const snap = v => Math.round(v / G) * G;
const snapP = p => [snap(p[0]), snap(p[1])];
const eq = (a, b) => Math.abs(a[0] - b[0]) < 0.5 && Math.abs(a[1] - b[1]) < 0.5;
const key = p => Math.round(p[0]) + ',' + Math.round(p[1]);
const clone = o => JSON.parse(JSON.stringify(o));
const r1 = n => Math.round(n * 10) / 10;
const clampN = (v, a, b) => Math.max(a, Math.min(b, v));
const nid = p => p + (idn++);
const isMobile = () => matchMedia('(max-width: 760px)').matches;

/* ---------- Documento ---------- */

function newDoc() { return { app: 'esquemas-electricos', version: 1, title: t('untitled'), style: 'iec', comps: [], wires: [] }; }

function makeComp(ty, x, y, extra = {}) {
  if (ty === 'text') return { id: nid('c'), t: ty, x, y, text: t('text'), size: 16, ...extra };
  const d = DEF[ty];
  return {
    id: nid('c'), t: ty, x, y, r: 0, f: false,
    ref: d.ref || nextRef(d.pre), val: defaultVal(ty) || '',
    sr: d.sr !== false, sv: d.sv !== false, lo: { x: 0, y: 0 }, ...extra,
  };
}

function normalize(o) {
  const d = newDoc();
  if (o && typeof o === 'object') {
    if (typeof o.title === 'string') d.title = o.title.slice(0, 120);
    if (o.style === 'ansi') d.style = 'ansi';
    if (Array.isArray(o.comps)) for (const c of o.comps) {
      if (!c || (c.t !== 'text' && !DEF[c.t])) continue;
      const n = { id: String(c.id || ''), t: c.t, x: snap(+c.x || 0), y: snap(+c.y || 0) };
      if (c.t === 'text') {
        n.text = String(c.text ?? t('text')).slice(0, 500);
        n.size = clampN(+c.size || 16, 8, 72);
      } else {
        n.r = (((+c.r || 0) % 4) + 4) % 4; n.f = !!c.f;
        n.ref = String(c.ref ?? '').slice(0, 40); n.val = String(c.val ?? '').slice(0, 60);
        n.sr = c.sr !== false; n.sv = c.sv !== false;
        n.lo = { x: +(c.lo && c.lo.x) || 0, y: +(c.lo && c.lo.y) || 0 };
      }
      d.comps.push(n);
    }
    if (Array.isArray(o.wires)) for (const w of o.wires) {
      if (!w || !Array.isArray(w.pts)) continue;
      const pts = w.pts.filter(p => Array.isArray(p) && p.length >= 2).map(p => [snap(+p[0] || 0), snap(+p[1] || 0)]);
      if (pts.length < 2) continue;
      const n = { id: String(w.id || ''), pts: simplify(pts) };
      if (typeof w.col === 'string' && /^#[0-9a-f]{6}$/i.test(w.col)) n.col = w.col;
      if (n.pts.length >= 2) d.wires.push(n);
    }
  }
  idn = 1;
  const all = [...d.comps, ...d.wires], used = new Set();
  for (const it of all) { const m = /^[cw](\d+)$/.exec(it.id); if (m) idn = Math.max(idn, +m[1] + 1); }
  for (const it of all) { if (!it.id || used.has(it.id)) it.id = (it.pts ? 'w' : 'c') + (idn++); used.add(it.id); }
  return d;
}

function exampleDoc() {
  return normalize({
    title: t('exampleTitle'), style: 'iec',
    comps: [
      { t: 'text', x: 0, y: -160, text: t('exampleTitle'), size: 20 },
      { t: 'bat', x: -160, y: 0, r: 1, ref: 'B1', val: '9 V' },
      { t: 'sw', x: -60, y: -80, ref: 'S1', val: '' },
      { t: 'res', x: 60, y: -80, ref: 'R1', val: '470 Ω' },
      { t: 'led', x: 160, y: 0, r: 1, ref: 'LED1', val: defaultVal('led') },
    ],
    wires: [
      { pts: [[-160, -40], [-160, -80], [-100, -80]] },
      { pts: [[-20, -80], [20, -80]] },
      { pts: [[100, -80], [160, -80], [160, -40]] },
      { pts: [[160, 40], [160, 80], [-160, 80], [-160, 40]] },
    ],
  });
}

function nextRef(pre) {
  if (!pre) return '';
  let max = 0;
  const re = new RegExp('^' + pre + '(\\d+)$');
  for (const c of doc.comps) { const m = re.exec(c.ref || ''); if (m) max = Math.max(max, +m[1]); }
  return pre + (max + 1);
}

function findItem(id) { return doc.comps.find(c => c.id === id) || doc.wires.find(w => w.id === id); }

/* ---------- Deshacer y guardado automático ---------- */

function commit() {
  cleanupWires();
  const s = JSON.stringify(doc);
  if (s === lastSnap) return;
  undoStack.push(lastSnap);
  if (undoStack.length > 200) undoStack.shift();
  redoStack = [];
  lastSnap = s;
  persist();
  updUndo();
}
function resetHistory() { undoStack = []; redoStack = []; lastSnap = JSON.stringify(doc); persist(); updUndo(); }
function persist() { store.set(LS_DOC, lastSnap); }
function restore(s) {
  doc = normalize(JSON.parse(s)); lastSnap = s;
  sel = new Set([...sel].filter(id => findItem(id)));
  draw = null; persist(); updUndo(); updProps(); syncTitle(); req();
}
function undo() { if (draw) { draw = null; req(); return; } if (!undoStack.length) return; redoStack.push(lastSnap); restore(undoStack.pop()); }
function redo() { if (!redoStack.length) return; undoStack.push(lastSnap); restore(redoStack.pop()); }
function updUndo() { $('#btnUndo').disabled = !undoStack.length && !draw; $('#btnRedo').disabled = !redoStack.length; }

/* ---------- Geometría ---------- */

function tf(c, p) {
  let x = c.f ? -p[0] : p[0], y = p[1];
  for (let i = 0; i < (c.r || 0); i++) { const t = x; x = -y; y = t; }
  return [c.x + x, c.y + y];
}
function pinsOf(c) { return c.t === 'text' ? [] : DEF[c.t].pins.map(p => tf(c, p)); }
function textLines(c) { return String(c.text || '').split('\n'); }
function bboxOf(c) {
  if (c.t === 'text') {
    const ls = textLines(c), s = c.size || 16;
    const w = Math.max(1, ...ls.map(l => l.length)) * s * 0.58, h = ls.length * s * 1.25;
    return [c.x - w / 2, c.y - h / 2, c.x + w / 2, c.y + h / 2];
  }
  const b = DEF[c.t].bb;
  const ps = [tf(c, [b[0], b[1]]), tf(c, [b[2], b[1]]), tf(c, [b[0], b[3]]), tf(c, [b[2], b[3]])];
  return [Math.min(...ps.map(p => p[0])), Math.min(...ps.map(p => p[1])), Math.max(...ps.map(p => p[0])), Math.max(...ps.map(p => p[1]))];
}
function distSeg(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  let t = l ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l : 0;
  t = clampN(t, 0, 1);
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
const onSeg = (p, a, b) => distSeg(p, a, b) < 0.5;

// Quita puntos repetidos y esquinas que no doblan.
function simplify(pts) {
  let a = pts.map(p => [p[0], p[1]]);
  for (let changed = true; changed;) {
    changed = false;
    const b = [];
    for (const p of a) if (!b.length || !eq(b[b.length - 1], p)) b.push(p);
    if (b.length !== a.length) changed = true;
    a = b;
    for (let i = 1; i < a.length - 1; i++) {
      const p = a[i - 1], q = a[i], r = a[i + 1];
      if ((p[0] === q[0] && q[0] === r[0]) || (p[1] === q[1] && q[1] === r[1])) { a.splice(i, 1); changed = true; break; }
    }
  }
  return a;
}
function cleanupWires() {
  for (const w of doc.wires) w.pts = simplify(w.pts);
  doc.wires = doc.wires.filter(w => w.pts.length >= 2);
}

// Mueve un extremo de un cable manteniendo los tramos rectos.
function attachEnd(O, e, np) {
  const pts = O.map(p => [p[0], p[1]]), n = pts.length;
  const nb = e === 0 ? 1 : n - 2, oth = e === 0 ? n - 1 : 0;
  if (n >= 3) {
    if (O[e][1] === O[nb][1]) pts[nb][1] = np[1];
    else if (O[e][0] === O[nb][0]) pts[nb][0] = np[0];
    pts[e] = [np[0], np[1]];
    return pts;
  }
  const o = pts[oth];
  if (np[0] === o[0] || np[1] === o[1]) { pts[e] = [np[0], np[1]]; return pts; }
  let mid;
  if (O[0][1] === O[1][1]) { const mx = snap((np[0] + o[0]) / 2); mid = [[mx, np[1]], [mx, o[1]]]; }
  else { const my = snap((np[1] + o[1]) / 2); mid = [[np[0], my], [o[0], my]]; }
  return e === 0 ? [np, mid[0], mid[1], o] : [o, mid[1], mid[0], np];
}

function wireAt(w, p) {
  const P = w.pts, n = P.length;
  let k = 0;
  if (eq(P[0], p)) k++;
  if (eq(P[n - 1], p)) k++;
  if (k) return k;
  for (let i = 0; i < n - 1; i++) if (onSeg(p, P[i], P[i + 1])) return 2;
  return 0;
}
const wireAtPoint = q => doc.wires.some(w => wireAt(w, q) > 0);
const pinAt = q => doc.comps.some(c => pinsOf(c).some(p => eq(p, q)));

// Puntos donde se juntan tres o más conexiones: llevan un punto de unión.
function junctions() {
  const res = [], seen = new Set(), pins = [];
  for (const c of doc.comps) pins.push(...pinsOf(c));
  for (const w of doc.wires) for (const p of [w.pts[0], w.pts[w.pts.length - 1]]) {
    const k = key(p);
    if (seen.has(k)) continue;
    seen.add(k);
    let n = 0;
    for (const v of doc.wires) n += wireAt(v, p);
    for (const q of pins) if (eq(q, p)) n++;
    if (n >= 3) res.push(p);
  }
  return res;
}

/* ---------- Etiquetas ---------- */

function labelInfo(c) {
  if (c.t === 'text') return null;
  const d = DEF[c.t], items = [];
  if (c.sr && c.ref) items.push({ t: c.ref, cls: 'lr' });
  if (c.sv && c.val && !d.inner) items.push({ t: c.val, cls: 'lv' });
  if (!items.length) return null;
  const p = tf(c, d.lab), dx = p[0] - c.x, dy = p[1] - c.y, n = items.length, lh = 14;
  const lo = c.lo || { x: 0, y: 0 };
  let anchor = 'middle';
  const side = Math.abs(dx) > Math.abs(dy);
  if (side) anchor = dx > 0 ? 'start' : 'end';
  items.forEach((it, i) => {
    let y;
    if (side) y = p[1] + (i - (n - 1) / 2) * lh;
    else if (dy < 0) y = p[1] - 6 - (n - 1 - i) * lh;
    else y = p[1] + 6 + i * lh;
    it.x = p[0] + lo.x; it.y = y + lo.y;
  });
  const w = Math.max(...items.map(it => it.t.length)) * 7 + 4;
  const x0 = items[0].x, x1 = anchor === 'start' ? x0 : anchor === 'end' ? x0 - w : x0 - w / 2;
  return { items, anchor, box: [x1, items[0].y - 8, x1 + w, items[n - 1].y + 8] };
}

/* ---------- Dibujo ---------- */

function compMarkup(c, cls = '') {
  if (c.t === 'text') {
    const ls = textLines(c), s = c.size || 16, lh = s * 1.25, y0 = c.y - (ls.length - 1) * lh / 2;
    return `<text class="tx${cls}" x="${c.x}" y="${r1(y0)}" font-size="${s}" text-anchor="middle">` +
      ls.map((l, i) => `<tspan x="${c.x}" dy="${i ? lh : '0.35em'}">${esc(l) || '\u00a0'}</tspan>`).join('') + '</text>';
  }
  const r = c.r || 0, sx = c.f ? -1 : 1;
  if (sim && (c.t === 'sw' || c.t === 'btn')) c = { ...c, _on: sim.state.on.has(c.id) };
  CT = `scale(${sx} 1) rotate(${-r * 90})`;
  CTB = `scale(${sx} 1) rotate(${r === 2 ? -180 : 0})`;
  const m = `<g class="sym${cls}" transform="translate(${c.x} ${c.y}) rotate(${r * 90}) scale(${sx} 1)">${DEF[c.t].draw(c, doc.style)}</g>`;
  CT = ''; CTB = '';
  return m;
}

function labelMarkup(c, collect) {
  const li = labelInfo(c);
  if (!li) return '';
  if (collect) labelBoxes.push({ id: c.id, b: li.box });
  return li.items.map(it =>
    `<text class="${it.cls}" x="${r1(it.x)}" y="${r1(it.y)}" text-anchor="${li.anchor}" dy="0.35em">${esc(it.t)}</text>`).join('');
}

const ptsAttr = pts => pts.map(p => p[0] + ',' + p[1]).join(' ');

function sceneMarkup(editor) {
  let s = '';
  for (const w of doc.wires) {
    if (editor && sel.has(w.id)) s += `<polyline class="wh" points="${ptsAttr(w.pts)}"/>`;
    s += `<polyline class="w" points="${ptsAttr(w.pts)}"${w.col ? ` style="stroke:${w.col}"` : ''}/>`;
  }
  for (const p of junctions()) s += `<circle class="j" cx="${p[0]}" cy="${p[1]}" r="4"/>`;
  for (const c of doc.comps) s += compMarkup(c, editor && sel.has(c.id) ? ' sel' : '');
  for (const c of doc.comps) s += labelMarkup(c, editor);
  return s;
}

function routeTo(a, b, flip) {
  if (a[0] === b[0] || a[1] === b[1]) return [b];
  let h = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]);
  if (flip) h = !h;
  return h ? [[b[0], a[1]], b] : [[a[0], b[1]], b];
}

function overlayMarkup() {
  let s = '';
  const z = view.z, pr = Math.max(3.5, 4.5 / z);
  for (const c of doc.comps) if (sel.has(c.id)) {
    const b = bboxOf(c);
    s += `<rect class="selbox" x="${b[0] - 5}" y="${b[1] - 5}" width="${b[2] - b[0] + 10}" height="${b[3] - b[1] + 10}" rx="3"/>`;
  }
  for (const w of doc.wires) if (sel.has(w.id) && sel.size === 1) {
    for (const p of [w.pts[0], w.pts[w.pts.length - 1]]) s += `<rect class="handle" x="${p[0] - pr}" y="${p[1] - pr}" width="${pr * 2}" height="${pr * 2}"/>`;
  }
  const all = tool === 'wire' || !!draw || !!placing;
  for (const c of doc.comps) {
    if (!(all || (hover && hover.c === c) || (sel.has(c.id) && sel.size === 1))) continue;
    for (const p of pinsOf(c)) s += `<circle class="pin" cx="${p[0]}" cy="${p[1]}" r="${pr * 0.8}"/>`;
  }
  if (hover && hover.p) s += `<circle class="pinh" cx="${hover.p[0]}" cy="${hover.p[1]}" r="${pr * 1.6}"/>`;
  if (draw) {
    const last = draw.pts[draw.pts.length - 1], cur = draw.cur || last;
    const pts = [...draw.pts, ...(eq(cur, last) ? [] : routeTo(last, cur, draw.flip))];
    if (pts.length > 1) s += `<polyline class="wdraw" points="${ptsAttr(pts)}"/>`;
    s += `<circle class="pinh" cx="${cur[0]}" cy="${cur[1]}" r="${pr * 1.4}"/>`;
  }
  if (placing && placing.at) {
    const g = { t: placing.t, x: placing.at[0], y: placing.at[1], r: placing.r, f: placing.f, ref: '', val: placing.t === 'text' ? '' : defaultVal(placing.t) };
    s += `<g class="ghost">${compMarkup(g)}</g>`;
  }
  if (act && act.type === 'band' && act.moved) {
    const [a, b] = [act.a, act.b];
    s += `<rect class="band" x="${Math.min(a[0], b[0])}" y="${Math.min(a[1], b[1])}" width="${Math.abs(b[0] - a[0])}" height="${Math.abs(b[1] - a[1])}"/>`;
  }
  return s;
}

let rq = false;
function req() { if (!rq) { rq = true; requestAnimationFrame(() => { rq = false; render(); }); } }

function render() {
  const z = view.z, t = `translate(${view.x} ${view.y}) scale(${z})`;
  world.setAttribute('transform', t);
  $('#simg').setAttribute('transform', t);
  for (const id of ['#gridSmall', '#gridBig']) {
    const pt = $(id);
    pt.setAttribute('patternTransform', t);
    pt.querySelectorAll('circle').forEach(ci => ci.setAttribute('r', (id === '#gridBig' ? 1.7 : 1.1) / z));
  }
  $('#gridRect').style.display = showGrid ? '' : 'none';
  $('#gridRect rect').style.display = z < 0.45 ? 'none' : '';
  labelBoxes = [];
  world.innerHTML = sceneMarkup(true) + overlayMarkup();
  $('#zoomPct').textContent = Math.round(z * 100) + '%';
  updHint();
  updCtx();
}

/* ---------- Vista ---------- */

function svgRect() { return svg.getBoundingClientRect(); }
function toWorld(cx, cy) { const r = svgRect(); return [(cx - r.left - view.x) / view.z, (cy - r.top - view.y) / view.z]; }
function zoomAt(f, cx, cy) {
  const r = svgRect(), sx = cx - r.left, sy = cy - r.top;
  const z = clampN(view.z * f, 0.15, 6);
  const wx = (sx - view.x) / view.z, wy = (sy - view.y) / view.z;
  view = { x: sx - wx * z, y: sy - wy * z, z };
  req();
}
function zoomCenter(f) { const r = svgRect(); zoomAt(f, r.left + r.width / 2, r.top + r.height / 2); }

function contentBBox() {
  let b = null;
  const add = (x1, y1, x2, y2) => { b = b ? [Math.min(b[0], x1), Math.min(b[1], y1), Math.max(b[2], x2), Math.max(b[3], y2)] : [x1, y1, x2, y2]; };
  for (const c of doc.comps) {
    add(...bboxOf(c));
    const li = labelInfo(c);
    if (li) add(...li.box);
  }
  for (const w of doc.wires) for (const p of w.pts) add(p[0], p[1], p[0], p[1]);
  return b;
}
function fit() {
  const r = svgRect(), b = contentBBox() || [-200, -150, 200, 150];
  const pad = isMobile() ? 30 : 60, bw = Math.max(80, b[2] - b[0]), bh = Math.max(80, b[3] - b[1]);
  const z = clampN(Math.min((r.width - pad * 2) / bw, (r.height - pad * 2) / bh), 0.15, 2);
  view = { z, x: r.width / 2 - (b[0] + b[2]) / 2 * z, y: r.height / 2 - (b[1] + b[3]) / 2 * z };
  req();
}

/* ---------- Pruebas de toque ---------- */

const tolFor = touch => (touch ? 16 : 8) / view.z;
function hitPin(w, tol) {
  let best = null, bd = tol;
  for (const c of doc.comps) pinsOf(c).forEach((p, i) => {
    const d = Math.hypot(p[0] - w[0], p[1] - w[1]);
    if (d <= bd) { bd = d; best = { c, i, p }; }
  });
  return best;
}
function hitComp(w, pad) {
  for (let k = doc.comps.length - 1; k >= 0; k--) {
    const c = doc.comps[k], b = bboxOf(c);
    if (w[0] >= b[0] - pad && w[0] <= b[2] + pad && w[1] >= b[1] - pad && w[1] <= b[3] + pad) return c;
  }
  return null;
}
function hitLabel(w) {
  for (let k = labelBoxes.length - 1; k >= 0; k--) {
    const b = labelBoxes[k].b;
    if (w[0] >= b[0] && w[0] <= b[2] && w[1] >= b[1] && w[1] <= b[3]) return doc.comps.find(c => c.id === labelBoxes[k].id);
  }
  return null;
}
function hitWire(w, tol) {
  let best = null, bd = tol;
  for (const wr of doc.wires) for (let i = 0; i < wr.pts.length - 1; i++) {
    const d = distSeg(w, wr.pts[i], wr.pts[i + 1]);
    if (d <= bd) { bd = d; best = { w: wr, i }; }
  }
  return best;
}
function hitWireEnd(w, tol) {
  let best = null, bd = tol;
  for (const wr of doc.wires) {
    const n = wr.pts.length;
    for (const e of [0, n - 1]) {
      const p = wr.pts[e], d = Math.hypot(p[0] - w[0], p[1] - w[1]);
      if (d <= bd) { bd = d; best = { w: wr, e, p }; }
    }
  }
  return best;
}
function snapTo(w, tol) { const h = hitPin(w, tol); return h ? [h.p[0], h.p[1]] : snapP(w); }

/* ---------- Mover, rotar y espejar con los cables pegados ---------- */

function prepXf(compIds, wireIds) {
  const comps = doc.comps.filter(c => compIds.has(c.id));
  const pk = new Map();
  for (const c of comps) pinsOf(c).forEach((p, i) => pk.set(key(p), { c, i }));
  const whole = [], att = [];
  for (const w of doc.wires) {
    const n = w.pts.length, a = pk.get(key(w.pts[0])), b = pk.get(key(w.pts[n - 1]));
    if (wireIds.has(w.id) || (a && b)) whole.push({ w, o: clone(w.pts) });
    else if (a) att.push({ w, o: clone(w.pts), e: 0, c: a.c, i: a.i });
    else if (b) att.push({ w, o: clone(w.pts), e: n - 1, c: b.c, i: b.i });
  }
  return { comps: comps.map(c => ({ c, o: { x: c.x, y: c.y, r: c.r || 0, f: !!c.f } })), whole, att };
}
function applyXf(md, mapP, mapC) {
  for (const { c, o } of md.comps) Object.assign(c, mapC(o, c));
  for (const { w, o } of md.whole) w.pts = o.map(mapP);
  for (const a of md.att) a.w.pts = attachEnd(a.o, a.e, pinsOf(a.c)[a.i]);
}
const selIds = () => ({
  comps: new Set(doc.comps.filter(c => sel.has(c.id)).map(c => c.id)),
  wires: new Set(doc.wires.filter(w => sel.has(w.id)).map(w => w.id)),
});
function selCenter() {
  const { comps } = selIds();
  if (comps.size === 1 && sel.size === 1) { const c = findItem([...comps][0]); return [c.x, c.y]; }
  let b = null;
  for (const id of sel) {
    const it = findItem(id); if (!it) continue;
    const bb = it.pts ? [Math.min(...it.pts.map(p => p[0])), Math.min(...it.pts.map(p => p[1])), Math.max(...it.pts.map(p => p[0])), Math.max(...it.pts.map(p => p[1]))] : bboxOf(it);
    b = b ? [Math.min(b[0], bb[0]), Math.min(b[1], bb[1]), Math.max(b[2], bb[2]), Math.max(b[3], bb[3])] : bb;
  }
  return b ? snapP([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]) : [0, 0];
}
function moveSel(dx, dy) {
  const { comps, wires } = selIds();
  const md = prepXf(comps, wires);
  applyXf(md, p => [p[0] + dx, p[1] + dy], o => ({ x: o.x + dx, y: o.y + dy }));
}
function rotateSel() {
  if (placing) { placing.r = (placing.r + 1) % 4; req(); return; }
  if (!sel.size) return;
  const [cx, cy] = selCenter(), { comps, wires } = selIds();
  const rp = p => [cx - (p[1] - cy), cy + (p[0] - cx)];
  applyXf(prepXf(comps, wires), rp, (o, c) => {
    const [x, y] = rp([o.x, o.y]);
    return c.t === 'text' ? { x: snap(x), y: snap(y) } : { x, y, r: (o.r + 1) % 4 };
  });
  commit(); req();
}
function mirrorSel() {
  if (placing) { placing.f = !placing.f; placing.r = (4 - placing.r) % 4; req(); return; }
  if (!sel.size) return;
  const [cx] = selCenter(), { comps, wires } = selIds();
  const mp = p => [2 * cx - p[0], p[1]];
  applyXf(prepXf(comps, wires), mp, (o, c) => c.t === 'text' ? { x: 2 * cx - o.x } : { x: 2 * cx - o.x, r: (4 - o.r) % 4, f: !o.f });
  for (const c of doc.comps) if (sel.has(c.id) && c.lo) c.lo.x = -c.lo.x;
  commit(); req();
}
function deleteSel() {
  if (!sel.size) return;
  doc.comps = doc.comps.filter(c => !sel.has(c.id));
  doc.wires = doc.wires.filter(w => !sel.has(w.id));
  sel.clear(); commit(); updProps(); req();
}
function copySel() {
  const cs = doc.comps.filter(c => sel.has(c.id));
  const pk = new Set();
  cs.forEach(c => pinsOf(c).forEach(p => pk.add(key(p))));
  const ws = doc.wires.filter(w => sel.has(w.id) || (pk.has(key(w.pts[0])) && pk.has(key(w.pts[w.pts.length - 1]))));
  if (!cs.length && !ws.length) return false;
  clip = { comps: clone(cs), wires: clone(ws) };
  return true;
}
function paste() {
  if (!clip) return;
  const off = 40, ns = new Set();
  for (const c of clip.comps) {
    c.x += off; c.y += off;
    const n = clone(c); n.id = nid('c');
    if (n.t !== 'text' && DEF[n.t].pre && !DEF[n.t].ref) n.ref = nextRef(DEF[n.t].pre);
    doc.comps.push(n); ns.add(n.id);
  }
  for (const w of clip.wires) {
    w.pts = w.pts.map(p => [p[0] + off, p[1] + off]);
    const n = clone(w); n.id = nid('w'); doc.wires.push(n); ns.add(n.id);
  }
  sel = ns; commit(); updProps(); req();
}
function duplicateSel() { if (copySel()) paste(); }

/* ---------- Cables ---------- */

function startWireAt(q) {
  draw = { pts: [[q[0], q[1]]], cur: [q[0], q[1]], flip: false };
  sel.clear(); updProps(); updUndo(); req();
}
function wireClick(q) {
  const last = draw.pts[draw.pts.length - 1];
  if (eq(q, last)) { finishWire(); return; }
  draw.pts.push(...routeTo(last, q, draw.flip));
  draw.flip = false;
  if (pinAt(q) || wireAtPoint(q)) finishWire();
  else req();
}
function finishWire() {
  if (!draw) return;
  const pts = simplify(draw.pts);
  draw = null;
  if (pts.length >= 2) {
    const w = { id: nid('w'), pts };
    doc.wires.push(w); commit();
  }
  updUndo(); req();
}
function cancelWire() { draw = null; updUndo(); req(); }

/* ---------- Colocar componentes ---------- */

function startPlacing(t) {
  if (draw) finishWire();
  if (placing && placing.t === t) { stopPlacing(); return; }
  const r = svgRect();
  const at = lastTouch ? snapP(toWorld(r.left + r.width / 2, r.top + r.height / 2)) : null;
  placing = { t, r: 0, f: false, at };
  sel.clear(); updProps(); markPalette(); req();
}
function stopPlacing() { placing = null; markPalette(); req(); }
function placeNow(keep) {
  if (!placing || !placing.at) return;
  const [x, y] = placing.at;
  const c = makeComp(placing.t, x, y, placing.t === 'text' ? {} : { r: placing.r, f: placing.f });
  doc.comps.push(c);
  sel = new Set([c.id]);
  commit();
  if (!keep) placing = null;
  markPalette(); updProps(); req();
  if (c.t === 'text' && !isMobile()) setTimeout(() => { const el = $('#propsBody textarea'); if (el) { el.focus(); el.select(); } }, 30);
}
function addText(p) {
  const c = makeComp('text', p[0], p[1]);
  doc.comps.push(c); sel = new Set([c.id]); commit(); setTool('select'); updProps(); req();
  setTimeout(() => { const el = $('#propsBody textarea'); if (el) { el.focus(); el.select(); } }, 30);
}

function setTool(t) {
  if (draw) finishWire();
  if (placing) stopPlacing();
  tool = t;
  document.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  req();
}

/* ---------- Puntero (mouse, dedo y lápiz) ---------- */

svg.addEventListener('pointerdown', onDown);
svg.addEventListener('pointermove', onMove);
svg.addEventListener('pointerup', onUp);
svg.addEventListener('pointercancel', e => { ptrs.delete(e.pointerId); act = null; pinch = null; req(); });
svg.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && !act) { hover = null; if (placing && !lastTouch) placing.at = null; req(); } });
svg.addEventListener('contextmenu', e => e.preventDefault());
svg.addEventListener('wheel', e => {
  e.preventDefault();
  const d = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
  zoomAt(Math.exp(-d * 0.0015), e.clientX, e.clientY);
}, { passive: false });
svg.addEventListener('dblclick', e => {
  if (draw || placing) return;
  const c = hitComp(toWorld(e.clientX, e.clientY), 2);
  if (c) { sel = new Set([c.id]); updProps(); focusField(c.t === 'text' ? 'textarea' : '[data-f=val]'); }
});

function focusField(q) {
  if (isMobile()) return;
  setTimeout(() => { const el = $('#propsBody ' + q); if (el) { el.focus(); el.select && el.select(); } }, 30);
}

function onDown(e) {
  const touch = e.pointerType !== 'mouse';
  lastTouch = touch;
  try { svg.setPointerCapture(e.pointerId); } catch (_) { /* nada */ }
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  closeMenus();
  if (ptrs.size === 2) { startPinch(); return; }
  if (ptrs.size > 2) return;

  const w = toWorld(e.clientX, e.clientY), tol = tolFor(touch);
  const base = { sx: e.clientX, sy: e.clientY, w, touch, moved: false, shift: e.shiftKey || e.ctrlKey || e.metaKey };

  if (sim) {
    // En la simulación solo se tocan interruptores, se eligen componentes y se mueve la vista.
    const c = e.button === 0 ? (hitComp(w, touch ? 8 / view.z : 3) || hitLabel(w)) : null;
    if (c && c.t === 'btn') { sel = new Set([c.id]); simToggle(c, true); act = { ...base, type: 'simbtn', c }; return; }
    if (c && c.t === 'sw') { sel = new Set([c.id]); simToggle(c); return; }
    if (c) { sel = new Set([c.id]); updProps(); req(); }
    act = { ...base, type: 'pan', vx: view.x, vy: view.y, tapClear: !c };
    return;
  }

  if (e.button === 2 && draw) { finishWire(); return; }
  if (e.button === 1 || e.button === 2) { act = { ...base, type: 'pan', vx: view.x, vy: view.y }; return; }

  if (placing) {
    placing.at = snapP(w);
    if (!touch) { placeNow(e.shiftKey); return; }
    act = { ...base, type: 'place' }; req(); return;
  }
  if (draw) { draw.cur = snapTo(w, tol); act = { ...base, type: 'drawtap' }; req(); return; }
  if (tool === 'wire') { act = { ...base, type: 'wiretap', vx: view.x, vy: view.y }; return; }
  if (tool === 'text') { act = { ...base, type: 'texttap', vx: view.x, vy: view.y }; return; }

  // Herramienta de mover / seleccionar
  const lb = hitLabel(w);
  if (lb && !base.shift) {
    sel = new Set([lb.id]); updProps();
    act = { ...base, type: 'label', c: lb, olo: { ...(lb.lo || { x: 0, y: 0 }) } }; req(); return;
  }
  let pin = hitPin(w, tol);
  // Con el dedo, si se toca el cuerpo de un componente y no justo la patita, gana el componente.
  if (pin && hitComp(w, 0) && Math.hypot(pin.p[0] - w[0], pin.p[1] - w[1]) > 8 / view.z) pin = null;
  if (pin && !base.shift) { act = { ...base, type: 'pinstart', pin }; return; }
  const we = hitWireEnd(w, tol);
  if (we && !pinAt(we.p) && !base.shift) {
    sel = new Set([we.w.id]); updProps();
    act = { ...base, type: 'wend', wire: we.w, e: we.e, o: clone(we.w.pts) }; req(); return;
  }
  const c = hitComp(w, touch ? 6 / view.z : 2);
  if (c) {
    if (base.shift) { sel.has(c.id) ? sel.delete(c.id) : sel.add(c.id); }
    else if (!sel.has(c.id)) sel = new Set([c.id]);
    updProps();
    act = sel.has(c.id) ? { ...base, type: 'move', hitId: c.id } : null;
    req(); return;
  }
  const ws = hitWire(w, tol);
  if (ws) {
    if (base.shift) { sel.has(ws.w.id) ? sel.delete(ws.w.id) : sel.add(ws.w.id); updProps(); req(); return; }
    if (sel.has(ws.w.id) && sel.size > 1) act = { ...base, type: 'move', hitId: ws.w.id };
    else { sel = new Set([ws.w.id]); act = { ...base, type: 'seg', wire: ws.w, i: ws.i }; }
    updProps(); req(); return;
  }
  if (touch) { act = { ...base, type: 'pan', vx: view.x, vy: view.y, tapClear: true }; return; }
  if (!base.shift) { sel.clear(); updProps(); }
  act = { ...base, type: 'band', a: w, b: w, keep: new Set(sel) };
  req();
}

function startDrag(a) {
  if (a.type === 'move') {
    const { comps, wires } = selIds();
    a.md = prepXf(comps, wires);
  } else if (a.type === 'seg') {
    const O = a.wire.pts;
    let pts = clone(O), i0 = a.i;
    if (i0 === 0) { pts.unshift([...pts[0]]); i0++; }
    if (i0 + 1 === pts.length - 1) pts.push([...pts[pts.length - 1]]);
    a.base = pts; a.i0 = i0;
    a.dir = pts[i0][1] === pts[i0 + 1][1] ? 'h' : pts[i0][0] === pts[i0 + 1][0] ? 'v' : 'free';
    a.o = clone(O);
  } else if (a.type === 'pinstart') {
    startWireAt(a.pin.p);
    a.type = 'drawtap';
  } else if (a.type === 'wiretap' || a.type === 'texttap') {
    a.type = 'pan';
  }
}

function onMove(e) {
  if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch) { if (ptrs.size >= 2) doPinch(); return; }
  const w = toWorld(e.clientX, e.clientY), touch = e.pointerType !== 'mouse', tol = tolFor(touch);
  $('#coords').textContent = `x ${snap(w[0]) / G}  y ${snap(w[1]) / G}`;

  if (!act) {
    if (e.pointerType !== 'mouse') return;
    if (placing) placing.at = snapP(w);
    if (draw) draw.cur = snapTo(w, tol);
    updHover(w, tol);
    req(); return;
  }
  if (!act.moved && Math.hypot(e.clientX - act.sx, e.clientY - act.sy) < (act.touch ? 9 : 4)) return;
  if (!act.moved) { act.moved = true; startDrag(act); }
  const a = act;
  switch (a.type) {
    case 'pan': view.x = a.vx + e.clientX - a.sx; view.y = a.vy + e.clientY - a.sy; break;
    case 'band': a.b = w; break;
    case 'move': moveFromOrig(a, snap(w[0] - a.w[0]), snap(w[1] - a.w[1])); break;
    case 'seg': {
      const dx = snap(w[0] - a.w[0]), dy = snap(w[1] - a.w[1]), np = clone(a.base), i = a.i0;
      if (a.dir === 'h') { np[i][1] += dy; np[i + 1][1] += dy; }
      else if (a.dir === 'v') { np[i][0] += dx; np[i + 1][0] += dx; }
      else { for (const p of np) { p[0] += dx; p[1] += dy; } }
      a.wire.pts = np; break;
    }
    case 'wend': a.wire.pts = attachEnd(a.o, a.e, snapTo(w, tol)); break;
    case 'label': a.c.lo = { x: Math.round(a.olo.x + w[0] - a.w[0]), y: Math.round(a.olo.y + w[1] - a.w[1]) }; break;
    case 'drawtap': draw.cur = snapTo(w, tol); break;
    case 'place': placing.at = snapP(w); break;
  }
  req();
}

function moveFromOrig(a, dx, dy) {
  if (a.dx === dx && a.dy === dy) return;
  a.dx = dx; a.dy = dy;
  applyXf(a.md, p => [p[0] + dx, p[1] + dy], o => ({ x: o.x + dx, y: o.y + dy }));
}

function onUp(e) {
  ptrs.delete(e.pointerId);
  if (pinch) { if (ptrs.size < 2) pinch = null; act = null; return; }
  if (!act) return;
  const a = act; act = null;
  if (a.type === 'simbtn') { if (sim) simToggle(a.c, false); return; }
  const tol = tolFor(a.touch);
  if (!a.moved) {
    switch (a.type) {
      case 'drawtap': wireClick(draw.cur); break;
      case 'wiretap': startWireAt(snapTo(a.w, tol)); break;
      case 'texttap': addText(snapP(a.w)); break;
      case 'pinstart': startWireAt(a.pin.p); break;
      case 'place': placeNow(false); break;
      case 'pan': if (a.tapClear) { sel.clear(); updProps(); } break;
      case 'move': if (!a.shift && sel.size > 1) { sel = new Set([a.hitId]); updProps(); } break;
    }
  } else {
    switch (a.type) {
      case 'move': case 'seg': case 'wend': case 'label': commit(); updProps(); break;
      case 'band': {
        const x1 = Math.min(a.a[0], a.b[0]), x2 = Math.max(a.a[0], a.b[0]), y1 = Math.min(a.a[1], a.b[1]), y2 = Math.max(a.a[1], a.b[1]);
        sel = new Set(a.keep);
        for (const c of doc.comps) { const b = bboxOf(c); if (b[0] <= x2 && b[2] >= x1 && b[1] <= y2 && b[3] >= y1) sel.add(c.id); }
        for (const w of doc.wires) for (let i = 0; i < w.pts.length - 1; i++) {
          const p = w.pts[i], q = w.pts[i + 1];
          if (Math.min(p[0], q[0]) <= x2 && Math.max(p[0], q[0]) >= x1 && Math.min(p[1], q[1]) <= y2 && Math.max(p[1], q[1]) >= y1) { sel.add(w.id); break; }
        }
        updProps(); break;
      }
      case 'drawtap': wireClick(draw.cur); break;
      case 'place': placeNow(false); break;
    }
  }
  req();
}

function startPinch() {
  if (act && act.moved && ['move', 'seg', 'wend', 'label'].includes(act.type)) commit();
  act = null;
  const [p1, p2] = [...ptrs.values()];
  pinch = { d0: Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1, m0: [(p1.x + p2.x) / 2, (p1.y + p2.y) / 2], v0: { ...view } };
}
function doPinch() {
  const [p1, p2] = [...ptrs.values()], r = svgRect();
  const d = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1, m = [(p1.x + p2.x) / 2, (p1.y + p2.y) / 2];
  const v0 = pinch.v0, z = clampN(v0.z * d / pinch.d0, 0.15, 6);
  const wx = (pinch.m0[0] - r.left - v0.x) / v0.z, wy = (pinch.m0[1] - r.top - v0.y) / v0.z;
  view = { z, x: m[0] - r.left - wx * z, y: m[1] - r.top - wy * z };
  req();
}

function updHover(w, tol) {
  let h = null, cur = '';
  if (sim) {
    const c = hitComp(w, 3);
    hover = null; svg.style.cursor = c && (c.t === 'sw' || c.t === 'btn') ? 'pointer' : c ? 'help' : '';
    return;
  }
  if (draw || tool === 'wire') {
    const pin = hitPin(w, tol);
    h = pin ? { c: pin.c, p: pin.p } : null; cur = 'crosshair';
  } else if (placing) { cur = 'copy'; }
  else if (tool === 'text') { cur = 'text'; }
  else if (hitLabel(w)) { cur = 'move'; }
  else {
    const pin = hitPin(w, tol);
    if (pin) { h = { c: pin.c, p: pin.p }; cur = 'crosshair'; }
    else {
      const we = hitWireEnd(w, tol);
      const c = hitComp(w, 2);
      if (we && !pinAt(we.p)) { h = { p: we.p }; cur = 'move'; }
      else if (c) { h = { c }; cur = 'move'; }
      else if (hitWire(w, tol)) cur = 'pointer';
    }
  }
  hover = h;
  svg.style.cursor = cur;
}

/* ---------- Teclado ---------- */

document.addEventListener('keydown', e => {
  const tag = (e.target.tagName || '').toLowerCase();
  const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;
  const mod = e.ctrlKey || e.metaKey, k = e.key;
  if (mod && k.toLowerCase() === 's') { e.preventDefault(); saveFile(); return; }
  if (mod && k.toLowerCase() === 'o') { e.preventDefault(); $('#fileInput').click(); return; }
  if (typing) { if (k === 'Escape') e.target.blur(); return; }
  if (sim) {
    if (k === 'Escape') stopSim();
    else if (k === '+' || k === '=') zoomCenter(1.2);
    else if (k === '-' || k === '_') zoomCenter(1 / 1.2);
    else if (k === 'f' || k === 'F') fit();
    if (mod && k.toLowerCase() === 's') return;
    e.preventDefault();
    return;
  }
  if (mod && k.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && k.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if (mod && k.toLowerCase() === 'a') { e.preventDefault(); sel = new Set([...doc.comps, ...doc.wires].map(i => i.id)); updProps(); req(); return; }
  if (mod && k.toLowerCase() === 'c') { copySel(); return; }
  if (mod && k.toLowerCase() === 'x') { if (copySel()) deleteSel(); return; }
  if (mod && k.toLowerCase() === 'v') { e.preventDefault(); paste(); return; }
  if (mod && k.toLowerCase() === 'd') { e.preventDefault(); duplicateSel(); return; }
  if (mod) return;
  switch (k) {
    case 'Escape':
      if (draw) finishWire(); else if (placing) stopPlacing(); else if (sel.size) { sel.clear(); updProps(); }
      else if (tool !== 'select') setTool('select');
      req(); break;
    case 'Enter': if (draw) finishWire(); break;
    case 'Delete': case 'Backspace': e.preventDefault(); deleteSel(); break;
    case 'r': case 'R': rotateSel(); break;
    case 'x': case 'X': mirrorSel(); break;
    case 'w': case 'W': setTool('wire'); break;
    case 'v': case 'V': case 's': case 'S': setTool('select'); break;
    case 't': case 'T': setTool('text'); break;
    case 'f': case 'F': fit(); break;
    case '+': case '=': zoomCenter(1.2); break;
    case '-': case '_': zoomCenter(1 / 1.2); break;
    case '/': if (draw) { draw.flip = !draw.flip; req(); } break;
    case 'ArrowLeft': case 'ArrowRight': case 'ArrowUp': case 'ArrowDown': {
      if (!sel.size) return;
      e.preventDefault();
      const d = { ArrowLeft: [-G, 0], ArrowRight: [G, 0], ArrowUp: [0, -G], ArrowDown: [0, G] }[k];
      moveSel(d[0], d[1]); commit(); req(); break;
    }
  }
});

/* ---------- Paleta ---------- */

function iconSvg(ty) {
  if (ty === 'text') return '<svg viewBox="-32 -20 64 40"><text x="0" y="0" dy="0.35em" text-anchor="middle" font-size="24" font-weight="700" fill="currentColor">Aa</text></svg>';
  const d = DEF[ty], b = d.bb, pad = 6;
  const w = b[2] - b[0] + pad * 2, h = b[3] - b[1] + pad * 2;
  const s = Math.max(w / 64, h / 40);
  const vw = 64 * s, vh = 40 * s, cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
  CT = ''; CTB = '';
  const fake = { t: ty, x: 0, y: 0, r: 0, f: false, val: defaultVal(ty) };
  return `<svg viewBox="${r1(cx - vw / 2)} ${r1(cy - vh / 2)} ${r1(vw)} ${r1(vh)}" class="isym"><g class="sym">${d.draw(fake, doc.style)}</g></svg>`;
}

function buildPalette() {
  const q = $('#palSearch').value.trim();
  const norm = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  let h = '';
  for (const [cat] of CATS) {
    const list = PALETTE.filter(ty => DEF[ty].cat === cat).concat(cat === 'oth' ? ['text'] : [])
      .filter(ty => !q || norm(compName(ty)).includes(norm(q)) || (ty !== 'text' && norm(DEF[ty].n).includes(norm(q))));
    if (!list.length) continue;
    h += `<div class="cat">${esc(t('cats')[cat])}</div><div class="items">`;
    for (const ty of list) h += `<button class="item" data-t="${ty}" title="${esc(compName(ty))}">${iconSvg(ty)}<span>${esc(compName(ty))}</span></button>`;
    h += '</div>';
  }
  $('#palList').innerHTML = h || `<p class="muted" style="padding:8px">${esc(t('notFound'))}</p>`;
  markPalette();
}
function markPalette() {
  document.querySelectorAll('.item').forEach(b => b.classList.toggle('on', !!placing && b.dataset.t === placing.t));
}

let palDrag = null;
$('#palList').addEventListener('pointerdown', e => {
  const it = e.target.closest('.item'); if (!it) return;
  lastTouch = e.pointerType !== 'mouse';
  if (e.pointerType === 'mouse' && e.button === 0) palDrag = { t: it.dataset.t, sx: e.clientX, sy: e.clientY, moved: false };
});
window.addEventListener('pointermove', e => {
  if (!palDrag) return;
  if (!palDrag.moved && Math.hypot(e.clientX - palDrag.sx, e.clientY - palDrag.sy) > 6) {
    palDrag.moved = true;
    if (!placing || placing.t !== palDrag.t) startPlacing(palDrag.t);
  }
  if (palDrag.moved && placing) {
    const r = svgRect();
    const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    placing.at = inside ? snapP(toWorld(e.clientX, e.clientY)) : null;
    req();
  }
});
window.addEventListener('pointerup', () => {
  if (!palDrag) return;
  const d = palDrag; palDrag = null;
  if (d.moved && placing && placing.at) placeNow(false);
});
$('#palList').addEventListener('click', e => {
  const it = e.target.closest('.item'); if (!it) return;
  if (it.dataset.t === 'text' && !lastTouch) { setTool('text'); return; }
  startPlacing(it.dataset.t);
  if (isMobile()) document.body.classList.remove('pal-open');
});
$('#palSearch').addEventListener('input', buildPalette);
$('#btnPal').addEventListener('click', () => { document.body.classList.add('pal-open'); });
$('#palClose').addEventListener('click', () => document.body.classList.remove('pal-open'));

/* ---------- Panel de propiedades ---------- */

const ICONS = {
  rot: '<svg class="ic" viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4v5h-5"/></svg>',
  mir: '<svg class="ic" viewBox="0 0 24 24"><path d="M12 3v18"/><path d="M8 7l-5 5 5 5V7zM16 7l5 5-5 5V7z"/></svg>',
  dup: '<svg class="ic" viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>',
  del: '<svg class="ic" viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
};
const WIRE_COLS = ['', '#d93025', '#1a73e8', '#188038', '#e37400', '#b3a000', '#8e24aa'];

function actionsRow(opts = {}) {
  let h = '<div class="row">';
  if (opts.rot !== false) h += `<button class="btn" data-act="rot" title="${t('rotT')}">${ICONS.rot}<span>${t('rot')}</span></button>`;
  if (opts.mir !== false) h += `<button class="btn" data-act="mir" title="${t('mirT')}">${ICONS.mir}<span>${t('mir')}</span></button>`;
  h += `<button class="btn" data-act="dup" title="${t('dupT')}">${ICONS.dup}<span>${t('dup')}</span></button>`;
  h += `<button class="btn danger" data-act="del" title="${t('delT')}">${ICONS.del}<span>${t('del')}</span></button>`;
  return h + '</div>';
}

function updProps() {
  const box = $('#propsBody');
  const items = [...sel].map(findItem).filter(Boolean);
  document.body.classList.toggle('has-sel', items.length > 0);
  let h = '';
  if (sim && sim.res) { box.innerHTML = simProps(items.find(i => !i.pts)); return; }
  if (!items.length) {
    const nc = doc.comps.filter(c => c.t !== 'text').length;
    h = `<div class="ptitle">${t('schematic')}</div>
      <p class="muted">${t('nComps', nc)} · ${t('nWires', doc.wires.length)}</p>
      <label class="field"><span>${t('symStyle')}</span><select data-doc="style">
        <option value="iec"${doc.style === 'iec' ? ' selected' : ''}>${t('iec')}</option>
        <option value="ansi"${doc.style === 'ansi' ? ' selected' : ''}>${t('ansi')}</option>
      </select></label>
      <label class="chk"><input type="checkbox" data-set="grid"${showGrid ? ' checked' : ''}> ${t('showGrid')}</label>
      <div class="tips">${t('tips')}</div>`;
  } else if (items.length === 1 && items[0].pts) {
    const w = items[0], names = t('cols');
    h = `<div class="ptitle">${t('wire')}</div>${actionsRow({ rot: false, mir: false })}
      <div class="field"><span>${t('color')}</span><div class="swatches">` +
      WIRE_COLS.map((v, i) => `<button class="sw${(w.col || '') === v ? ' on' : ''}" data-act="col" data-v="${v}" title="${esc(names[i])}" style="background:${v || 'var(--ink)'}"></button>`).join('') +
      `</div></div><p class="muted">${esc(t('segs', w.pts.length - 1))}</p>`;
  } else if (items.length === 1 && items[0].t === 'text') {
    const c = items[0];
    h = `<div class="ptitle">${t('text')}</div>${actionsRow({ rot: false, mir: false })}
      <label class="field"><span>${t('text')}</span><textarea data-f="text" rows="3" dir="auto">${esc(c.text)}</textarea></label>
      <label class="field"><span>${t('size')}</span><select data-f="size">` +
      [10, 12, 14, 16, 20, 24, 32, 40, 56].map(s => `<option value="${s}"${+c.size === s ? ' selected' : ''}>${s}</option>`).join('') +
      '</select></label>';
  } else if (items.length === 1) {
    const c = items[0], d = DEF[c.t], sug = suggestions(c.t);
    h = `<div class="ptitle">${iconSvg(c.t)}<span>${esc(compName(c.t))}</span></div>${actionsRow()}
      <label class="field"><span>${t('name')}</span><input type="text" dir="auto" data-f="ref" value="${esc(c.ref)}" maxlength="40"></label>
      <label class="field"><span>${d.inner ? t('inner') : t('value')}</span><input type="text" dir="auto" data-f="val" value="${esc(c.val)}" maxlength="60"${sug ? ` list="sug-${c.t}"` : ''}></label>` +
      (sug ? `<datalist id="sug-${c.t}">${sug.map(s => `<option value="${esc(s)}">`).join('')}</datalist>` : '') +
      `<label class="chk"><input type="checkbox" data-f="sr"${c.sr ? ' checked' : ''}> ${t('showName')}</label>` +
      (d.inner ? '' : `<label class="chk"><input type="checkbox" data-f="sv"${c.sv ? ' checked' : ''}> ${t('showValue')}</label>`) +
      ((c.lo && (c.lo.x || c.lo.y)) ? `<div class="row"><button class="btn" data-act="lab0">${t('labelBack')}</button></div>` : '') +
      `<p class="pins">${t('pins')}: ${d.pins.map(p => esc(pinName(p[2]))).join(' · ')}</p>`;
  } else {
    h = `<div class="ptitle">${esc(t('nItems', items.length))}</div>${actionsRow()}
      <p class="muted">${t('multiHint')}</p>`;
  }
  box.innerHTML = h;
}

$('#propsBody').addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act;
  if (a === 'rot') rotateSel();
  else if (a === 'mir') mirrorSel();
  else if (a === 'dup') duplicateSel();
  else if (a === 'del') deleteSel();
  else if (a === 'simsw') { const c = findItem([...sel][0]); if (c && sim) simToggle(c); }
  else if (a === 'simfuse') { if (sim) simResetFuses(); }
  else if (a === 'lab0') { for (const id of sel) { const c = findItem(id); if (c && c.lo) c.lo = { x: 0, y: 0 }; } commit(); updProps(); req(); }
  else if (a === 'col') {
    for (const id of sel) { const w = findItem(id); if (w && w.pts) { if (b.dataset.v) w.col = b.dataset.v; else delete w.col; } }
    commit(); updProps(); req();
  }
});
$('#propsBody').addEventListener('input', e => {
  const f = e.target.dataset.f;
  if (!f || sel.size !== 1) return;
  const c = findItem([...sel][0]); if (!c) return;
  if (f === 'sr' || f === 'sv') c[f] = e.target.checked;
  else if (f === 'size') c.size = +e.target.value;
  else c[f] = e.target.value;
  req();
  if (e.target.type === 'checkbox' || e.target.tagName === 'SELECT') commit();
});
$('#propsBody').addEventListener('change', e => {
  if (e.target.dataset.f) { commit(); return; }
  if (e.target.dataset.doc === 'style') { doc.style = e.target.value; commit(); buildPalette(); syncMenu(); req(); }
  if (e.target.dataset.set === 'grid') { setGrid(e.target.checked); }
});

/* ---------- Barra de contexto y pista ---------- */

function updCtx() {
  const bar = $('#ctxbar');
  let h = '';
  if (sim) {
    h = `<span class="simtag">${t('simOn')}</span><button class="btn primary" data-c="simstop">${t('simStop')}</button>`;
  } else if (draw) {
    h = `<button class="btn" data-c="flip" title="${t('flipT')}">${t('flip')}</button>
      <button class="btn" data-c="cancelw">${t('discard')}</button>
      <button class="btn primary" data-c="finish">${t('finish')}</button>`;
  } else if (placing) {
    h = `<button class="btn" data-c="prot">${ICONS.rot}<span>${t('rot')}</span></button>` +
      `<button class="btn" data-c="pmir">${ICONS.mir}<span>${t('mir')}</span></button>` +
      (lastTouch && placing.at ? `<button class="btn primary" data-c="pput">${t('putHere')}</button>` : '') +
      `<button class="btn" data-c="pcancel">${t('cancel')}</button>`;
  }
  if (bar.dataset.h !== h) { bar.innerHTML = h; bar.dataset.h = h; }
  bar.hidden = !h;
}
$('#ctxbar').addEventListener('click', e => {
  const b = e.target.closest('[data-c]'); if (!b) return;
  const c = b.dataset.c;
  if (c === 'flip' && draw) { draw.flip = !draw.flip; req(); }
  else if (c === 'cancelw') cancelWire();
  else if (c === 'finish') finishWire();
  else if (c === 'prot') rotateSel();
  else if (c === 'pmir') mirrorSel();
  else if (c === 'pput') placeNow(false);
  else if (c === 'pcancel') stopPlacing();
  else if (c === 'simstop') stopSim();
});

function updHint() {
  const m = lastTouch ? 'T' : 'M';
  let k;
  if (sim) k = 'hSim';
  else if (draw) k = 'hDraw';
  else if (placing) k = 'hPlace';
  else if (tool === 'wire') k = 'hWire';
  else if (tool === 'text') k = 'hText';
  else if (sel.size) k = 'hSel';
  else k = 'hIdle';
  const txt = t(k + m), el = $('#hint');
  if (el.textContent !== txt) el.textContent = txt;
}

/* ---------- Archivo: guardar, abrir, exportar ---------- */

function fileBase() { return (doc.title || t('untitled')).replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 80) || 'esquema'; }
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
function saveFile() {
  download(new Blob([JSON.stringify(doc, null, 1)], { type: 'application/json' }), fileBase() + '.esquema.json');
  toast(t('saved', fileBase() + '.esquema.json'));
}
$('#fileInput').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const o = JSON.parse(await f.text());
    if (!o || !Array.isArray(o.comps) || !Array.isArray(o.wires)) throw new Error('formato');
    doc = normalize(o); sel.clear(); draw = null; placing = null;
    resetHistory(); syncTitle(); syncMenu(); buildPalette(); updProps(); fit();
    toast(t('opened', f.name));
  } catch (err) {
    alert(t('openFail'));
  }
});

// La imagen exportada usa atributos y no CSS, así se ve bien en cualquier programa.
function exportSVGString() {
  const b = contentBBox() || [-100, -100, 100, 100], pad = 30;
  const x = Math.floor(b[0] - pad), y = Math.floor(b[1] - pad), w = Math.ceil(b[2] - b[0] + pad * 2), h = Math.ceil(b[3] - b[1] + pad * 2);
  const ink = '#111', font = 'font-family="Arial, Helvetica, sans-serif"';
  const line = `fill="none" stroke="${ink}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`;
  const body = sceneMarkup(false)
    .replace(/<g class="sym"/g, `<g class="sym" ${line}`)
    .replace(/ class="f"/g, ` class="f" fill="${ink}"`)
    .replace(/<text transform=/g, `<text fill="${ink}" stroke="none" ${font} transform=`)
    .replace(/<polyline class="w"/g, `<polyline class="w" ${line}`)
    .replace(/<circle class="j"/g, `<circle class="j" fill="${ink}"`)
    .replace(/<text class="lr"/g, `<text class="lr" fill="${ink}" font-size="12" font-weight="600" ${font}`)
    .replace(/<text class="lv"/g, `<text class="lv" fill="#444" font-size="12" ${font}`)
    .replace(/<text class="tx"/g, `<text class="tx" fill="${ink}" ${font}`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}">` +
    `<title>${esc(doc.title)}</title><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff"/>` + body + '</svg>';
}
function exportSVG() { download(new Blob([exportSVGString()], { type: 'image/svg+xml' }), fileBase() + '.svg'); }
function exportPNG() {
  const s = exportSVGString();
  const m = /width="(\d+)" height="(\d+)"/.exec(s), w = +m[1], h = +m[2];
  const scale = Math.min(3, 8000 / Math.max(w, h));
  const img = new Image(), url = URL.createObjectURL(new Blob([s], { type: 'image/svg+xml' }));
  img.onload = () => {
    const cv = document.createElement('canvas');
    cv.width = Math.round(w * scale); cv.height = Math.round(h * scale);
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(img, 0, 0, cv.width, cv.height);
    URL.revokeObjectURL(url);
    cv.toBlob(b => download(b, fileBase() + '.png'), 'image/png');
  };
  img.onerror = () => { URL.revokeObjectURL(url); alert(t('imgFail')); };
  img.src = url;
}
function exportBOM() {
  const groups = new Map();
  for (const c of doc.comps) {
    if (c.t === 'text' || c.t === 'gnd' || c.t === 'vcc') continue;
    const k = c.t + '\u0000' + (c.val || '');
    if (!groups.has(k)) groups.set(k, { n: compName(c.t), val: c.val || '', refs: [] });
    groups.get(k).refs.push(c.ref || '?');
  }
  const q = s => '"' + String(s).replace(/"/g, '""') + '"';
  const rows = [t('bomHead').map(q).join(',')];
  const nat = (a, b) => a.localeCompare(b, LANG, { numeric: true });
  [...groups.values()].sort((a, b) => nat(a.refs[0], b.refs[0])).forEach(g =>
    rows.push([g.refs.length, q(g.n), q(g.val), q(g.refs.sort(nat).join(' '))].join(',')));
  if (rows.length === 1) { alert(t('bomEmpty')); return; }
  download(new Blob(['\ufeff' + rows.join('\r\n')], { type: 'text/csv' }), fileBase() + ' - ' + t('bomFile') + '.csv');
}
function printDoc() {
  const s = exportSVGString();
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(f);
  const d = f.contentDocument;
  d.open();
  d.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(doc.title)}</title>
    <style>@page{margin:12mm}html,body{margin:0}h1{font:600 16px Arial,sans-serif;margin:0 0 8px}svg{width:100%;height:auto;max-height:92vh}</style></head>
    <body><h1>${esc(doc.title)}</h1>${s}</body></html>`);
  d.close();
  setTimeout(() => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 2000); }, 250);
}

function toast(msg) {
  const el = $('#hint'); el.textContent = msg;
  clearTimeout(toast.t); toast.t = setTimeout(updHint, 2500);
}

/* ---------- Menú, título, tema ---------- */

function closeMenus() { $('#fileMenu').classList.remove('open'); }
$('#btnFile').addEventListener('click', e => { e.stopPropagation(); $('#fileMenu').classList.toggle('open'); });
document.addEventListener('click', e => { if (!e.target.closest('.menuwrap')) closeMenus(); });
$('#fileMenu').addEventListener('click', e => {
  const b = e.target.closest('[data-cmd]'); if (!b) return;
  const c = b.dataset.cmd;
  if (c !== 'style' && c !== 'grid') closeMenus();
  if (c === 'new') {
    if ((doc.comps.length || doc.wires.length) && !confirm(t('confirmNew'))) return;
    const st = doc.style; doc = newDoc(); doc.style = st; idn = 1; sel.clear(); draw = null; placing = null;
    resetHistory(); syncTitle(); updProps(); view = { x: svgRect().width / 2, y: svgRect().height / 2, z: 1 }; req();
  } else if (c === 'open') $('#fileInput').click();
  else if (c === 'save') saveFile();
  else if (c === 'png') exportPNG();
  else if (c === 'svg') exportSVG();
  else if (c === 'bom') exportBOM();
  else if (c === 'print') printDoc();
  else if (c === 'style') { doc.style = doc.style === 'iec' ? 'ansi' : 'iec'; commit(); syncMenu(); buildPalette(); updProps(); req(); }
  else if (c === 'grid') setGrid(!showGrid);
  else if (c === 'help') $('#help').showModal();
  else if (c === 'theme') toggleTheme();
  else if (c === 'example') {
    if ((doc.comps.length || doc.wires.length) && !confirm(t('confirmEx'))) return;
    doc = exampleDoc(); sel.clear(); commit(); syncTitle(); updProps(); fit();
  }
});
function setGrid(v) { showGrid = v; store.set(LS_GRID, v ? '1' : '0'); syncMenu(); updProps(); req(); }
function syncMenu() { $('#styleName').textContent = doc.style === 'ansi' ? 'ANSI' : 'IEC'; $('#gridName').textContent = showGrid ? t('yes') : t('no'); }
function syncTitle() { $('#title').value = doc.title; document.title = (doc.title ? doc.title + ' · ' : '') + t('app'); }
$('#title').addEventListener('input', e => { doc.title = e.target.value; document.title = (doc.title ? doc.title + ' · ' : '') + t('app'); });
$('#title').addEventListener('change', commit);
$('#title').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });

document.querySelectorAll('[data-tool]').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));
$('#btnUndo').addEventListener('click', undo);
$('#btnRedo').addEventListener('click', redo);
$('#btnZoomIn').addEventListener('click', () => zoomCenter(1.25));
$('#btnZoomOut').addEventListener('click', () => zoomCenter(1 / 1.25));
$('#btnFit').addEventListener('click', fit);
$('#btnHelp').addEventListener('click', () => $('#help').showModal());

function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name=theme-color]').content = t === 'dark' ? '#191c22' : '#2563eb';
}
function toggleTheme() {
  const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  store.set(LS_THEME, t); applyTheme(t);
}
$('#btnTheme').addEventListener('click', toggleTheme);

/* ---------- Idioma ---------- */

function detectLang() {
  const saved = store.get(LS_LANG);
  if (STR[saved]) return saved;
  const nav = (navigator.languages || [navigator.language || 'es']).map(l => String(l).slice(0, 2).toLowerCase());
  for (const l of nav) { if (l === 'iw') return 'he'; if (STR[l]) return l; }
  return 'es';
}
function applyLang(l) {
  LANG = STR[l] ? l : 'es';
  const root = document.documentElement;
  root.lang = LANG; root.dir = LANG === 'he' ? 'rtl' : 'ltr';
  document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-title]').forEach(el => { el.title = t(el.dataset.i18nTitle); });
  document.querySelectorAll('[data-i18n-aria]').forEach(el => { el.setAttribute('aria-label', t(el.dataset.i18nAria)); });
  document.querySelectorAll('[data-i18n-ph]').forEach(el => { el.placeholder = t(el.dataset.i18nPh); el.setAttribute('aria-label', t(el.dataset.i18nPh)); });
  const keys = t('keys');
  let rows = '';
  for (let i = 0; i < keys.length; i += 2) {
    rows += '<tr>' + [keys[i], keys[i + 1]].filter(Boolean).map(([k, d]) => `<td><kbd>${esc(k)}</kbd></td><td>${esc(d)}</td>`).join('') + '</tr>';
  }
  $('#helpBody').innerHTML = `<h2>${esc(t('helpTitle'))}</h2><ol>${t('helpSteps').map(x => `<li>${x}</li>`).join('')}</ol>` +
    `<h3>${esc(t('keysTitle'))}</h3><table>${rows}</table><p class="muted">${esc(t('helpFoot'))}</p>`;
  $('#langs').innerHTML = LANGS.map(([k, n]) => `<button data-lang="${k}" lang="${k}" class="${k === LANG ? 'on' : ''}">${n}</button>`).join('');
  if (doc) { buildPalette(); updProps(); syncMenu(); syncTitle(); updHint(); req(); }
}
$('#langs').addEventListener('click', e => {
  const b = e.target.closest('[data-lang]'); if (!b) return;
  e.stopPropagation();
  store.set(LS_LANG, b.dataset.lang); applyLang(b.dataset.lang);
});

/* ---------- Inicio ---------- */

(function init() {
  applyLang(detectLang());
  applyTheme(store.get(LS_THEME) || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  let loaded = null;
  try { const s = store.get(LS_DOC); if (s) loaded = normalize(JSON.parse(s)); } catch (e) { loaded = null; }
  doc = loaded || exampleDoc();
  resetHistory(); syncTitle(); syncMenu(); buildPalette(); updProps();
  requestAnimationFrame(fit);
  let lastW = 0;
  window.addEventListener('resize', () => { const w = svgRect().width; if (Math.abs(w - lastW) > 1) { lastW = w; req(); } });
})();
