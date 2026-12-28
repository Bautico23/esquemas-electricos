'use strict';
/*
 * Símbolos de los componentes.
 * Coordenadas locales en píxeles. La cuadrícula es de 20, así que todas
 * las patitas caen sobre la cuadrícula aunque el componente se rote.
 */

// Contra-rotación para que los textos dentro de un símbolo queden derechos.
let CT = '';
// Igual que CT pero deja el texto a lo largo del símbolo (nunca de cabeza).
let CTB = '';

const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const L = (a, b, c, d) => `<line x1="${a}" y1="${b}" x2="${c}" y2="${d}"/>`;
const P = (d, f) => `<path d="${d}"${f ? ' class="f"' : ''}/>`;
const CI = (x, y, r, f) => `<circle cx="${x}" cy="${y}" r="${r}"${f ? ' class="f"' : ''}/>`;
const RC = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}"/>`;
const TX = (x, y, s, size = 14, wt = 600) =>
  `<text transform="translate(${x} ${y}) ${CT}" font-size="${size}" font-weight="${wt}" text-anchor="middle" dy="0.35em">${esc(s)}</text>`;

const TXB = (x, y, s, size = 11, wt = 600) =>
  `<text transform="translate(${x} ${y}) ${CTB}" font-size="${size}" font-weight="${wt}" text-anchor="middle" dy="0.35em">${esc(s)}</text>`;

// Flecha: línea con punta rellena en (x2, y2).
function AR(x1, y1, x2, y2, h = 7) {
  const a = Math.atan2(y2 - y1, x2 - x1), k = 0.42, r = n => Math.round(n * 10) / 10;
  const p1 = [x2 - h * Math.cos(a - k), y2 - h * Math.sin(a - k)];
  const p2 = [x2 - h * Math.cos(a + k), y2 - h * Math.sin(a + k)];
  return L(x1, y1, r(x2 - h * 0.6 * Math.cos(a)), r(y2 - h * 0.6 * Math.sin(a))) +
    P(`M${x2} ${y2}L${r(p1[0])} ${r(p1[1])}L${r(p2[0])} ${r(p2[1])}Z`, 1);
}

const H2 = [[-40, 0, '1'], [40, 0, '2']];
const ARCS4 = (sweep, horiz) => horiz
  ? `a7.5 7.5 0 0 ${sweep} 15 0`.repeat(4)
  : `a7.5 7.5 0 0 ${sweep} 0 15`.repeat(4);

const resBody = st => st === 'ansi'
  ? L(-40, 0, -24, 0) + P('M-24 0L-20 -8L-12 8L-4 -8L4 8L12 -8L20 8L24 0') + L(24, 0, 40, 0)
  : L(-40, 0, -20, 0) + RC(-20, -8, 40, 16) + L(20, 0, 40, 0);

const diodeBody = () => L(-40, 0, -12, 0) + P('M-12 -12L12 0L-12 12Z', 1) + L(12, 0, 40, 0);
const meter = s => L(-40, 0, -18, 0) + CI(0, 0, 18) + TX(0, 0, s, 16) + L(18, 0, 40, 0);

const CATS = [
  ['pas', 'Pasivos'],
  ['semi', 'Semiconductores'],
  ['src', 'Fuentes y alimentación'],
  ['out', 'Interruptores y cargas'],
  ['oth', 'Medición y otros'],
];

/*
 * n: nombre · cat: categoría · pre: prefijo del nombre (R1, C2…) · val: valor inicial
 * pins: [x, y, nombre] · bb: caja [x1, y1, x2, y2] · lab: dónde va la etiqueta
 * inner: el valor se dibuja dentro del símbolo · sug: valores sugeridos
 */
const DEF = {
  res: {
    n: 'Resistencia', cat: 'pas', pre: 'R', val: '1 kΩ', pins: H2, bb: [-40, -10, 40, 10], lab: [0, -14],
    sug: ['100 Ω', '220 Ω', '330 Ω', '470 Ω', '1 kΩ', '2,2 kΩ', '4,7 kΩ', '10 kΩ', '47 kΩ', '100 kΩ', '1 MΩ'],
    draw: (c, st) => resBody(st),
  },
  pot: {
    n: 'Potenciómetro', cat: 'pas', pre: 'RV', val: '10 kΩ', pins: [[-40, 0, '1'], [40, 0, '3'], [0, -40, 'cursor']],
    bb: [-40, -40, 40, 10], lab: [0, 14], sug: ['1 kΩ', '10 kΩ', '50 kΩ', '100 kΩ'],
    draw: (c, st) => resBody(st) + L(0, -40, 0, -21) + P('M-6 -21L0 -10L6 -21Z', 1),
  },
  ldr: {
    n: 'Fotorresistencia (LDR)', cat: 'pas', pre: 'R', val: 'LDR', pins: H2, bb: [-40, -30, 40, 10], lab: [0, 14],
    draw: (c, st) => resBody(st) + AR(-28, -30, -14, -14) + AR(-12, -30, 2, -14),
  },
  ntc: {
    n: 'Termistor', cat: 'pas', pre: 'TH', val: 'NTC 10 kΩ', pins: H2, bb: [-40, -18, 40, 18], lab: [0, -22],
    draw: (c, st) => resBody(st) + L(-24, 16, 18, -16) + L(18, -16, 28, -16),
  },
  cap: {
    n: 'Capacitor', cat: 'pas', pre: 'C', val: '100 nF', pins: H2, bb: [-40, -16, 40, 16], lab: [0, -20],
    sug: ['10 pF', '100 pF', '1 nF', '10 nF', '100 nF', '1 µF'],
    draw: () => L(-40, 0, -5, 0) + L(-5, -16, -5, 16) + L(5, -16, 5, 16) + L(5, 0, 40, 0),
  },
  ecap: {
    n: 'Capacitor electrolítico', cat: 'pas', pre: 'C', val: '100 µF', pins: [[-40, 0, '+'], [40, 0, '−']],
    bb: [-40, -16, 40, 16], lab: [0, -20], sug: ['1 µF', '10 µF', '47 µF', '100 µF', '470 µF', '1000 µF'],
    draw: () => L(-40, 0, -5, 0) + L(-5, -16, -5, 16) + P('M11 -16Q3 0 11 16') + L(7, 0, 40, 0) +
      L(-18, -12, -11, -12) + L(-14.5, -15.5, -14.5, -8.5),
  },
  ind: {
    n: 'Inductor (bobina)', cat: 'pas', pre: 'L', val: '10 mH', pins: H2, bb: [-40, -9, 40, 4], lab: [0, -14],
    draw: () => L(-40, 0, -30, 0) + P('M-30 0' + ARCS4(1, true)) + L(30, 0, 40, 0),
  },
  fuse: {
    n: 'Fusible', cat: 'pas', pre: 'F', val: '1 A', pins: H2, bb: [-40, -8, 40, 8], lab: [0, -12],
    draw: () => L(-40, 0, 40, 0) + RC(-20, -7, 40, 14),
  },
  xfmr: {
    n: 'Transformador', cat: 'pas', pre: 'T', val: '220 V / 12 V',
    pins: [[-40, -40, '1'], [-40, 40, '2'], [40, -40, '3'], [40, 40, '4']], bb: [-40, -40, 40, 40], lab: [0, -48],
    draw: () => L(-40, -40, -18, -40) + L(-18, -40, -18, -30) + P('M-18 -30' + ARCS4(1, false)) +
      L(-18, 30, -18, 40) + L(-18, 40, -40, 40) +
      L(40, -40, 18, -40) + L(18, -40, 18, -30) + P('M18 -30' + ARCS4(0, false)) +
      L(18, 30, 18, 40) + L(18, 40, 40, 40) + L(-4, -30, -4, 30) + L(4, -30, 4, 30),
  },

  diode: {
    n: 'Diodo', cat: 'semi', pre: 'D', val: '1N4007', pins: [[-40, 0, 'A'], [40, 0, 'K']],
    bb: [-40, -12, 40, 12], lab: [0, -18], sug: ['1N4007', '1N4148', '1N5819'],
    draw: () => diodeBody() + L(12, -12, 12, 12),
  },
  led: {
    n: 'LED', cat: 'semi', pre: 'LED', val: 'Rojo', pins: [[-40, 0, 'A'], [40, 0, 'K']],
    bb: [-40, -28, 40, 12], lab: [0, -35], sug: ['Rojo', 'Verde', 'Azul', 'Amarillo', 'Blanco'],
    draw: () => diodeBody() + L(12, -12, 12, 12) + AR(-2, -12, 10, -26) + AR(7, -8, 19, -22),
  },
  zener: {
    n: 'Diodo Zener', cat: 'semi', pre: 'D', val: '5,1 V', pins: [[-40, 0, 'A'], [40, 0, 'K']],
    bb: [-40, -16, 40, 16], lab: [0, -20],
    draw: () => diodeBody() + P('M6 -16L12 -12L12 12L18 16'),
  },
  npn: {
    n: 'Transistor NPN', cat: 'semi', pre: 'Q', val: 'BC547', pins: [[-40, 0, 'B'], [20, -40, 'C'], [20, 40, 'E']],
    bb: [-40, -40, 31, 40], lab: [36, 0], sug: ['BC547', 'BC337', '2N2222', 'TIP120'],
    draw: () => CI(5, 0, 26) + L(-40, 0, -10, 0) + L(-10, -16, -10, 16) + L(-10, -8, 20, -26) + L(20, -26, 20, -40) +
      AR(-10, 8, 20, 26) + L(20, 26, 20, 40),
  },
  pnp: {
    n: 'Transistor PNP', cat: 'semi', pre: 'Q', val: 'BC557', pins: [[-40, 0, 'B'], [20, -40, 'E'], [20, 40, 'C']],
    bb: [-40, -40, 31, 40], lab: [36, 0], sug: ['BC557', 'BC327', '2N2907'],
    draw: () => CI(5, 0, 26) + L(-40, 0, -10, 0) + L(-10, -16, -10, 16) + L(20, -26, 20, -40) +
      AR(20, -26, -9, -8.6) + L(-10, 8, 20, 26) + L(20, 26, 20, 40),
  },
  nmos: {
    n: 'MOSFET canal N', cat: 'semi', pre: 'Q', val: 'IRFZ44N', pins: [[-40, 0, 'G'], [20, -40, 'D'], [20, 40, 'S']],
    bb: [-40, -40, 31, 40], lab: [36, 0],
    draw: () => CI(5, 0, 26) + L(-40, 0, -14, 0) + L(-14, -14, -14, 14) +
      L(-7, -18, -7, -8) + L(-7, -5, -7, 5) + L(-7, 8, -7, 18) +
      L(-7, -13, 20, -13) + L(20, -13, 20, -40) + L(-7, 13, 20, 13) + L(20, 13, 20, 40) +
      AR(20, 0, -6, 0) + L(20, 0, 20, 13),
  },
  opamp: {
    n: 'Amplificador operacional', cat: 'semi', pre: 'U', val: 'LM358', pins: [[-40, -20, '−'], [-40, 20, '+'], [40, 0, 'salida']],
    bb: [-40, -35, 40, 35], lab: [0, -40], sug: ['LM358', 'LM741', 'TL072'],
    draw: () => P('M-25 -35L25 0L-25 35Z') + L(-40, -20, -25, -20) + L(-40, 20, -25, 20) + L(25, 0, 40, 0) +
      L(-21, -20, -13, -20) + L(-21, 20, -13, 20) + L(-17, 16, -17, 24),
  },
  chip: {
    n: 'Circuito integrado (8 patitas)', cat: 'semi', pre: 'U', val: 'NE555', inner: true,
    pins: [[-50, -40, '1'], [-50, -20, '2'], [-50, 0, '3'], [-50, 20, '4'], [50, 20, '5'], [50, 0, '6'], [50, -20, '7'], [50, -40, '8']],
    bb: [-50, -55, 50, 35], lab: [0, -62], sug: ['NE555', 'LM358', 'ATtiny85'],
    draw: c => {
      let s = RC(-30, -55, 60, 90) + P('M-8 -55a8 8 0 0 0 16 0');
      [-40, -20, 0, 20].forEach((y, i) => {
        s += L(-50, y, -30, y) + L(30, y, 50, y) + TX(-22, y, String(i + 1), 9, 400) + TX(22, y, String(8 - i), 9, 400);
      });
      return s + TX(0, -10, c.val || '', 12);
    },
  },
  block: {
    n: 'Bloque genérico (sensor, módulo…)', cat: 'oth', pre: 'U', val: 'Sensor', inner: true, pins: H2,
    bb: [-40, -14, 40, 14], lab: [0, -18],
    draw: c => L(-40, 0, -26, 0) + RC(-26, -14, 52, 28) + L(26, 0, 40, 0) + TXB(0, 0, c.val || '', 11),
  },

  bat: {
    n: 'Pila / batería', cat: 'src', pre: 'B', val: '9 V', pins: [[-40, 0, '+'], [40, 0, '−']],
    bb: [-40, -16, 40, 16], lab: [0, -22], sug: ['1,5 V', '3 V', '4,5 V', '9 V', '12 V'],
    draw: () => L(-40, 0, -6, 0) + L(-6, -16, -6, 16) + '<line x1="6" y1="-8" x2="6" y2="8" style="stroke-width:4"/>' +
      L(6, 0, 40, 0) + L(-18, -13, -12, -13) + L(-15, -16, -15, -10),
  },
  vdc: {
    n: 'Fuente de tensión (CC)', cat: 'src', pre: 'V', val: '5 V', pins: [[-40, 0, '+'], [40, 0, '−']],
    bb: [-40, -20, 40, 20], lab: [0, -26],
    draw: () => L(-40, 0, -20, 0) + CI(0, 0, 20) + L(20, 0, 40, 0) + TX(-9, 0, '+', 14) + TX(9, 0, '−', 14),
  },
  vac: {
    n: 'Fuente de tensión alterna (CA)', cat: 'src', pre: 'V', val: '220 V 50 Hz', pins: H2,
    bb: [-40, -20, 40, 20], lab: [0, -26],
    draw: () => L(-40, 0, -20, 0) + CI(0, 0, 20) + L(20, 0, 40, 0) + P('M-11 0q5.5 -11 11 0t11 0'),
  },
  idc: {
    n: 'Fuente de corriente', cat: 'src', pre: 'I', val: '10 mA', pins: H2,
    bb: [-40, -20, 40, 20], lab: [0, -26],
    draw: () => L(-40, 0, -20, 0) + CI(0, 0, 20) + L(20, 0, 40, 0) + AR(-11, 0, 11, 0),
  },
  gnd: {
    n: 'Tierra (GND)', cat: 'src', ref: 'GND', val: '', sr: false, sv: false, pins: [[0, -20, 'GND']],
    bb: [-15, -20, 15, 13], lab: [0, 18],
    draw: () => L(0, -20, 0, 0) + L(-15, 0, 15, 0) + L(-9, 6, 9, 6) + L(-3, 12, 3, 12),
  },
  vcc: {
    n: 'Alimentación (VCC)', cat: 'src', ref: 'VCC', val: '+5 V', sr: false, pins: [[0, 20, 'VCC']],
    bb: [-14, -2, 14, 20], lab: [0, -6], sug: ['+3,3 V', '+5 V', '+9 V', '+12 V'],
    draw: () => L(0, 20, 0, 0) + L(-14, 0, 14, 0),
  },

  sw: {
    n: 'Interruptor', cat: 'out', pre: 'S', val: '', pins: H2, bb: [-40, -18, 40, 4], lab: [0, -24],
    draw: c => L(-40, 0, -23, 0) + CI(-20, 0, 3) + (c._on ? L(-17, -1.5, 17, -1.5) : L(-17, -2, 18, -17)) + CI(20, 0, 3) + L(23, 0, 40, 0),
  },
  btn: {
    n: 'Pulsador', cat: 'out', pre: 'S', val: '', pins: H2, bb: [-40, -21, 40, 4], lab: [0, -26],
    draw: c => {
      const d = c._on ? 6 : 0;
      return L(-40, 0, -23, 0) + CI(-20, 0, 3) + CI(20, 0, 3) + L(23, 0, 40, 0) +
        L(-20, -9 + d, 20, -9 + d) + L(0, -9 + d, 0, -20 + d) + L(-7, -20 + d, 7, -20 + d);
    },
  },
  relay: {
    n: 'Bobina de relé', cat: 'out', pre: 'K', val: '5 V', pins: H2, bb: [-40, -12, 40, 12], lab: [0, -18],
    draw: () => L(-40, 0, -15, 0) + RC(-15, -12, 30, 24) + L(-15, 12, 15, -12) + L(15, 0, 40, 0),
  },
  lamp: {
    n: 'Lámpara', cat: 'out', pre: 'LA', val: '12 V', pins: H2, bb: [-40, -16, 40, 16], lab: [0, -22],
    draw: () => L(-40, 0, -16, 0) + CI(0, 0, 16) + L(-11.3, -11.3, 11.3, 11.3) + L(-11.3, 11.3, 11.3, -11.3) + L(16, 0, 40, 0),
  },
  motor: {
    n: 'Motor', cat: 'out', pre: 'M', val: '', pins: H2, bb: [-40, -20, 40, 20], lab: [0, -26],
    draw: () => L(-40, 0, -20, 0) + CI(0, 0, 20) + TX(0, 1, 'M', 17, 700) + L(20, 0, 40, 0),
  },
  buz: {
    n: 'Zumbador', cat: 'out', pre: 'BZ', val: '', pins: H2, bb: [-40, -22, 40, 2], lab: [0, -27],
    draw: () => L(-40, 0, -10, 0) + L(-10, 0, -10, -4) + L(40, 0, 10, 0) + L(10, 0, 10, -4) + P('M-18 -4A18 18 0 0 1 18 -4Z'),
  },

  vm: { n: 'Voltímetro', cat: 'oth', pre: 'VM', val: '', pins: H2, bb: [-40, -18, 40, 18], lab: [0, -24], draw: () => meter('V') },
  am: { n: 'Amperímetro', cat: 'oth', pre: 'AM', val: '', pins: H2, bb: [-40, -18, 40, 18], lab: [0, -24], draw: () => meter('A') },
  term: {
    n: 'Borne / conector', cat: 'oth', pre: 'J', val: '', pins: [[-20, 0, '1']], bb: [-20, -5, 5, 5], lab: [12, 0],
    draw: () => L(-20, 0, -5, 0) + CI(0, 0, 5),
  },
};

// Orden de la paleta (el texto se agrega aparte).
const PALETTE = Object.keys(DEF);
