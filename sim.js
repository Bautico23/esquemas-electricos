'use strict';
/*
 * Simulación de corriente continua.
 * Arma una red con los cables y los componentes, la resuelve por análisis
 * nodal y muestra la corriente moviéndose por los cables.
 * Es una simulación para aprender: los diodos y transistores usan modelos simples.
 */

const R_WIRE = 0.01, R_OPEN = 1e12, GMIN = 1e-7;
const SIM_LED = [
  [/roj|red|אדום/i, '#ff2b2b', 1.9], [/verd|green|ירוק/i, '#28e05a', 2.1], [/azul|blue|כחול/i, '#2f7bff', 3.0],
  [/amari|yellow|צהוב/i, '#ffd51f', 2.0], [/naran|orange|כתום/i, '#ff8a1f', 2.0], [/blan|white|לבן/i, '#e9f1ff', 3.0],
  [/viol|purp|סגול/i, '#a35bff', 3.1],
];
const simLed = v => { const m = SIM_LED.find(([re]) => re.test(v || '')); return m ? { col: m[1], vf: m[2] } : { col: '#ff2b2b', vf: 1.9 }; };
const NOT_SIMULATED = new Set(['opamp', 'chip', 'block', 'xfmr', 'vac']);

// Número con prefijo: "4,7 kΩ" → 4700, "10 mA" → 0.01, "+5 V" → 5.
function siVal(s, fallback) {
  const m = /(-?\d+(?:[.,]\d+)?)\s*([pnuµmkKMG]?)/.exec(String(s || ''));
  if (!m) return fallback;
  const mult = { p: 1e-12, n: 1e-9, u: 1e-6, 'µ': 1e-6, m: 1e-3, k: 1e3, K: 1e3, M: 1e6, G: 1e9 }[m[2]] || 1;
  const v = parseFloat(m[1].replace(',', '.')) * mult;
  return isFinite(v) ? v : fallback;
}

function simBuild() {
  const nodes = new Map(), pts = [];
  const node = p => { const k = key(p); if (!nodes.has(k)) { nodes.set(k, pts.length); pts.push([p[0], p[1]]); } return nodes.get(k); };
  const els = [];
  for (const c of doc.comps) pinsOf(c).forEach(p => node(p));
  for (const w of doc.wires) w.pts.forEach(p => node(p));
  // Cada tramo de cable se parte donde lo toca otro punto y queda como una resistencia mínima.
  const pieces = [];
  for (const w of doc.wires) for (let i = 0; i < w.pts.length - 1; i++) {
    const a = w.pts[i], b = w.pts[i + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const on = pts.filter(p => !eq(p, a) && !eq(p, b) && onSeg(p, a, b))
      .map(p => [Math.hypot(p[0] - a[0], p[1] - a[1]) / (len || 1), p]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
    const chain = [a, ...on, b];
    for (let j = 0; j < chain.length - 1; j++) {
      const e = { k: 'R', a: node(chain[j]), b: node(chain[j + 1]), R: R_WIRE, wire: true, p: chain[j], q: chain[j + 1], col: w.col };
      els.push(e); pieces.push(e);
    }
  }
  let gnd = -1;
  for (const c of doc.comps) {
    if (c.t === 'text' || NOT_SIMULATED.has(c.t)) continue;
    const P = pinsOf(c).map(p => node(p)), st = sim.state, id = c.id;
    const R = (a, b, r, extra = {}) => els.push({ k: 'R', a, b, R: r, id, ...extra });
    switch (c.t) {
      case 'res': R(P[0], P[1], Math.max(0.1, siVal(c.val, 1000))); break;
      case 'ldr': R(P[0], P[1], Math.max(0.1, siVal(c.val, 10000))); break;
      case 'ntc': R(P[0], P[1], Math.max(0.1, siVal(c.val, 10000))); break;
      case 'pot': { const r = Math.max(1, siVal(c.val, 10000)); R(P[0], P[2], r / 2); R(P[2], P[1], r / 2); break; }
      case 'cap': case 'ecap': R(P[0], P[1], R_OPEN); break;
      case 'ind': R(P[0], P[1], 0.05); break;
      case 'fuse': R(P[0], P[1], st.blown.has(id) ? R_OPEN : 0.05, { fuse: siVal(c.val, 1) }); break;
      case 'lamp': R(P[0], P[1], 40); break;
      case 'motor': R(P[0], P[1], 15); break;
      case 'buz': R(P[0], P[1], 150); break;
      case 'relay': R(P[0], P[1], 70); break;
      case 'am': R(P[0], P[1], 0.01); break;
      case 'vm': R(P[0], P[1], 1e7); break;
      case 'sw': case 'btn': R(P[0], P[1], st.on.has(id) ? R_WIRE : R_OPEN); break;
      case 'bat': case 'vdc': els.push({ k: 'V', p: P[0], n: P[1], V: siVal(c.val, 9), Rs: 0.2, id }); break;
      case 'idc': els.push({ k: 'I', a: P[0], b: P[1], I: siVal(c.val, 0.01), id }); break;
      case 'gnd': gnd = gnd < 0 ? P[0] : gnd; els.push({ k: 'G', a: P[0], id }); break;
      case 'vcc': els.push({ k: 'VC', p: P[0], V: siVal(c.val, 5), Rs: 0.2, id }); break;
      case 'diode': els.push({ k: 'D', a: P[0], b: P[1], vf: 0.7, rs: 1, id }); break;
      case 'led': { const l = simLed(c.val); els.push({ k: 'D', a: P[0], b: P[1], vf: l.vf, rs: 8, id, led: l.col }); break; }
      case 'zener': els.push({ k: 'D', a: P[0], b: P[1], vf: 0.7, rs: 1, id }, { k: 'D', a: P[1], b: P[0], vf: Math.max(1, siVal(c.val, 5.1)), rs: 2, id }); break;
      case 'npn': els.push({ k: 'D', a: P[0], b: P[2], vf: 0.65, rs: 50, id, be: 1 }, { k: 'Q', a: P[1], b: P[2], ron: 2, id, ctl: 'be' }); break;
      case 'pnp': els.push({ k: 'D', a: P[1], b: P[0], vf: 0.65, rs: 50, id, be: 1 }, { k: 'Q', a: P[1], b: P[2], ron: 2, id, ctl: 'be' }); break;
      case 'nmos': els.push({ k: 'Q', a: P[1], b: P[2], ron: 0.1, id, g: P[0], s: P[2], vth: 2.5 }); break;
      default: break;
    }
  }
  return { pts, els, pieces, gnd };
}

// Resuelve G·v = i con eliminación de Gauss.
function gauss(A, b) {
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-18) continue;
    [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
    const ac = A[c];
    for (let r = c + 1; r < n; r++) {
      const f = A[r][c] / ac[c];
      if (!f) continue;
      const ar = A[r];
      for (let k = c; k < n; k++) ar[k] -= f * ac[k];
      b[r] -= f * b[c];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k];
    x[r] = Math.abs(A[r][r]) < 1e-18 ? 0 : s / A[r][r];
  }
  return x;
}

function simSolve() {
  const net = simBuild(), N = net.pts.length;
  if (!N) { sim.res = { V: [], net, cur: new Map() }; return; }
  // Nodo de referencia: la tierra si hay, si no el negativo de la primera fuente.
  let ref = net.gnd;
  if (ref < 0) { const v = net.els.find(e => e.k === 'V'); ref = v ? v.n : 0; }
  for (const e of net.els) if (e.k === 'D') e.on = false;
  let V = new Array(N).fill(0);
  for (let iter = 0; iter < 40; iter++) {
    const A = Array.from({ length: N }, () => new Float64Array(N)), b = new Float64Array(N);
    const G = (i, j, g) => { A[i][i] += g; A[j][j] += g; A[i][j] -= g; A[j][i] -= g; };
    const J = (i, j, cur) => { b[i] += cur; b[j] -= cur; }; // corriente que entra por i y sale por j
    for (let i = 0; i < N; i++) A[i][i] += GMIN;
    for (const e of net.els) {
      if (e.k === 'R') G(e.a, e.b, 1 / e.R);
      else if (e.k === 'V') { G(e.p, e.n, 1 / e.Rs); J(e.p, e.n, e.V / e.Rs); }
      else if (e.k === 'VC') { G(e.p, ref, 1 / e.Rs); J(e.p, ref, e.V / e.Rs); }
      else if (e.k === 'I') J(e.b, e.a, e.I);
      else if (e.k === 'D') { if (e.on) { G(e.a, e.b, 1 / e.rs); J(e.a, e.b, e.vf / e.rs); } else G(e.a, e.b, 1 / R_OPEN); }
      else if (e.k === 'Q') G(e.a, e.b, 1 / (e.closed ? e.ron : R_OPEN));
    }
    // Fijar el nodo de referencia en 0 V.
    for (let k = 0; k < N; k++) { A[ref][k] = 0; A[k][ref] = k === ref ? 1 : 0; }
    b[ref] = 0;
    V = gauss(A.map(r => Array.from(r)), Array.from(b));
    let changed = false;
    for (const e of net.els) {
      if (e.k === 'D') {
        const vd = V[e.a] - V[e.b], id = (vd - e.vf) / e.rs;
        if (!e.on && vd > e.vf + 1e-4) { e.on = true; changed = true; }
        else if (e.on && id < -1e-9) { e.on = false; changed = true; }
      } else if (e.k === 'Q') {
        let want;
        if (e.ctl === 'be') want = net.els.some(d => d.k === 'D' && d.be && d.id === e.id && d.on);
        else want = V[e.g] - V[e.s] > e.vth;
        if (want !== !!e.closed) { e.closed = want; changed = true; }
      }
    }
    if (!changed) break;
  }
  // Corriente por cada componente (positiva de la patita 1 a la 2).
  const cur = new Map(), add = (id, i) => cur.set(id, (cur.get(id) || 0) + i);
  for (const e of net.els) {
    if (!e.id) continue;
    if (e.k === 'R') add(e.id, (V[e.a] - V[e.b]) / e.R);
    else if (e.k === 'D') add(e.id, e.on ? (V[e.a] - V[e.b] - e.vf) / e.rs : 0);
    else if (e.k === 'Q') { if (!cur.has(e.id + ':ce')) cur.set(e.id + ':ce', (V[e.a] - V[e.b]) / (e.closed ? e.ron : R_OPEN)); }
    else if (e.k === 'V') add(e.id, (V[e.p] - V[e.n] - e.V) / e.Rs);
    else if (e.k === 'VC') add(e.id, (V[e.p] - e.V) / e.Rs);
    else if (e.k === 'I') add(e.id, e.I);
  }
  // Un fusible pasado de corriente se quema y se vuelve a resolver.
  let blew = false;
  for (const e of net.els) if (e.fuse && !sim.state.blown.has(e.id) && Math.abs((V[e.a] - V[e.b]) / e.R) > e.fuse) { sim.state.blown.add(e.id); blew = true; }
  if (blew) { simSolve(); return; }
  sim.res = { V, net, cur, ref };
}

/* ---------- Dibujo de la simulación ---------- */

const fmtV = v => (Math.abs(v) < 0.005 ? '0' : v.toFixed(Math.abs(v) < 10 ? 2 : 1)).replace('.', LANG === 'en' ? '.' : ',') + ' V';
function fmtI(i) {
  const a = Math.abs(i);
  const s = a >= 1 ? i.toFixed(2) + ' A' : a >= 1e-3 ? (i * 1e3).toFixed(a >= 0.1 ? 0 : 1) + ' mA' : a >= 1e-6 ? (i * 1e6).toFixed(0) + ' µA' : '0 mA';
  return LANG === 'en' ? s : s.replace('.', ',');
}
function compV(c) {
  const r = sim.res, P = pinsOf(c).map(p => r.net.pts.findIndex(q => eq(q, p)));
  if (P.length < 2 || P.some(i => i < 0)) return null;
  return r.V[P[0]] - r.V[P[1]];
}

function simLayer() {
  const r = sim.res;
  if (!r || !r.net) return '';
  let s = '';
  for (const e of r.net.pieces) {
    const i = (r.V[e.a] - r.V[e.b]) / e.R, a = Math.abs(i);
    if (a < 2e-5) continue;
    const [p, q] = i > 0 ? [e.p, e.q] : [e.q, e.p];
    const dur = clampN(1.1 - 0.28 * Math.log10(a / 1e-3), 0.25, 2.2).toFixed(2);
    const op = clampN(0.45 + 0.18 * Math.log10(a / 1e-4), 0.45, 1).toFixed(2);
    s += `<line class="flow" x1="${p[0]}" y1="${p[1]}" x2="${q[0]}" y2="${q[1]}" style="animation-duration:${dur}s;opacity:${op}"/>`;
  }
  for (const c of doc.comps) {
    const i = Math.abs(r.cur.get(c.id) || 0);
    if (c.t === 'led' && i > 2e-4) {
      const k = clampN(0.35 + Math.log10(i / 2e-4) * 0.35, 0.35, 1).toFixed(2);
      s += `<circle class="glow" cx="${c.x}" cy="${c.y}" r="26" fill="${simLed(c.val).col}" style="opacity:${k}"/>`;
    } else if (c.t === 'lamp' && i > 0.01) {
      s += `<circle class="glow" cx="${c.x}" cy="${c.y}" r="30" fill="#ffd54a" style="opacity:${clampN(i / 0.25, 0.35, 1).toFixed(2)}"/>`;
    } else if (c.t === 'motor' && i > 0.01) {
      s += `<g transform="translate(${c.x} ${c.y})"><g class="spin"><path class="spinarc" d="M-26 0A26 26 0 0 1 18.4 -18.4"/><path class="spinhead" d="M18.4 -18.4l-8 -1.5l4.8 6.6z"/></g></g>`;
    } else if (c.t === 'buz' && i > 2e-3) {
      s += `<g class="beep" transform="translate(${c.x} ${c.y - 24})"><path d="M-20 -6q-6 6 0 12M20 -6q6 6 0 12M-27 -10q-9 10 0 20M27 -10q9 10 0 20"/></g>`;
    }
    if (c.t === 'fuse' && sim.state.blown.has(c.id)) s += `<g class="blown" transform="translate(${c.x} ${c.y})"><path d="M-9 -9L9 9M9 -9L-9 9"/></g>`;
    if (c.t === 'vm' || c.t === 'am') {
      const txt = c.t === 'vm' ? fmtV(compV(c) || 0) : fmtI(r.cur.get(c.id) || 0);
      const b = bboxOf(c), y = b[3] + 16;
      s += `<g class="reading"><rect x="${c.x - 34}" y="${y - 11}" width="68" height="22" rx="6"/><text x="${c.x}" y="${y}" text-anchor="middle" dy="0.35em">${esc(txt)}</text></g>`;
    }
  }
  return s;
}

function simDraw() { $('#simg').innerHTML = sim ? simLayer() : ''; }

function startSim() {
  if (draw) finishWire();
  if (placing) stopPlacing();
  sim = { state: { on: new Set(), blown: new Set() }, res: null };
  document.body.classList.add('simulating');
  $('#btnSim').classList.add('on');
  simSolve(); simDraw(); updProps(); req();
}
function stopSim() {
  sim = null;
  document.body.classList.remove('simulating');
  $('#btnSim').classList.remove('on');
  simDraw(); updProps(); req();
}
function simToggle(c, val) {
  const on = sim.state.on;
  const next = val === undefined ? !on.has(c.id) : val;
  if (next) on.add(c.id); else on.delete(c.id);
  simSolve(); simDraw(); updProps(); req();
}
function simResetFuses() { sim.state.blown.clear(); simSolve(); simDraw(); updProps(); req(); }

function simProps(c) {
  if (!c || c.t === 'text') return `<div class="ptitle">${t('sim')}</div><p class="muted">${t('simInfo')}</p>`;
  let h = `<div class="ptitle">${iconSvg(c.t)}<span>${esc(c.ref || compName(c.t))}</span></div>`;
  if (NOT_SIMULATED.has(c.t)) return h + `<p class="muted">${t('simNot')}</p>`;
  if (c.t === 'sw') h += `<div class="row"><button class="btn primary" data-act="simsw">${sim.state.on.has(c.id) ? t('simOpen') : t('simClose')}</button></div>`;
  if (c.t === 'btn') h += `<p class="muted">${t('simHold')}</p>`;
  if (c.t === 'fuse' && sim.state.blown.has(c.id)) h += `<p><b>${t('simBlown')}</b></p><div class="row"><button class="btn" data-act="simfuse">${t('simFuse')}</button></div>`;
  const v = compV(c);
  const i = ['npn', 'pnp', 'nmos'].includes(c.t) ? sim.res.cur.get(c.id + ':ce') : sim.res.cur.get(c.id);
  if (v !== null && c.t !== 'gnd' && c.t !== 'vcc' && c.t !== 'term') h += `<p class="reading-row"><span>${t('simVolt')}</span><b>${fmtV(v)}</b></p>`;
  if (i !== undefined) h += `<p class="reading-row"><span>${t('simCur')}</span><b>${fmtI(Math.abs(i))}</b></p>`;
  if (c.t === 'vcc' || c.t === 'term') {
    const idx = sim.res.net.pts.findIndex(q => eq(q, pinsOf(c)[0]));
    if (idx >= 0) h += `<p class="reading-row"><span>${t('simVolt')}</span><b>${fmtV(sim.res.V[idx])}</b></p>`;
  }
  return h;
}

$('#btnSim').addEventListener('click', () => (sim ? stopSim() : startSim()));
