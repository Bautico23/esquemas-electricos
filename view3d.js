'use strict';
/*
 * Vista 3D: arma el mismo circuito con piezas en 3D sobre una placa.
 * Usa three.js desde un CDN; se carga recién cuando se abre la vista.
 * Ejes: x del esquema → x, y del esquema → z, la altura es y.
 */

const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';
const ORBIT_URL = 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/controls/OrbitControls.js';

const BAND = ['#111111', '#7a4a1f', '#d42a20', '#f07c12', '#f5d10c', '#2a9d3a', '#2563eb', '#8b3fc9', '#8a8a8a', '#f4f4f4'];
const LED_COL = [
  [/roj|red|אדום/i, '#ff2b2b'], [/verd|green|ירוק/i, '#28e05a'], [/azul|blue|כחול/i, '#2f7bff'],
  [/amari|yellow|צהוב/i, '#ffd51f'], [/naran|orange|כתום/i, '#ff8a1f'], [/blan|white|לבן/i, '#f4f8ff'],
  [/viol|purp|סגול/i, '#a35bff'],
];
const WIRE_H = 3; // altura de los cables sobre la placa

// Valor de una resistencia en ohmios a partir de textos como "4,7 kΩ" o "220".
function ohms(v) {
  const m = /(\d+(?:[.,]\d+)?)\s*([kKmMR]?)/.exec(String(v || ''));
  if (!m) return null;
  let n = parseFloat(m[1].replace(',', '.'));
  if (m[2] === 'k' || m[2] === 'K') n *= 1e3;
  if (m[2] === 'M') n *= 1e6;
  return n > 0 ? n : null;
}
function resBands(v) {
  const n = ohms(v);
  if (!n) return [BAND[7], BAND[0], BAND[2], '#c9a227'];
  let e = Math.floor(Math.log10(n)) - 1, d = Math.round(n / 10 ** e);
  if (d >= 100) { d = Math.round(d / 10); e++; }
  e = Math.max(-2, Math.min(9, e));
  const mult = e === -1 ? '#c9a227' : e === -2 ? '#c0c0c0' : BAND[e];
  return [BAND[Math.floor(d / 10) % 10], BAND[d % 10], mult, '#c9a227'];
}
const ledColor = v => (LED_COL.find(([re]) => re.test(v || '')) || [0, '#ff2b2b'])[1];

function buildScene(THREE, doc, opts = {}) {
  const scene = new THREE.Scene();
  const mats = new Map();
  const mat = (color, o = {}) => {
    const k = color + JSON.stringify(o);
    if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0, ...o }));
    return mats.get(k);
  };
  const METAL = mat('#c9ccd1', { metalness: 0.85, roughness: 0.3 });
  const BLACK = mat('#1b1c1f', { roughness: 0.45 });
  const up = new THREE.Vector3(0, 1, 0);
  let lights = 0; // las luces de los LED cuestan, así que hay un máximo

  const mesh = (geo, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; return o; };
  const box = (w, h, d, m, x, y, z) => mesh(new THREE.BoxGeometry(w, h, d), m, x, y, z);
  const cylY = (r, h, m, x, y, z, seg = 24) => mesh(new THREE.CylinderGeometry(r, r, h, seg), m, x, y, z);
  const cylX = (r, len, m, x, y, z) => { const o = cylY(r, len, m, x, y, z); o.rotation.z = Math.PI / 2; return o; };
  // Varilla entre dos puntos.
  function rod(a, b, r, m) {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b), len = va.distanceTo(vb);
    if (len < 0.01) return new THREE.Group();
    const o = mesh(new THREE.CylinderGeometry(r, r, len, 8), m);
    o.position.copy(va).add(vb).multiplyScalar(0.5);
    o.quaternion.setFromUnitVectors(up, vb.clone().sub(va).normalize());
    return o;
  }
  function lead(pts, r = 0.9) {
    const g = new THREE.Group();
    for (let i = 0; i < pts.length - 1; i++) g.add(rod(pts[i], pts[i + 1], r, METAL));
    for (const p of pts.slice(1, -1)) g.add(mesh(new THREE.SphereGeometry(r, 8, 6), METAL, ...p));
    return g;
  }
  // Etiqueta de texto: plana sobre una cara o como cartel que mira a la cámara.
  function textTex(text, color = '#111', bg = null, px = 64, bold = true) {
    const cv = document.createElement('canvas'), ctx = cv.getContext('2d');
    const font = `${bold ? 700 : 500} ${px}px system-ui, Arial, sans-serif`;
    ctx.font = font;
    const w = Math.ceil(ctx.measureText(text).width) + px * 0.6, h = Math.ceil(px * 1.35);
    cv.width = w; cv.height = h;
    if (bg) { ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(0, 0, w, h, h * 0.3) : ctx.rect(0, 0, w, h); ctx.fill(); }
    ctx.font = font; ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h / 2 + px * 0.04);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    return { tex, aspect: w / h };
  }
  function flatText(text, height, color, x, y, z, rotY = 0) {
    const { tex, aspect } = textTex(text, color);
    const o = new THREE.Mesh(new THREE.PlaneGeometry(height * aspect, height), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    o.rotation.x = -Math.PI / 2; o.rotation.z = rotY;
    o.position.set(x, y, z);
    return o;
  }
  function sprite(text, height, color, bg) {
    const { tex, aspect } = textTex(text, color, bg, 56);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }));
    s.scale.set(height * aspect, height, 1);
    return s;
  }

  // Patitas de dos pines a ±40 que suben hasta el cuerpo.
  const axialLeads = (xIn, h) => lead([[-40, WIRE_H, 0], [-36, h, 0], [-xIn, h, 0]]).add(lead([[40, WIRE_H, 0], [36, h, 0], [xIn, h, 0]]));
  const radialLeads = (dx, h) => lead([[-40, WIRE_H, 0], [-dx, WIRE_H, 0], [-dx, h, 0]]).add(lead([[40, WIRE_H, 0], [dx, WIRE_H, 0], [dx, h, 0]]));
  const ledLeads = (h) => radialLeads(4, h);

  const MODELS = {
    res: c => {
      const g = new THREE.Group(), y = 8;
      g.add(axialLeads(15, y));
      const body = cylX(5.2, 30, mat('#d9c08f'), 0, y, 0);
      g.add(body);
      g.add(cylX(6.2, 6, mat('#d9c08f'), -12, y, 0), cylX(6.2, 6, mat('#d9c08f'), 12, y, 0));
      resBands(c.val).forEach((col, i) => g.add(cylX(i < 3 ? 6.4 : 6.5, 2.6, mat(col), [-11, -5.5, 0, 11][i], y, 0)));
      return g;
    },
    pot: () => {
      const g = new THREE.Group();
      g.add(lead([[-40, WIRE_H, 0], [-10, WIRE_H, 0], [-10, 4, 0]]), lead([[40, WIRE_H, 0], [10, WIRE_H, 0], [10, 4, 0]]), lead([[0, WIRE_H, -40], [0, WIRE_H, -10], [0, 4, -10]]));
      g.add(box(28, 10, 24, mat('#2459c9'), 0, 8, 0), cylY(8, 4, mat('#e8e8e8'), 0, 15, 0), cylY(3.5, 12, METAL, 0, 21, 0));
      g.add(box(1.2, 2, 7, mat('#555'), 0, 27.5, 0));
      return g;
    },
    ldr: () => {
      const g = new THREE.Group(); g.add(ledLeads(6));
      g.add(cylY(9, 3, mat('#f2f2f2'), 0, 7, 0), cylY(8.2, 3.4, mat('#c4553a'), 0, 7.2, 0));
      for (let i = -2; i <= 2; i++) g.add(box(12, 3.6, 0.8, mat('#e8d9a0'), 0, 7.4, i * 3));
      return g;
    },
    ntc: () => { const g = new THREE.Group(); g.add(ledLeads(8)); g.add(mesh(new THREE.SphereGeometry(6, 18, 14), mat('#1f6f8b'), 0, 12, 0)); return g; },
    cap: () => {
      const g = new THREE.Group(); g.add(radialLeads(3, 8));
      const d = cylY(8, 3.5, mat('#e7a23b'), 0, 16, 0); d.rotation.x = Math.PI / 2; g.add(d); return g;
    },
    ecap: () => {
      const g = new THREE.Group(); g.add(radialLeads(4, 4));
      g.add(cylY(9, 24, mat('#2b3f8f', { roughness: 0.35 }), 0, 16, 0), cylY(8.4, 0.6, METAL, 0, 28.1, 0));
      const stripe = box(3, 22, 5, mat('#cfd6e6'), 7.5, 16, 0); g.add(stripe);
      return g;
    },
    ind: () => {
      const g = new THREE.Group(), y = 8; g.add(axialLeads(15, y));
      g.add(cylX(5, 30, mat('#2f6e3f'), 0, y, 0));
      for (let i = -4; i <= 4; i++) { const t = mesh(new THREE.TorusGeometry(5.3, 0.9, 6, 20), mat('#c06b2b', { metalness: 0.7, roughness: 0.3 }), i * 3, y, 0); t.rotation.y = Math.PI / 2; g.add(t); }
      return g;
    },
    fuse: () => {
      const g = new THREE.Group(), y = 8; g.add(axialLeads(20, y));
      g.add(cylX(5, 30, mat('#dff1ff', { transparent: true, opacity: 0.35, roughness: 0.05 }), 0, y, 0));
      g.add(cylX(5.4, 6, METAL, -15, y, 0), cylX(5.4, 6, METAL, 15, y, 0), cylX(0.5, 26, METAL, 0, y, 0));
      return g;
    },
    xfmr: () => {
      const g = new THREE.Group();
      for (const [x, z] of [[-40, -40], [-40, 40], [40, -40], [40, 40]]) g.add(lead([[x, WIRE_H, z], [x * 0.5, WIRE_H, z * 0.5], [x * 0.5, 8, z * 0.5]]));
      g.add(box(44, 30, 36, mat('#3c3f45', { metalness: 0.4 }), 0, 18, 0));
      g.add(box(30, 34, 24, mat('#b8692f', { metalness: 0.5, roughness: 0.35 }), 0, 18, 0));
      return g;
    },
    diode: () => {
      const g = new THREE.Group(), y = 8; g.add(axialLeads(13, y));
      g.add(cylX(4.5, 26, BLACK, 0, y, 0), cylX(4.7, 3, mat('#d0d0d0'), 9, y, 0));
      return g;
    },
    zener: () => {
      const g = new THREE.Group(), y = 8; g.add(axialLeads(12, y));
      g.add(cylX(4, 24, mat('#ff8c3a', { transparent: true, opacity: 0.75, roughness: 0.1 }), 0, y, 0), cylX(4.2, 3, BLACK, 8, y, 0));
      return g;
    },
    led: c => {
      const g = new THREE.Group(), col = ledColor(c.val); g.add(ledLeads(5));
      const lm = mat(col, { transparent: true, opacity: 0.85, roughness: 0.15, emissive: col, emissiveIntensity: 0.55 });
      g.add(cylY(6.6, 1.6, lm, 0, 6, 0), cylY(5.6, 9, lm, 0, 11.5, 0));
      const dome = mesh(new THREE.SphereGeometry(5.6, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), lm, 0, 16, 0); g.add(dome);
      if (lights++ < 6) { const light = new THREE.PointLight(col, 600, 70, 2); light.position.set(0, 14, 0); g.add(light); }
      return g;
    },
    npn: () => to92([[-40, 0], [20, -40], [20, 40]]),
    pnp: () => to92([[-40, 0], [20, -40], [20, 40]]),
    nmos: () => {
      const g = new THREE.Group();
      for (const [x, z] of [[-40, 0], [20, -40], [20, 40]]) g.add(lead([[x, WIRE_H, z], [x * 0.25, WIRE_H, z * 0.25], [x * 0.25, 6, z * 0.25]], 1.1));
      g.add(box(22, 12, 8, BLACK, 0, 12, 0), box(22, 14, 2, METAL, 0, 25, -3));
      const hole = cylY(2.4, 3, mat('#666'), 0, 26, -3); hole.rotation.x = Math.PI / 2; g.add(hole);
      return g;
    },
    opamp: () => {
      const g = dip(24, 34, 0, [-12, -4, 4, 12]);
      g.add(lead([[-40, WIRE_H, -20], [-20, WIRE_H, -20], [-14, WIRE_H, -12]]), lead([[-40, WIRE_H, 20], [-20, WIRE_H, 20], [-14, WIRE_H, 12]]), lead([[40, WIRE_H, 0], [20, WIRE_H, 0], [14, WIRE_H, 4]]));
      return g;
    },
    chip: c => {
      const g = dip(40, 76, -10, [-40, -20, 0, 20]);
      for (const z of [-40, -20, 0, 20]) g.add(lead([[-50, WIRE_H, z], [-22, WIRE_H, z]]), lead([[50, WIRE_H, z], [22, WIRE_H, z]]));
      if (c.val) g.add(flatText(c.val, 7, '#e9e9e9', 0, 12.1, -10, -Math.PI / 2));
      return g;
    },
    block: c => {
      const g = new THREE.Group();
      g.add(lead([[-40, WIRE_H, 0], [-24, WIRE_H, 0]]), lead([[40, WIRE_H, 0], [24, WIRE_H, 0]]));
      g.add(box(54, 2.4, 30, mat('#1f7a4a'), 0, 4, 0), box(16, 3, 12, BLACK, 4, 6.7, 0), box(6, 4, 6, METAL, -16, 7.2, 0));
      if (c.val) g.add(flatText(c.val, 7, '#ffffff', 0, 5.3, 10));
      return g;
    },
    bat: () => {
      const g = new THREE.Group();
      g.add(lead([[-40, WIRE_H, 0], [-20, WIRE_H, 0]]), lead([[40, WIRE_H, 0], [20, WIRE_H, 0]]));
      g.add(box(36, 22, 26, mat('#1d1d1f'), 0, 11, 0), box(36, 10, 26.4, mat('#d5a427', { metalness: 0.3 }), 0, 17, 0));
      g.add(cylY(3, 3, METAL, -8, 23.5, 0), cylY(3, 3, METAL, 8, 23.5, 0));
      g.add(flatText('+', 9, '#b31313', -8, 22.4, 8), flatText('−', 9, '#111', 8, 22.4, 8));
      return g;
    },
    vdc: c => supply(c.val || 'DC', '#3d4552'),
    vac: c => supply('~ ' + (c.val || 'AC'), '#4a3d52'),
    idc: c => supply(c.val || 'I', '#3d5248'),
    gnd: () => post('GND', '#4b5563', [0, -20]),
    vcc: c => post(c.val || 'VCC', '#c62828', [0, 20]),
    sw: () => {
      const g = new THREE.Group();
      g.add(lead([[-40, WIRE_H, 0], [-10, WIRE_H, 0], [-10, 4, 0]]), lead([[40, WIRE_H, 0], [10, WIRE_H, 0], [10, 4, 0]]));
      g.add(box(30, 10, 16, BLACK, 0, 7, 0), cylY(5, 3, METAL, 0, 13.5, 0));
      const lever = cylY(1.8, 16, METAL, 3, 20, 0); lever.rotation.z = -0.45; g.add(lever);
      return g;
    },
    btn: () => {
      const g = new THREE.Group();
      g.add(lead([[-40, WIRE_H, 0], [-9, WIRE_H, 0], [-9, 3, 0]]), lead([[40, WIRE_H, 0], [9, WIRE_H, 0], [9, 3, 0]]));
      g.add(box(20, 6, 20, BLACK, 0, 5, 0), box(20.4, 1, 20.4, METAL, 0, 8.4, 0), cylY(5.5, 6, mat('#e53935'), 0, 11.5, 0));
      return g;
    },
    relay: () => {
      const g = new THREE.Group();
      g.add(lead([[-40, WIRE_H, 0], [-14, WIRE_H, 0], [-14, 4, 0]]), lead([[40, WIRE_H, 0], [14, WIRE_H, 0], [14, 4, 0]]));
      g.add(box(36, 26, 22, mat('#1e5bd8', { roughness: 0.3 }), 0, 15, 0));
      g.add(flatText('RELAY', 6, '#ffffff', 0, 28.2, 0));
      return g;
    },
    lamp: () => {
      const g = new THREE.Group(); g.add(radialLeads(5, 4));
      g.add(cylY(7, 10, METAL, 0, 8, 0));
      g.add(mesh(new THREE.SphereGeometry(12, 24, 18), mat('#fff6d6', { transparent: true, opacity: 0.5, roughness: 0.05, emissive: '#ffd770', emissiveIntensity: 0.35 }), 0, 24, 0));
      if (lights++ < 6) { const l = new THREE.PointLight('#ffd98a', 800, 90, 2); l.position.set(0, 24, 0); g.add(l); }
      return g;
    },
    motor: () => {
      const g = new THREE.Group(), y = 15;
      g.add(lead([[-40, WIRE_H, 0], [-22, WIRE_H, 0], [-22, 8, 0], [-17, 8, 0]]), lead([[40, WIRE_H, 0], [22, WIRE_H, 0], [22, 8, 0], [17, 8, 0]]));
      const body = cylY(13, 30, METAL, 0, y, 0); body.rotation.x = Math.PI / 2; g.add(body);
      const cap = cylY(13.2, 6, mat('#2d2d2d'), 0, y, 14); cap.rotation.x = Math.PI / 2; g.add(cap);
      const shaft = cylY(1.6, 14, METAL, 0, y, -21); shaft.rotation.x = Math.PI / 2; g.add(shaft);
      return g;
    },
    buz: () => {
      const g = new THREE.Group(); g.add(radialLeads(5, 4));
      g.add(cylY(12, 10, BLACK, 0, 9, 0), cylY(2.5, 0.6, mat('#555'), 0, 14.2, 0));
      return g;
    },
    vm: () => meter('V'),
    am: () => meter('A'),
    term: () => {
      const g = new THREE.Group();
      g.add(lead([[-20, WIRE_H, 0], [-6, WIRE_H, 0]]));
      g.add(box(12, 12, 14, mat('#1f8a4c'), 0, 6, 0), cylY(3.6, 2, METAL, 0, 12.6, 0), box(5.6, 0.6, 1, mat('#555'), 0, 13.7, 0));
      return g;
    },
  };
  function to92(pins) {
    const g = new THREE.Group();
    for (const [x, z] of pins) g.add(lead([[x, WIRE_H, z], [x * 0.2, WIRE_H, z * 0.2], [x * 0.2, 6, z * 0.2]], 0.8));
    const body = mesh(new THREE.CylinderGeometry(7, 7, 14, 24, 1, false, 0, Math.PI), BLACK, 0, 13, 0);
    body.rotation.y = Math.PI / 2; g.add(body);
    g.add(box(14, 14, 0.6, BLACK, 0, 13, 0.3));
    return g;
  }
  // Cuerpo de circuito integrado (DIP) con sus patitas a los costados.
  function dip(width, len, zc, pinZs) {
    const g = new THREE.Group();
    g.add(box(width, 8, len, BLACK, 0, 8, zc), cylY(3, 1, mat('#333'), 0, 12.1, zc - len / 2 + 5));
    for (const z of pinZs) g.add(box(3, 1.4, 2, METAL, -width / 2 - 1, 5, z), box(3, 1.4, 2, METAL, width / 2 + 1, 5, z));
    return g;
  }
  function supply(text, color) {
    const g = new THREE.Group();
    g.add(lead([[-40, WIRE_H, 0], [-22, WIRE_H, 0]]), lead([[40, WIRE_H, 0], [22, WIRE_H, 0]]));
    g.add(box(42, 20, 32, mat(color, { metalness: 0.3 }), 0, 10, 0));
    g.add(cylY(3.4, 4, mat('#d32f2f'), -12, 21, 10), cylY(3.4, 4, BLACK, 12, 21, 10));
    g.add(flatText(text, 7, '#ffffff', 0, 20.2, -6));
    return g;
  }
  function post(text, color, pin) {
    const g = new THREE.Group();
    g.add(lead([[pin[0], WIRE_H, pin[1]], [0, WIRE_H, 0]]));
    g.add(cylY(5, 3, METAL, 0, 1.5, 0), cylY(1.6, 14, METAL, 0, 8, 0));
    const s = sprite(text, 9, '#ffffff', color); s.position.set(0, 22, 0); g.add(s);
    return g;
  }
  function meter(letter) {
    const g = new THREE.Group();
    g.add(lead([[-40, WIRE_H, 0], [-17, WIRE_H, 0], [-17, 4, 0]]), lead([[40, WIRE_H, 0], [17, WIRE_H, 0], [17, 4, 0]]));
    g.add(box(34, 10, 44, mat('#f6c21c'), 0, 6, 0), box(26, 1, 14, mat('#2f3b2f'), 0, 11.2, -10));
    g.add(flatText(letter, 9, '#bff5a8', 0, 11.9, -10), cylY(6, 2, BLACK, 0, 12, 10));
    return g;
  }

  // Placa
  const items = [];
  for (const c of doc.comps) items.push(bboxOf(c));
  for (const w of doc.wires) for (const p of w.pts) items.push([p[0], p[1], p[0], p[1]]);
  let b = items.reduce((a, q) => [Math.min(a[0], q[0]), Math.min(a[1], q[1]), Math.max(a[2], q[2]), Math.max(a[3], q[3])], [Infinity, Infinity, -Infinity, -Infinity]);
  if (!isFinite(b[0])) b = [-120, -80, 120, 80];
  const pad = 50, bw = b[2] - b[0] + pad * 2, bd = b[3] - b[1] + pad * 2, cx = (b[0] + b[2]) / 2, cz = (b[1] + b[3]) / 2;
  const board = box(bw, 4, bd, mat(opts.board || '#1f6b45', { roughness: 0.8 }), cx, -2, cz);
  board.castShadow = false; scene.add(board);
  const holes = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.1, 1.1, 0.4, 8), mat('#d2b36a', { metalness: 0.6 }), Math.min(4000, Math.ceil(bw / 20) * Math.ceil(bd / 20)));
  let hi = 0; const m4 = new THREE.Matrix4();
  for (let x = snap(b[0] - pad + 10); x < b[2] + pad - 5 && hi < holes.count; x += 20)
    for (let z = snap(b[1] - pad + 10); z < b[3] + pad - 5 && hi < holes.count; z += 20) { m4.makeTranslation(x, 0.2, z); holes.setMatrixAt(hi++, m4); }
  holes.count = hi; scene.add(holes);

  // Cables
  const labelSprites = [];
  for (const w of doc.wires) {
    const col = w.col || '#3a3a3a';
    const wm = mat(col, { roughness: 0.4 });
    const pts = w.pts.map(p => new THREE.Vector3(p[0], WIRE_H, p[1]));
    for (let i = 0; i < pts.length - 1; i++) scene.add(rod(pts[i].toArray(), pts[i + 1].toArray(), 1.8, wm));
    for (const p of pts) scene.add(mesh(new THREE.SphereGeometry(1.8, 10, 8), wm, p.x, p.y, p.z));
  }
  for (const p of junctions()) scene.add(mesh(new THREE.SphereGeometry(3, 12, 10), METAL, p[0], WIRE_H, p[1]));

  // Componentes
  for (const c of doc.comps) {
    if (c.t === 'text') {
      const lines = textLines(c);
      lines.forEach((ln, i) => {
        if (!ln.trim()) return;
        const h = (c.size || 16) * 0.9, z = c.y + (i - (lines.length - 1) / 2) * h * 1.3;
        scene.add(flatText(ln, h, '#ffffff', c.x, 0.3, z));
      });
      continue;
    }
    const make = MODELS[c.t];
    if (!make) continue;
    const g = make(c);
    g.position.set(c.x, 0, c.y);
    g.rotation.y = -(c.r || 0) * Math.PI / 2;
    if (c.f) g.scale.x = -1;
    scene.add(g);
    const name = c.sr && c.ref ? c.ref + (c.sv && c.val && !DEF[c.t].inner ? ' · ' + c.val : '') : (c.sv && c.val && !DEF[c.t].inner ? c.val : '');
    if (name && c.t !== 'gnd' && c.t !== 'vcc') {
      const bb = new THREE.Box3().setFromObject(g);
      const s = sprite(name, 9, '#111', 'rgba(255,255,255,0.88)');
      s.position.set(c.x, bb.max.y + 10, c.y);
      scene.add(s); labelSprites.push(s);
    }
  }

  // Luces
  scene.add(new THREE.HemisphereLight('#ffffff', '#40504a', 1.1));
  const sun = new THREE.DirectionalLight('#ffffff', 2.2);
  const span = Math.max(bw, bd);
  sun.position.set(cx - span * 0.4, span * 0.9, cz - span * 0.25);
  sun.target.position.set(cx, 0, cz);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -span * 0.7, right: span * 0.7, top: span * 0.7, bottom: -span * 0.7, near: 1, far: span * 3 });
  sun.shadow.bias = -0.0005;
  scene.add(sun, sun.target);

  return { scene, labelSprites, center: [cx, cz], size: [bw, bd] };
}

/* ---------- Ventana de la vista 3D ---------- */

let v3d = null;

async function open3D() {
  const ov = $('#v3d');
  ov.hidden = false; document.body.classList.add('v3d-open');
  const msg = $('#v3dMsg');
  msg.textContent = t('v3dLoad'); msg.hidden = false;
  try {
    const THREE = await import(THREE_URL);
    const { OrbitControls } = await import(ORBIT_URL);
    if (ov.hidden) return;
    close3DScene();
    const host = $('#v3dCanvas');
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    host.appendChild(renderer.domElement);
    const dark = document.documentElement.dataset.theme === 'dark';
    const built = buildScene(THREE, doc);
    built.scene.background = new THREE.Color(dark ? '#14171c' : '#e9edf2');
    const camera = new THREE.PerspectiveCamera(40, 1, 1, 20000);
    const [cx, cz] = built.center, span = Math.max(built.size[0], built.size[1] * 1.2);
    camera.position.set(cx + span * 0.25, span * 0.85, cz + span * 0.95);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(cx, 0, cz);
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.minDistance = 40; controls.maxDistance = span * 4;
    controls.update();
    const resize = () => {
      const w = host.clientWidth, h = host.clientHeight;
      renderer.setSize(w, h, false); camera.aspect = w / Math.max(1, h); camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize); ro.observe(host); resize();
    let raf = 0;
    const loop = () => { raf = requestAnimationFrame(loop); controls.update(); renderer.render(built.scene, camera); };
    loop();
    v3d = { renderer, controls, ro, stop: () => cancelAnimationFrame(raf), built, camera, home: camera.position.clone() };
    $('#v3dNames').classList.toggle('on', true);
    msg.hidden = true;
  } catch (err) {
    msg.textContent = t('v3dFail');
    const det = document.createElement('small');
    det.className = 'det'; det.textContent = String(err && err.message || err).slice(0, 160);
    msg.appendChild(document.createElement('br')); msg.appendChild(det);
    msg.hidden = false;
  }
}
function close3DScene() {
  if (!v3d) return;
  v3d.stop(); v3d.ro.disconnect(); v3d.controls.dispose();
  v3d.built.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
  v3d.renderer.dispose(); v3d.renderer.domElement.remove();
  v3d = null;
}
function close3D() { close3DScene(); $('#v3d').hidden = true; document.body.classList.remove('v3d-open'); }

$('#btn3d').addEventListener('click', open3D);
$('#v3dClose').addEventListener('click', close3D);
$('#v3dHome').addEventListener('click', () => {
  if (!v3d) return;
  v3d.camera.position.copy(v3d.home); v3d.controls.target.set(v3d.built.center[0], 0, v3d.built.center[1]); v3d.controls.update();
});
$('#v3dNames').addEventListener('click', e => {
  if (!v3d) return;
  const on = !e.currentTarget.classList.contains('on');
  e.currentTarget.classList.toggle('on', on);
  for (const s of v3d.built.labelSprites) s.visible = on;
});
$('#v3dPng').addEventListener('click', () => {
  if (!v3d) return;
  v3d.renderer.render(v3d.built.scene, v3d.camera);
  v3d.renderer.domElement.toBlob(b => { if (b) download(b, fileBase() + ' - 3D.png'); }, 'image/png');
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#v3d').hidden) { e.stopImmediatePropagation(); close3D(); } }, true);
