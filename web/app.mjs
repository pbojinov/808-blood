const $ = id => document.getElementById(id);
const SVG_NS = 'http://www.w3.org/2000/svg';

const VOICES = [
  ['kick', 'Bass drum'], ['snare', 'Snare'], ['clap', 'Hand clap'], ['closed-hat', 'Closed hi-hat'], ['open-hat', 'Open hi-hat'],
  ['low-tom', 'Low tom'], ['mid-tom', 'Mid tom'], ['high-tom', 'High tom'], ['low-conga', 'Low conga'], ['mid-conga', 'Mid conga'],
  ['high-conga', 'High conga'], ['rim', 'Rim shot'], ['clave', 'Claves'], ['maraca', 'Maracas'], ['cowbell', 'Cowbell'], ['cymbal', 'Cymbal'],
];

const VOICE_CODES = ['BD', 'SD', 'CP', 'CH', 'OH', 'LT', 'MT', 'HT', 'LC', 'MC', 'HC', 'RS', 'CL', 'MA', 'CB', 'CY', 'ACC'];
const VOICE_KEYS = ['Q', 'W', 'E', 'R', 'T', 'Y', 'A', 'S', 'D', 'F', 'G', 'H', 'Z', 'X', 'C', 'V', 'B'];
const VOICE_LABELS = [
  'Bass Drum', 'Snare Drum', 'Hand Clap', 'Closed Hi-Hat', 'Open Hi-Hat',
  'Low Tom', 'Mid Tom', 'High Tom', 'Low Conga', 'Mid Conga', 'High Conga',
  'Rim Shot', 'Claves', 'Maracas', 'Cowbell', 'Cymbal', 'Accent',
];
const VOICE_UPPER = VOICE_LABELS.map(s => s.toUpperCase());

const PRESETS = [
  {
    name: 'PRESET: CLASSIC 808',
    rows: [0x1111, 0x1010, 0x1010, 0x5555, 0x4040, 0, 0, 0, 0, 0, 0, 0x0080, 0, 0, 0, 0, 0x1111],
  },
  {
    name: 'PRESET: MIAMI BASS',
    rows: [0x2409, 0x1010, 0x1000, 0xBBBB, 0x4040, 0, 0x0080, 0, 0, 0, 0, 0, 0x0404, 0, 0x8248, 0x0001, 0x1409],
  },
  {
    name: 'PRESET: HOUSE 4X4',
    rows: [0x1111, 0x1010, 0x1010, 0xAAAA, 0x4444, 0, 0, 0, 0x0200, 0x0040, 0x0008, 0x8000, 0, 0x5555, 0, 0, 0x4444],
  },
  {
    name: 'PRESET: ELECTRO FUNK',
    rows: [0x4821, 0x1010, 0x1010, 0x5D5D, 0x0200, 0x8000, 0x4000, 0, 0, 0x0400, 0x0080, 0x0040, 0x2008, 0, 0x0820, 0, 0x1011],
  },
];

const SEG_MASKS = [0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F];

const makeBank = () => ({ rows: Array(17).fill(0), length: 16 });
const cloneBank = b => ({ rows: b.rows.slice(), length: b.length });
const initial = () => ({
  banks: Array.from({ length: 4 }, makeBank),
  bank: 0,
  bpm: 120,
  swing: 0,
  master: 75,
  accentLevel: 45,
  levels: VOICES.map((_, i) => (i === 0 ? 85 : 60)),
  pitch: VOICES.map(() => 0),
  muted: VOICES.map(() => false),
  solo: VOICES.map(() => false),
});

let state = initial();
const storageKey = '808-blood-v1';

function validate(data) {
  const bounded = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
  const array = (a, n, check) => Array.isArray(a) && a.length === n && a.every(check);
  if (
    !data ||
    !array(data.banks, 4, b => b && [4, 8, 12, 16].includes(b.length) && array(b.rows, 17, n => bounded(n, 0, 65535))) ||
    !bounded(data.bank, 0, 3) || !bounded(data.bpm, 40, 240) || !bounded(data.swing, 0, 75) || !bounded(data.master, 0, 100) ||
    !array(data.levels, 16, n => bounded(n, 0, 100)) || !array(data.pitch, 16, n => bounded(n, -12, 12)) ||
    !array(data.muted, 16, n => typeof n === 'boolean') || !array(data.solo, 16, n => typeof n === 'boolean')
  ) {
    throw Error('Invalid pattern file');
  }
  const accentLevel = bounded(data.accentLevel, 0, 100) ? data.accentLevel : 45;
  return { ...data, accentLevel };
}

try {
  const saved = localStorage.getItem(storageKey);
  if (saved) state = validate(JSON.parse(saved));
} catch {}

const persist = () => {
  try { localStorage.setItem(storageKey, JSON.stringify(state)); } catch {}
};

const bank = () => state.banks[state.bank];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const bankHasHits = b => {
  for (let i = 0; i < 16; i++) if (b.rows[i] !== 0) return true;
  return false;
};
const nextChainBank = () => {
  for (let off = 1; off <= 4; off++) {
    const cand = (state.bank + off) % 4;
    if (bankHasHits(state.banks[cand])) return cand;
  }
  return (state.bank + 1) % 4;
};

// Runtime & UI state
let engine = null;
let context = null;
let master = null;
let buffers = null;
let audioPromise = null;
let playing = false;
let starting = false;
let transportGeneration = 0;
let timer = 0;
let step = 0;
let nextTime = 0;
let playhead = -1;
let scheduled = [];
const activeNodes = new Set();
let hat = null;

let hardware = document.body.dataset.edition !== 'grid';
let selectedVoice = 0;
let chain = false;
let undoSnap = null;
let clipBank = null;
let presetIx = 0;
let tapLastMs = 0;
let tapIntervals = [];

// Live animation pulses (decayed via rAF, idle at 0 CPU when settled)
const voicePulse = new Float32Array(17);
const padPulse = new Float32Array(16);
let beatPulse = 0;
let tapPulse = 0;
let toastText = '';
let toastTimer = 0;
let lastAnimMs = 0;
let animHandle = 0;

// Cached live DOM refs for flicker-free updates during playback
let refs = {};

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

function hitBit(mask, j) {
  return engine ? engine.drum_hit(mask, j) : ((mask >>> j) & 1);
}

function toggleBit(mask, j) {
  return engine ? (engine.drum_toggle(mask, j) >>> 0) : ((mask ^ (1 << j)) >>> 0);
}

function gainCalc(level, accent) {
  const a = state.accentLevel / 100;
  return engine ? engine.drum_gain(level, accent, a) : (accent ? level * (1 + a) : level);
}

function stepInterval(bpm, swingRatio, cur) {
  if (engine) return engine.drum_interval(bpm, swingRatio, cur);
  const base = 15 / bpm;
  return cur % 2 === 0 ? base * (1 + swingRatio) : base * (1 - swingRatio);
}

function nextStepIdx(cur, len) {
  return engine ? engine.drum_next(cur, len) : ((cur + 1) % len);
}

function saveUndo() {
  undoSnap = { bank: state.bank, pattern: cloneBank(bank()) };
}

function setToast(msg) {
  toastText = msg;
  toastTimer = 1.6;
  wakeAnim();
  updateStatusUI();
}

function statusString() {
  if (!engine) return 'LOADING ENGINE…';
  if (toastTimer > 0 && toastText) return toastText;
  if (playing) return chain ? 'PLAYING · CHAIN' : 'PLAYING';
  return 'READY';
}

function updateStatusUI() {
  const st = $('status');
  const led = $('statusLed');
  if (st) st.textContent = statusString();
  if (led) {
    led.classList.toggle('playing', playing);
    led.classList.toggle('toast', !playing && toastTimer > 0);
    led.style.setProperty('--beat', beatPulse.toFixed(3));
  }
}

// ==================== 7-SEGMENT VFD SVG ====================
function append7SegDigit(svg, x, y, w, h, digit, blank, colors) {
  const mask = blank || digit < 0 || digit > 9 ? 0 : SEG_MASKS[digit];
  const scale = h / 28;
  const half = h * 0.5;
  const g = 2.0 * scale;
  const sk = 1.6 * scale;
  const skm = sk * 0.5;
  const segs = [
    [x + g + sk, y, x + w - g + sk, y],
    [x + w + sk, y + g, x + w + skm, y + half - g],
    [x + w + skm, y + half + g, x + w, y + h - g],
    [x + g, y + h, x + w - g, y + h],
    [x + skm, y + half + g, x, y + h - g],
    [x + sk, y + g, x + skm, y + half - g],
    [x + g + skm, y + half, x + w - g + skm, y + half],
  ];
  segs.forEach(([x1, y1, x2, y2], idx) => {
    const on = (mask & (1 << idx)) !== 0;
    if (on) {
      svg.append(svgEl('line', { x1, y1, x2, y2, stroke: colors.glow, 'stroke-width': (5.5 * scale).toFixed(2), 'stroke-linecap': 'round' }));
      svg.append(svgEl('line', { x1, y1, x2, y2, stroke: colors.lit, 'stroke-width': (2.5 * scale).toFixed(2), 'stroke-linecap': 'round' }));
    } else {
      svg.append(svgEl('line', { x1, y1, x2, y2, stroke: colors.dim, 'stroke-width': (2.0 * scale).toFixed(2), 'stroke-linecap': 'round' }));
    }
  });
}

function renderVfdFull(svg) {
  if (!svg) return;
  svg.replaceChildren();
  const bpm = Math.round(state.bpm);
  const d0 = Math.floor(bpm / 100) % 10;
  const d1 = Math.floor(bpm / 10) % 10;
  const d2 = bpm % 10;
  const gColors = {
    lit: beatPulse > 0.25 ? '#d0ffae' : '#a4ec74',
    glow: `rgba(123, 224, 76, ${(0.24 + beatPulse * 0.22).toFixed(2)})`,
    dim: 'rgba(24, 43, 31, 0.85)',
  };
  append7SegDigit(svg, 4, 4, 15, 28, d0, bpm < 100, gColors);
  append7SegDigit(svg, 27, 4, 15, 28, d1, bpm < 10, gColors);
  append7SegDigit(svg, 50, 4, 15, 28, d2, false, gColors);

  const beatIx = playing && playhead >= 0 && playhead < 16 ? Math.floor(playhead / 4) : 4;
  for (let b = 0; b < 4; b++) {
    const bx = 96 + b * 15;
    const activeB = playing && beatIx === b;
    if (activeB) {
      svg.append(svgEl('line', { x1: bx, y1: 18, x2: bx + 9, y2: 18, stroke: 'rgba(244, 93, 32, 0.42)', 'stroke-width': 9, 'stroke-linecap': 'round' }));
    }
    svg.append(svgEl('line', {
      x1: bx, y1: 18, x2: bx + 9, y2: 18,
      stroke: activeB ? (beatPulse > 0.35 ? '#ffe8a4' : '#f46a28') : 'rgba(28, 46, 34, 0.9)',
      'stroke-width': 4.5,
      'stroke-linecap': 'butt',
    }));
  }
  svg.append(svgEl('line', { x1: 176, y1: 4, x2: 176, y2: 32, stroke: 'rgba(40, 60, 46, 0.9)', 'stroke-width': 1.2 }));
  append7SegDigit(svg, 224, 4, 15, 28, state.bank + 1, false, {
    lit: '#f5b458',
    glow: 'rgba(240, 154, 56, 0.28)',
    dim: 'rgba(40, 33, 24, 0.85)',
  });
}

function renderVfdMini(svg) {
  if (!svg) return;
  svg.replaceChildren();
  const bpm = Math.round(state.bpm);
  const gColors = {
    lit: beatPulse > 0.25 ? '#d0ffae' : '#a4ec74',
    glow: `rgba(123, 224, 76, ${(0.24 + beatPulse * 0.2).toFixed(2)})`,
    dim: 'rgba(24, 43, 31, 0.85)',
  };
  append7SegDigit(svg, 2, 2, 9.5, 16, Math.floor(bpm / 100) % 10, bpm < 100, gColors);
  append7SegDigit(svg, 20, 2, 9.5, 16, Math.floor(bpm / 10) % 10, bpm < 10, gColors);
  append7SegDigit(svg, 38, 2, 9.5, 16, bpm % 10, false, gColors);
}

// ==================== FLUTED TR-808 ROTARY KNOBS ====================
function describeArc(cx, cy, r, a0, a1) {
  const x0 = cx + Math.cos(a0) * r;
  const y0 = cy + Math.sin(a0) * r;
  const x1 = cx + Math.cos(a1) * r;
  const y1 = cy + Math.sin(a1) * r;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

function paintKnobSVG(svg, dialPt, ratio, capHex, hero) {
  svg.replaceChildren();
  const half = dialPt * 0.5;
  const startA = -225 * (Math.PI / 180);
  const angle = (ratio * 270 - 225) * (Math.PI / 180);
  const sa = Math.sin(angle);
  const ca = Math.cos(angle);

  if (hero) {
    svg.append(svgEl('circle', { cx: half, cy: half, r: half - 4, fill: 'none', stroke: 'rgba(156,160,152,0.92)', 'stroke-width': 5 }));
    svg.append(svgEl('circle', { cx: half, cy: half, r: half - 6.8, fill: 'none', stroke: 'rgba(17,18,16,0.95)', 'stroke-width': 1.5 }));
    if (ratio > 0.01) {
      svg.append(svgEl('path', { d: describeArc(half, half, half - 8.8, startA, angle), fill: 'none', stroke: 'rgba(242,125,42,0.28)', 'stroke-width': 4.5, 'stroke-linecap': 'round' }));
      svg.append(svgEl('path', { d: describeArc(half, half, half - 8.8, startA, angle), fill: 'none', stroke: 'rgba(246,154,68,0.95)', 'stroke-width': 1.8, 'stroke-linecap': 'round' }));
    }
    for (let i = 0; i < 11; i++) {
      const a = (-225 + i * 27) * (Math.PI / 180);
      const sn = Math.sin(a), cs = Math.cos(a);
      const lit = i / 10 <= ratio + 0.01;
      svg.append(svgEl('line', {
        x1: half + cs * (half - 6.2), y1: half + sn * (half - 6.2),
        x2: half + cs * (half - 1.5), y2: half + sn * (half - 1.5),
        stroke: lit ? '#151613' : '#3b3d37', 'stroke-width': 1.6,
      }));
    }
    const br = half - 13;
    for (let k = 0; k < 16; k++) {
      const ka = k * (Math.PI / 8);
      const sn = Math.sin(ka), cs = Math.cos(ka);
      svg.append(svgEl('line', {
        x1: half + cs * (br - 3.5), y1: half + sn * (br - 3.5),
        x2: half + cs * br, y2: half + sn * br,
        stroke: 'rgba(75,78,71,0.48)', 'stroke-width': 1.5,
      }));
    }
    svg.append(svgEl('circle', { cx: half, cy: half, r: br - 4, fill: 'none', stroke: 'rgba(82,85,77,0.72)', 'stroke-width': 1.4 }));
    svg.append(svgEl('path', { d: describeArc(half, half, br - 6, -2.5, -0.6), fill: 'none', stroke: 'rgba(255,255,255,0.16)', 'stroke-width': 1.4 }));
    svg.append(svgEl('line', { x1: half + ca * 8, y1: half + sa * 8, x2: half + ca * (br - 1), y2: half + sa * (br - 1), stroke: '#f27024', 'stroke-width': 4, 'stroke-linecap': 'round' }));
    svg.append(svgEl('line', { x1: half + ca * 18, y1: half + sa * 18, x2: half + ca * (br - 1), y2: half + sa * (br - 1), stroke: '#ffe8c2', 'stroke-width': 2, 'stroke-linecap': 'round' }));
  } else {
    const r0 = half - 5.2, r1 = half - 1.8;
    if (ratio > 0.01) {
      svg.append(svgEl('path', { d: describeArc(half, half, half - 7.5, startA, angle), fill: 'none', stroke: capHex, 'stroke-opacity': 0.28, 'stroke-width': 4.5, 'stroke-linecap': 'round' }));
      svg.append(svgEl('path', { d: describeArc(half, half, half - 7.5, startA, angle), fill: 'none', stroke: capHex, 'stroke-opacity': 0.95, 'stroke-width': 1.8, 'stroke-linecap': 'round' }));
    }
    for (let i = 0; i < 11; i++) {
      const a = (-225 + i * 27) * (Math.PI / 180);
      const sn = Math.sin(a), cs = Math.cos(a);
      const lit = i / 10 <= ratio + 0.01;
      svg.append(svgEl('line', {
        x1: half + cs * r0, y1: half + sn * r0,
        x2: half + cs * r1, y2: half + sn * r1,
        stroke: lit ? '#ebe4ce' : '#5c5c52', 'stroke-width': 1.4,
      }));
    }
    const bodyR = half - 11;
    svg.append(svgEl('circle', { cx: half, cy: half, r: bodyR, fill: '#181a17', stroke: '#0d0e0c', 'stroke-width': 2.4 }));
    for (let k = 0; k < 12; k++) {
      const ka = k * (Math.PI / 6);
      const sn = Math.sin(ka), cs = Math.cos(ka);
      svg.append(svgEl('line', {
        x1: half + cs * (bodyR - 3.5), y1: half + sn * (bodyR - 3.5),
        x2: half + cs * (bodyR - 0.5), y2: half + sn * (bodyR - 0.5),
        stroke: 'rgba(82,84,76,0.48)', 'stroke-width': 1.4,
      }));
    }
    const capR = bodyR * 0.54;
    svg.append(svgEl('circle', { cx: half, cy: half, r: capR, fill: capHex, stroke: 'rgba(20,21,18,0.85)', 'stroke-width': 1.2 }));
    svg.append(svgEl('line', { x1: half + ca * 2.5, y1: half + sa * 2.5, x2: half + ca * (bodyR - 1), y2: half + sa * (bodyR - 1), stroke: '#14120e', 'stroke-width': 3, 'stroke-linecap': 'round' }));
    svg.append(svgEl('line', { x1: half + ca * (capR + 1), y1: half + sa * (capR + 1), x2: half + ca * (bodyR + 1.5), y2: half + sa * (bodyR + 1.5), stroke: '#fff1d6', 'stroke-width': 2.2, 'stroke-linecap': 'round' }));
  }
}

function makeKnob({ label, get, set, lo, hi, defVal, suffix, dialPt, colW, capHex, hero = false }) {
  const wrap = el('div', `knob-col${hero ? ' hero' : ''}`);
  wrap.style.width = `${colW}px`;
  const cap = el('span', 'hw-label', label);
  const dial = el('div', `knob-dial${hero ? ' hero' : ''}`);
  dial.style.width = `${dialPt}px`;
  dial.style.height = `${dialPt}px`;
  dial.tabIndex = 0;
  dial.setAttribute('role', 'slider');
  dial.setAttribute('aria-label', label);
  dial.setAttribute('aria-valuemin', String(lo));
  dial.setAttribute('aria-valuemax', String(hi));

  const svg = svgEl('svg', { width: dialPt, height: dialPt, viewBox: `0 0 ${dialPt} ${dialPt}` });
  dial.append(svg);
  const valOut = el('span', 'knob-val');

  const sync = () => {
    const v = Math.round(get());
    const ratio = (v - lo) / (hi - lo);
    dial.setAttribute('aria-valuenow', String(v));
    paintKnobSVG(svg, dialPt, ratio, capHex, hero);
    valOut.textContent = `${v}${suffix}`;
  };

  let dragging = false;
  let startX = 0, startY = 0, startV = 0;
  dial.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    dial.setPointerCapture(e.pointerId);
    dragging = true;
    startX = e.clientX;
    startY = e.clientY;
    startV = get();
  });
  dial.addEventListener('pointermove', e => {
    if (!dragging) return;
    const scale = e.shiftKey ? 420 : 140;
    const delta = ((e.clientX - startX) - (e.clientY - startY)) / scale;
    const next = Math.round(clamp(startV + delta * (hi - lo), lo, hi));
    if (next !== Math.round(get())) {
      set(next);
      sync();
    }
  });
  const endDrag = () => { dragging = false; };
  dial.addEventListener('pointerup', endDrag);
  dial.addEventListener('pointercancel', endDrag);
  dial.addEventListener('dblclick', () => {
    set(defVal);
    sync();
  });
  dial.addEventListener('keydown', e => {
    const stepAmt = e.shiftKey ? 5 : 1;
    let next = get();
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next += stepAmt;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next -= stepAmt;
    else if (e.key === 'Home') next = lo;
    else if (e.key === 'End') next = hi;
    else return;
    e.preventDefault();
    e.stopPropagation();
    set(Math.round(clamp(next, lo, hi)));
    sync();
  });

  sync();
  wrap.append(cap, dial, valOut);
  wrap._sync = sync;
  return wrap;
}

// ==================== RECESSED MIXING-CONSOLE FADERS ====================
function paintFaderSVG(svg, w, h, ratio, fillHex, bipolar) {
  svg.replaceChildren();
  const padX = 7;
  const span = w - padX * 2;
  const cy = h * 0.5;
  const tx = padX + ratio * span;
  const midX = padX + span * 0.5;
  svg.append(svgEl('line', { x1: padX, y1: cy, x2: w - padX, y2: cy, stroke: '#060707', 'stroke-width': 3.5, 'stroke-linecap': 'round' }));
  svg.append(svgEl('line', { x1: padX, y1: cy + 2, x2: w - padX, y2: cy + 2, stroke: 'rgba(58,61,60,0.65)', 'stroke-width': 1 }));
  svg.append(svgEl('line', { x1: midX, y1: 4.5, x2: midX, y2: 6.5, stroke: 'rgba(124,128,124,0.85)', 'stroke-width': 1.2 }));
  if (bipolar) {
    if (Math.abs(tx - midX) > 0.5) {
      svg.append(svgEl('line', { x1: midX, y1: cy, x2: tx, y2: cy, stroke: fillHex, 'stroke-opacity': 0.9, 'stroke-width': 2.2 }));
    }
  } else if (ratio > 0.01) {
    svg.append(svgEl('line', { x1: padX, y1: cy, x2: tx, y2: cy, stroke: fillHex, 'stroke-opacity': 0.88, 'stroke-width': 2.2 }));
  }
  svg.append(svgEl('line', { x1: tx, y1: 4.5, x2: tx, y2: h - 3.5, stroke: 'rgba(0,0,0,0.75)', 'stroke-width': 9 }));
  svg.append(svgEl('line', { x1: tx, y1: 3.5, x2: tx, y2: h - 3.5, stroke: '#9ca2a6', 'stroke-width': 7 }));
  svg.append(svgEl('line', { x1: tx, y1: 4.5, x2: tx, y2: h - 4.5, stroke: '#282b2d', 'stroke-width': 5 }));
  svg.append(svgEl('line', { x1: tx, y1: 5, x2: tx, y2: h - 5, stroke: '#eaecee', 'stroke-width': 1.5 }));
}

function makeFader({ label, get, set, lo, hi, defVal, width, fillHex, bipolar = false }) {
  const h = 24;
  const box = el('div', 'hw-fader');
  box.style.width = `${width}px`;
  box.tabIndex = 0;
  box.setAttribute('role', 'slider');
  box.setAttribute('aria-label', label);
  box.setAttribute('aria-valuemin', String(lo));
  box.setAttribute('aria-valuemax', String(hi));
  const svg = svgEl('svg', { width, height: h, viewBox: `0 0 ${width} ${h}` });
  box.append(svg);

  const sync = () => {
    const v = Math.round(get());
    const ratio = (v - lo) / (hi - lo);
    box.setAttribute('aria-valuenow', String(v));
    paintFaderSVG(svg, width, h, ratio, fillHex, bipolar);
  };

  const applyFromX = clientX => {
    const rect = box.getBoundingClientRect();
    const r = clamp((clientX - rect.left - 7) / Math.max(1, rect.width - 14), 0, 1);
    const next = Math.round(lo + r * (hi - lo));
    if (next !== Math.round(get())) {
      set(next);
      sync();
    }
  };

  let dragging = false;
  box.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    box.setPointerCapture(e.pointerId);
    dragging = true;
    applyFromX(e.clientX);
  });
  box.addEventListener('pointermove', e => {
    if (dragging) applyFromX(e.clientX);
  });
  const end = () => { dragging = false; };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);
  box.addEventListener('dblclick', () => { set(defVal); sync(); });
  box.addEventListener('keydown', e => {
    const stepAmt = e.shiftKey ? 5 : 1;
    let next = get();
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next += stepAmt;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next -= stepAmt;
    else if (e.key === 'Home') next = lo;
    else if (e.key === 'End') next = hi;
    else return;
    e.preventDefault();
    e.stopPropagation();
    set(Math.round(clamp(next, lo, hi)));
    sync();
  });

  sync();
  box._sync = sync;
  return box;
}

// ==================== PRE-SCALE RULERS ====================
function renderConsoleRuler(svg) {
  if (!svg) return;
  svg.replaceChildren();
  const colW = 930 / 16;
  const leftOff = 8;
  const pipColors = ['#e53b24', '#f47b20', '#f2cf29', '#ebe4ce'];
  for (let grp = 0; grp < 4; grp++) {
    const gx0 = leftOff + grp * 4 * colW + 2;
    const gx1 = leftOff + (grp + 1) * 4 * colW - 2;
    const activeGrp = playing && playhead >= 0 && Math.floor(playhead / 4) === grp;
    svg.append(svgEl('line', {
      x1: gx0, y1: 5, x2: gx1, y2: 5,
      stroke: activeGrp ? 'rgba(208,212,200,0.92)' : 'rgba(142,147,138,0.55)',
      'stroke-width': 3.5,
    }));
    const mid = (gx0 + gx1) * 0.5;
    svg.append(svgEl('line', { x1: gx0, y1: 11.5, x2: mid - 3, y2: 11.5, stroke: 'rgba(115,120,112,0.55)', 'stroke-width': 2 }));
    svg.append(svgEl('line', { x1: mid + 3, y1: 11.5, x2: gx1, y2: 11.5, stroke: 'rgba(115,120,112,0.55)', 'stroke-width': 2 }));
    svg.append(svgEl('line', { x1: gx0, y1: 5, x2: gx0 + 10, y2: 5, stroke: pipColors[grp], 'stroke-width': 3.5 }));
  }
  const accMask = bank().rows[16];
  for (let s = 0; s < 16; s++) {
    if (hitBit(accMask, s)) {
      const ax = leftOff + (s + 0.5) * colW;
      svg.append(svgEl('line', { x1: ax - 5, y1: 17, x2: ax + 5, y2: 17, stroke: 'rgba(244,207,72,0.9)', 'stroke-width': 2.4 }));
    }
  }
  if (playing && playhead >= 0 && playhead < 16) {
    const px = leftOff + (playhead + 0.5) * colW;
    svg.append(svgEl('circle', { cx: px, cy: 11.5, r: 4.5, fill: 'rgba(255,82,38,0.45)' }));
    svg.append(svgEl('circle', { cx: px, cy: 11.5, r: 2.6, fill: '#fff2c0' }));
  }
}

function renderGridRuler(svg) {
  if (!svg) return;
  svg.replaceChildren();
  const grpW = 139.5;
  for (let grp = 0; grp < 4; grp++) {
    const gx0 = grp * grpW;
    const gx1 = gx0 + 134.5;
    const activeG = playing && playhead >= 0 && Math.floor(playhead / 4) === grp;
    svg.append(svgEl('line', {
      x1: gx0, y1: 3, x2: gx1, y2: 3,
      stroke: activeG ? 'rgba(208,214,212,0.92)' : 'rgba(134,140,138,0.62)',
      'stroke-width': 3,
    }));
    const mid = (gx0 + gx1) * 0.5;
    svg.append(svgEl('line', { x1: gx0, y1: 9, x2: mid - 2.5, y2: 9, stroke: 'rgba(108,114,112,0.55)', 'stroke-width': 2.2 }));
    svg.append(svgEl('line', { x1: mid + 2.5, y1: 9, x2: gx1, y2: 9, stroke: 'rgba(108,114,112,0.55)', 'stroke-width': 2.2 }));
  }
  if (playing && playhead >= 0 && playhead < 16) {
    const g = Math.floor(playhead / 4);
    const off = playhead % 4;
    const px = g * grpW + (off === 0 ? 17 : 36.5 + (off - 1) * 33.5 + 15.5);
    svg.append(svgEl('circle', { cx: px, cy: 9, r: 4.2, fill: 'rgba(255,66,80,0.5)' }));
    svg.append(svgEl('circle', { cx: px, cy: 9, r: 2.3, fill: '#ffffff' }));
  }
}

// ==================== ACTIONS ====================
function setTempo(v) {
  state.bpm = Math.round(clamp(v, 40, 240));
  persist();
  updateTransportDisplays();
}

function setSwing(v) {
  state.swing = Math.round(clamp(v, 0, 75));
  persist();
  updateTransportDisplays();
}

function setMaster(v) {
  state.master = Math.round(clamp(v, 0, 100));
  if (master) master.gain.value = state.master / 100;
  persist();
  updateTransportDisplays();
}

function setAccentLevel(v) {
  state.accentLevel = Math.round(clamp(v, 0, 100));
  persist();
  if (refs.accPct) refs.accPct.textContent = `${state.accentLevel}%`;
}

function toggleStep(voice, j) {
  saveUndo();
  bank().rows[voice] = toggleBit(bank().rows[voice], j);
  padPulse[j] = 1;
  voicePulse[voice] = 0.6;
  persist();
  wakeAnim();
  syncLiveUI();
}

function selectVoice(i) {
  if (i < 0 || i >= 17) return;
  selectedVoice = i;
  voicePulse[i] = 0.75;
  wakeAnim();
  if (hardware) renderDeck();
}

function stepVoice(delta) {
  selectVoice((selectedVoice + delta + 17) % 17);
}

function switchBank(i) {
  state.bank = i;
  step %= bank().length;
  persist();
  renderDeck();
}

function setLength(n) {
  bank().length = n;
  step %= n;
  persist();
  renderDeck();
}

function toggleMute(i) {
  if (i >= 16) return;
  state.muted[i] = !state.muted[i];
  persist();
  renderDeck();
}

function toggleSolo(i) {
  if (i >= 16) return;
  state.solo[i] = !state.solo[i];
  persist();
  renderDeck();
}

function clearPattern() {
  saveUndo();
  bank().rows.fill(0);
  persist();
  setToast('PATTERN CLEARED (⌘Z)');
  renderDeck();
}

function clearVoice() {
  saveUndo();
  bank().rows[selectedVoice] = 0;
  persist();
  setToast('VOICE CLEARED (⌘Z)');
  renderDeck();
}

function undoEdit() {
  if (!undoSnap) return;
  const cur = cloneBank(state.banks[undoSnap.bank]);
  state.banks[undoSnap.bank] = undoSnap.pattern;
  state.bank = undoSnap.bank;
  undoSnap = { bank: undoSnap.bank, pattern: cur };
  persist();
  setToast('UNDONE');
  renderDeck();
}

function copyBank() {
  clipBank = cloneBank(bank());
  setToast('BANK COPIED');
  renderDeck();
}

function pasteBank() {
  if (!clipBank) return;
  saveUndo();
  state.banks[state.bank] = cloneBank(clipBank);
  step %= bank().length;
  persist();
  setToast('BANK PASTED');
  renderDeck();
}

function toggleChain() {
  chain = !chain;
  setToast(chain ? 'CHAIN MODE ON' : 'CHAIN MODE OFF');
  renderDeck();
}

function cyclePreset() {
  saveUndo();
  const preset = PRESETS[presetIx % PRESETS.length];
  bank().rows = preset.rows.slice();
  bank().length = 16;
  presetIx = (presetIx + 1) % PRESETS.length;
  persist();
  setToast(preset.name);
  renderDeck();
}

function handleTapTempo() {
  const now = performance.now();
  tapPulse = 1;
  wakeAnim();
  if (tapLastMs > 0) {
    const dt = now - tapLastMs;
    if (dt > 2000 || dt < 150) {
      tapIntervals = [];
    } else {
      tapIntervals.push(dt);
      if (tapIntervals.length > 3) tapIntervals.shift();
      const avg = tapIntervals.reduce((a, b) => a + b, 0) / tapIntervals.length;
      state.bpm = Math.round(clamp(60000 / avg, 40, 240));
      persist();
      setToast(`TAP ${state.bpm} BPM`);
      updateTransportDisplays();
    }
  } else {
    tapIntervals = [];
  }
  tapLastMs = now;
}

function toggleEdition() {
  hardware = !hardware;
  document.body.dataset.edition = hardware ? 'hardware' : 'grid';
  document.title = hardware ? '808 / BLOOD — Console' : '808 / BLOOD — Matrix Grid';
  syncChrome();
  renderDeck();
}

function exportJson() {
  const url = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = '808-patterns.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  setToast('EXPORTED JSON');
}

function importJson() {
  $('file').click();
}

// ==================== WEB AUDIO ENGINE ====================
async function audioReady() {
  if (!context) {
    context = new AudioContext();
    master = context.createGain();
    master.gain.value = state.master / 100;
    const limiter = context.createDynamicsCompressor();
    master.connect(limiter).connect(context.destination);
  }
  await context.resume();
  if (!audioPromise) {
    audioPromise = Promise.all(VOICES.map(async ([id]) => {
      const r = await fetch(`samples/${id}.wav`);
      if (!r.ok) throw Error(`Missing sample: ${id}`);
      return context.decodeAudioData(await r.arrayBuffer());
    })).then(b => { buffers = b; }).catch(e => { audioPromise = null; throw e; });
  }
  await audioPromise;
}

function triggerSound(i, time, accent) {
  if (!buffers || i < 0 || i >= 16) return;
  const src = context.createBufferSource();
  const gain = context.createGain();
  src.buffer = buffers[i];
  src.playbackRate.value = 2 ** (state.pitch[i] / 12);
  gain.gain.value = gainCalc(state.levels[i] / 100, accent) * 0.55;
  src.connect(gain).connect(master);
  if (i === 3 || i === 4) {
    if (hat) { try { hat.stop(time); } catch {} }
    hat = src;
  }
  activeNodes.add(src);
  src.onended = () => {
    activeNodes.delete(src);
    src.disconnect();
    gain.disconnect();
  };
  src.start(time);
}

async function audition(i) {
  if (i < 0 || i >= 16) return;
  voicePulse[i] = 1;
  wakeAnim();
  try {
    await audioReady();
    triggerSound(i, context.currentTime, 0);
  } catch (e) {
    setToast(e.message.toUpperCase());
  }
}

function schedule() {
  while (nextTime < context.currentTime + 0.1) {
    if (nextTime < context.currentTime - 0.1) nextTime = context.currentTime + 0.02;
    const current = bank();
    step %= current.length;
    const curStep = step;
    const accent = hitBit(current.rows[16], curStep);
    const solo = state.solo.some(Boolean);
    const firedVoices = [];
    for (const i of [0, 1, 2, 4, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]) {
      if (!state.muted[i] && (!solo || state.solo[i]) && hitBit(current.rows[i], curStep)) {
        triggerSound(i, nextTime, accent);
        firedVoices.push(i);
      }
    }
    const curBankIdx = state.bank;
    const nxt = nextStepIdx(curStep, current.length);
    let bankAdvancedTo = -1;
    if (chain && nxt === 0) {
      state.bank = nextChainBank();
      bankAdvancedTo = state.bank;
    }
    scheduled.push({ time: nextTime, step: curStep, accent, firedVoices, bankIdx: curBankIdx, bankAdvancedTo });
    nextTime += stepInterval(state.bpm, state.swing / 100, curStep);
    step = nxt;
  }
}

async function togglePlayPause() {
  if (playing || starting) {
    // True pause: keep step position so resume continues cleanly
    transportGeneration++;
    starting = false;
    playing = false;
    clearInterval(timer);
    scheduled = [];
    for (const s of activeNodes) { try { s.stop(); } catch {} }
    hat = null;
    beatPulse = 0;
    updateStatusUI();
    syncLiveUI();
    return;
  }
  if (!engine) return;
  starting = true;
  const gen = ++transportGeneration;
  try {
    await audioReady();
    if (gen !== transportGeneration) return;
    playing = true;
    nextTime = context.currentTime + 0.04;
    scheduled = [];
    timer = setInterval(schedule, 25);
    schedule();
    wakeAnim();
    updateStatusUI();
    syncLiveUI();
  } catch (e) {
    if (gen === transportGeneration) setToast(e.message.toUpperCase());
  } finally {
    starting = false;
  }
}

function resetStop() {
  transportGeneration++;
  starting = false;
  playing = false;
  clearInterval(timer);
  scheduled = [];
  for (const s of activeNodes) { try { s.stop(); } catch {} }
  hat = null;
  step = 0;
  playhead = -1;
  beatPulse = 0;
  updateStatusUI();
  syncLiveUI();
}

// ==================== ANIMATION & LIVE SYNC LOOP ====================
function wakeAnim() {
  if (!animHandle) {
    lastAnimMs = performance.now();
    animHandle = requestAnimationFrame(tickAnim);
  }
}

function tickAnim(now) {
  animHandle = 0;
  const dt = Math.min(0.05, Math.max(0, (now - lastAnimMs) / 1000));
  lastAnimMs = now;
  const decay = Math.max(0, 1 - dt * 6.2);

  let stepChanged = false;
  let bankSwitched = false;
  if (playing && context) {
    while (scheduled.length && scheduled[0].time <= context.currentTime) {
      const ev = scheduled.shift();
      playhead = ev.step;
      stepChanged = true;
      for (const v of ev.firedVoices) voicePulse[v] = ev.accent ? 1.0 : 0.85;
      if (ev.accent) voicePulse[16] = 1.0;
      const selHit = hitBit(state.banks[ev.bankIdx].rows[selectedVoice], ev.step);
      padPulse[ev.step] = selHit ? 1.0 : 0.4;
      beatPulse = ev.step % 4 === 0 ? 1.0 : 0.55;
      if (ev.bankAdvancedTo >= 0) bankSwitched = true;
    }
  }

  let anyActive = playing;
  for (let i = 0; i < 17; i++) {
    if (voicePulse[i] > 0) {
      voicePulse[i] = voicePulse[i] * decay < 0.015 ? 0 : voicePulse[i] * decay;
      if (voicePulse[i] > 0) anyActive = true;
    }
  }
  for (let j = 0; j < 16; j++) {
    if (padPulse[j] > 0) {
      padPulse[j] = padPulse[j] * decay < 0.015 ? 0 : padPulse[j] * decay;
      if (padPulse[j] > 0) anyActive = true;
    }
  }
  if (beatPulse > 0) {
    beatPulse = beatPulse * decay < 0.015 ? 0 : beatPulse * decay;
    if (beatPulse > 0) anyActive = true;
  }
  if (tapPulse > 0) {
    tapPulse = tapPulse * decay < 0.015 ? 0 : tapPulse * decay;
    if (tapPulse > 0) anyActive = true;
  }
  if (toastTimer > 0) {
    toastTimer = Math.max(0, toastTimer - dt);
    if (toastTimer > 0) anyActive = true;
    else updateStatusUI();
  }

  if (bankSwitched) {
    renderDeck();
  } else {
    syncPulsesAndPlayhead(stepChanged);
  }
  if (anyActive) {
    animHandle = requestAnimationFrame(tickAnim);
  }
}

function updateTransportDisplays() {
  if (refs.vfdSvg) renderVfdFull(refs.vfdSvg);
  if (refs.miniVfdSvg) renderVfdMini(refs.miniVfdSvg);
  if (refs.tempoKnob) refs.tempoKnob._sync();
  if (refs.swingKnob) refs.swingKnob._sync();
  if (refs.masterKnob) refs.masterKnob._sync();
  if (refs.tempoFader) refs.tempoFader._sync();
  if (refs.swingFader) refs.swingFader._sync();
  if (refs.masterFader) refs.masterFader._sync();
  if (refs.swingVal) refs.swingVal.textContent = `${state.swing}%`;
  if (refs.masterVal) refs.masterVal.textContent = `${state.master}%`;
}

function syncLiveUI() {
  updateStatusUI();
  updateTransportDisplays();
  if (refs.playBtn) {
    refs.playBtn.disabled = !engine;
    refs.playBtn.classList.toggle('playing', playing);
    if (refs.playMain) refs.playMain.textContent = playing ? 'PAUSE' : 'START';
    else refs.playBtn.textContent = playing ? 'PAUSE' : 'START';
  }
  if (refs.runMode) {
    refs.runMode.textContent = playing ? 'RUNNING' : (step > 0 ? 'PAUSED' : 'STOPPED');
  }
  if (refs.stepInfo) {
    refs.stepInfo.textContent = playing && playhead >= 0
      ? `STEP ${String(playhead + 1).padStart(2, '0')}`
      : (step > 0 ? `PAUSED ${String(step + 1).padStart(2, '0')}` : 'STANDBY');
  }
  if (refs.undoBtn) refs.undoBtn.classList.toggle('active', Boolean(undoSnap));
  if (refs.bankBtns) {
    refs.bankBtns.forEach((b, i) => {
      b.classList.toggle('active', state.bank === i);
      b.classList.toggle('populated', bankHasHits(state.banks[i]));
    });
  }
  if (hardware) {
    const curRows = bank().rows;
    if (refs.voiceTiles) {
      refs.voiceTiles.forEach((t, i) => t.classList.toggle('has-hits', curRows[i] !== 0));
    }
    if (refs.consolePads) {
      const mask = curRows[selectedVoice];
      const len = bank().length;
      refs.consolePads.forEach((btn, j) => {
        const on = Boolean(hitBit(mask, j));
        btn.classList.toggle('on', on);
        btn.classList.toggle('outside', j >= len);
        btn.classList.toggle('current', playing && playhead === j);
        btn.setAttribute('aria-pressed', String(on));
      });
    }
    if (refs.consoleRuler) renderConsoleRuler(refs.consoleRuler);
  } else {
    if (refs.gridRows) {
      const len = bank().length;
      refs.gridRows.forEach(({ voice, chBtn, bankPips, pads }) => {
        const mask = bank().rows[voice];
        if (chBtn) chBtn.classList.toggle('has-hits', mask !== 0);
        if (bankPips) {
          bankPips.forEach((pip, b) => {
            pip.classList.toggle('on', state.banks[b].rows[voice] !== 0);
            pip.classList.toggle('cur', state.bank === b);
          });
        }
        pads.forEach((btn, j) => {
          const on = Boolean(hitBit(mask, j));
          btn.classList.toggle('on', on);
          btn.classList.toggle('outside', j >= len);
          btn.classList.toggle('current', playing && playhead === j);
          btn.setAttribute('aria-pressed', String(on));
        });
      });
    }
    if (refs.gridRuler) renderGridRuler(refs.gridRuler);
  }
}

function syncPulsesAndPlayhead(stepChanged) {
  updateStatusUI();
  if (refs.tapBtn) refs.tapBtn.classList.toggle('flash', tapPulse > 0.2);
  if (refs.vfdBox) refs.vfdBox.classList.toggle('beat', beatPulse > 0.25);
  if (refs.miniVfdBox) refs.miniVfdBox.classList.toggle('beat', beatPulse > 0.25);
  if (stepChanged || beatPulse > 0) {
    if (refs.vfdSvg) renderVfdFull(refs.vfdSvg);
    if (refs.miniVfdSvg) renderVfdMini(refs.miniVfdSvg);
  }
  if (stepChanged && refs.stepInfo) {
    refs.stepInfo.textContent = playing && playhead >= 0
      ? `STEP ${String(playhead + 1).padStart(2, '0')}`
      : (step > 0 ? `PAUSED ${String(step + 1).padStart(2, '0')}` : 'STANDBY');
  }
  if (hardware) {
    if (refs.voiceTiles) {
      refs.voiceTiles.forEach((t, i) => t.classList.toggle('hit', voicePulse[i] > 0.12));
    }
    if (refs.oledTitle) refs.oledTitle.classList.toggle('pulse', voicePulse[selectedVoice] > 0.2);
    if (refs.vuSegs) {
      const vp = voicePulse[selectedVoice];
      refs.vuSegs.forEach((seg, idx) => seg.classList.toggle('lit', vp >= (idx + 0.5) / 10));
    }
    if (refs.consolePads) {
      refs.consolePads.forEach((btn, j) => {
        btn.classList.toggle('current', playing && playhead === j);
        btn.classList.toggle('pulse', padPulse[j] > 0.16);
      });
    }
    if (stepChanged && refs.consoleRuler) renderConsoleRuler(refs.consoleRuler);
  } else {
    if (refs.gridRows) {
      refs.gridRows.forEach(({ voice, chBtn, pads }) => {
        if (chBtn) chBtn.classList.toggle('hit', voicePulse[voice] > 0.16);
        if (stepChanged) {
          pads.forEach((btn, j) => btn.classList.toggle('current', playing && playhead === j));
        }
      });
    }
    if (stepChanged && refs.gridRuler) renderGridRuler(refs.gridRuler);
  }
}

// ==================== SHARED TOOLBAR BUILDER ====================
function buildMemoryToolbar(isConsole) {
  const row = el('div', 'toolbar-row');
  row.append(el('span', 'hw-label', 'BANK'));
  const bankBtns = [];
  for (let i = 0; i < 4; i++) {
    const b = el('button', 'bank-btn', String(i + 1));
    b.type = 'button';
    b.setAttribute('aria-label', `Pattern bank ${i + 1}`);
    b.classList.toggle('active', state.bank === i);
    b.classList.toggle('populated', bankHasHits(state.banks[i]));
    b.onclick = () => switchBank(i);
    bankBtns.push(b);
    row.append(b);
  }
  refs.bankBtns = bankBtns;

  const mkBtn = (text, active, onClick, aria) => {
    const b = el('button', `hw-btn${active ? ' active' : ''}`, text);
    b.type = 'button';
    if (aria) b.setAttribute('aria-label', aria);
    b.onclick = onClick;
    return b;
  };

  row.append(
    mkBtn('CHAIN', chain, toggleChain, 'Toggle pattern chain'),
    mkBtn('CPY', Boolean(clipBank), copyBank, 'Copy bank'),
    mkBtn('PST', false, pasteBank, 'Paste bank'),
  );
  row.append(el('span', 'spacer'));
  row.append(el('span', 'hw-label', 'STEPS'));
  for (const n of [4, 8, 12, 16]) {
    row.append(mkBtn(String(n), bank().length === n, () => setLength(n), `${n} steps`));
  }
  row.append(mkBtn('PRESET', false, cyclePreset, 'Cycle preset groove'));
  const undoBtn = mkBtn('UNDO', Boolean(undoSnap), undoEdit, 'Undo last pattern edit');
  refs.undoBtn = undoBtn;
  row.append(undoBtn);
  if (isConsole) row.append(mkBtn('CLR ROW', false, clearVoice, 'Clear selected voice'));
  row.append(
    mkBtn('CLEAR', false, clearPattern, 'Clear pattern'),
    mkBtn('EXP', false, exportJson, 'Export patterns JSON'),
    mkBtn('IMP', false, importJson, 'Import patterns JSON'),
  );
  return row;
}

// ==================== CONSOLE EDITION RENDERER ====================
function renderConsole(container) {
  const deck = el('div', 'console-deck');
  const upper = el('div', 'upper-deck');

  // Left: Transport panel
  const transport = el('section', 'upper-panel transport-panel');
  const tHead = el('div', 'panel-head');
  tHead.append(el('span', 'hw-label', 'TRANSPORT'), el('span', 'spacer'));
  const stepInfo = el('span', 'vfd-tag', 'STANDBY');
  refs.stepInfo = stepInfo;
  tHead.append(stepInfo);
  transport.append(tHead);

  const vfdBox = el('div', 'vfd-box');
  refs.vfdBox = vfdBox;
  const vfdTags = el('div', 'vfd-tags');
  vfdTags.append(el('span', 'vfd-tag', 'TEMPO / BPM'), el('span', 'vfd-tag', chain ? 'CHAIN' : 'BANK'));
  const vfdSvg = svgEl('svg', { class: 'vfd-svg', viewBox: '0 0 252 36', preserveAspectRatio: 'xMidYMid meet' });
  refs.vfdSvg = vfdSvg;
  vfdBox.append(vfdTags, vfdSvg);
  transport.append(vfdBox);

  const knobs = el('div', 'knobs-row');
  refs.swingKnob = makeKnob({ label: 'SWING', get: () => state.swing, set: setSwing, lo: 0, hi: 75, defVal: 0, suffix: '%', dialPt: 64, colW: 76, capHex: '#ddd6c0' });
  refs.tempoKnob = makeKnob({ label: 'TEMPO', get: () => state.bpm, set: setTempo, lo: 40, hi: 240, defVal: 120, suffix: ' BPM', dialPt: 104, colW: 112, capHex: '#ea6428', hero: true });
  refs.masterKnob = makeKnob({ label: 'MASTER', get: () => state.master, set: setMaster, lo: 0, hi: 100, defVal: 75, suffix: '%', dialPt: 64, colW: 76, capHex: '#ea5c26' });
  knobs.append(refs.swingKnob, refs.tempoKnob, refs.masterKnob);
  transport.append(knobs, el('div', 'spacer-v'), el('div', 'orange-rule'));

  const runHead = el('div', 'panel-head');
  const runMode = el('span', 'vfd-tag', playing ? 'RUNNING' : (step > 0 ? 'PAUSED' : 'STOPPED'));
  refs.runMode = runMode;
  runHead.append(el('span', 'hw-caption', 'PLAYBACK CONTROL'), el('span', 'spacer'), runMode);
  transport.append(runHead);

  const well = el('div', 'transport-well');
  const playBtn = el('button', `rocker-key start-key${playing ? ' playing' : ''}`);
  playBtn.type = 'button';
  playBtn.disabled = !engine;
  const playMain = el('span', 'rk-main', playing ? 'PAUSE' : 'START');
  playBtn.append(playMain, el('span', 'rk-sub', 'SPACE'));
  playBtn.onclick = togglePlayPause;
  refs.playBtn = playBtn;
  refs.playMain = playMain;

  const tapBtn = el('button', 'rocker-key tap-key');
  tapBtn.type = 'button';
  tapBtn.append(el('span', 'rk-main', 'TAP'), el('span', 'rk-sub', 'BPM'));
  tapBtn.onclick = handleTapTempo;
  refs.tapBtn = tapBtn;

  const resetBtn = el('button', 'rocker-key reset-key');
  resetBtn.type = 'button';
  resetBtn.append(el('span', 'rk-main', 'RESET'));
  resetBtn.onclick = resetStop;

  well.append(playBtn, tapBtn, resetBtn);
  transport.append(well);

  // Right: Voice Select + Active Channel
  const voicePanel = el('section', 'upper-panel voice-panel');
  const vHead = el('div', 'panel-head');
  vHead.append(
    el('span', 'hw-label', 'VOICE SELECT'),
    el('span', 'hw-caption', '·  KEYS Q–B  ·  RIGHT-CLICK AUDITION'),
    el('span', 'spacer'),
    el('span', 'amber-pill', VOICE_CODES[selectedVoice]),
  );
  voicePanel.append(vHead);

  const vGrid = el('div', 'voice-grid');
  refs.voiceTiles = [];
  for (let i = 0; i < 17; i++) {
    const isSel = selectedVoice === i;
    const isMuted = i < 16 && state.muted[i];
    const isSolo = i < 16 && state.solo[i];
    const hasHits = bank().rows[i] !== 0;
    const tile = el('button', 'voice-tile');
    tile.type = 'button';
    tile.classList.toggle('selected', isSel);
    tile.classList.toggle('muted', isMuted);
    tile.classList.toggle('solo', isSolo);
    tile.classList.toggle('has-hits', hasHits);
    tile.setAttribute('aria-pressed', String(isSel));
    tile.setAttribute('aria-label', `Select ${VOICE_LABELS[i]} (${VOICE_KEYS[i]})`);

    const top = el('div', 'vt-top');
    top.append(el('span', 'vt-code', VOICE_CODES[i]), el('span', 'vt-hk', VOICE_KEYS[i]));
    if (isMuted) top.append(el('span', 'vt-m', 'M'));
    if (isSolo) top.append(el('span', 'vt-s', 'S'));

    tile.append(top, el('span', 'vt-led'), el('span', 'vt-strip', VOICE_LABELS[i]));
    tile.onclick = () => selectVoice(i);
    if (i < 16) {
      tile.addEventListener('contextmenu', e => {
        e.preventDefault();
        audition(i);
      });
    }
    refs.voiceTiles.push(tile);
    vGrid.append(tile);
  }

  // Slot 18: Etched hardware spec plate
  const plate = el('div', 'spec-plate');
  const stripe = el('div', 'spec-stripe');
  stripe.append(el('i'), el('i'), el('i'), el('i'));
  plate.append(el('span', 'spec-num', 'TR-808'), stripe, el('span', 'spec-tag', '16-CH PCM'));
  vGrid.append(plate);
  voicePanel.append(vGrid, el('div', 'orange-rule'), el('div', 'spacer-v'));

  // Active Channel OLED + Knobs + Buttons
  const chStrip = el('div', 'channel-strip');
  const oled = el('div', 'oled-box');
  const oMeta = el('div', 'oled-meta');
  const chNum = String(selectedVoice + 1).padStart(2, '0');
  oMeta.append(el('span', 'hw-caption', 'ACTIVE CHANNEL'), el('span', 'amber-pill', `${chNum} · ${VOICE_CODES[selectedVoice]} · [${VOICE_KEYS[selectedVoice]}]`));
  const oTitle = el('h2', 'oled-title', VOICE_UPPER[selectedVoice]);
  refs.oledTitle = oTitle;

  const meterRow = el('div', 'oled-meter-row');
  const oStripe = el('div', 'oled-808-stripe');
  oStripe.append(el('i'), el('i'), el('i'), el('i'));
  const vu = el('div', 'vu-meter');
  refs.vuSegs = [];
  for (let s = 0; s < 10; s++) {
    const seg = el('span', `vu-seg ${s < 6 ? 'g' : s < 8 ? 'y' : 'r'}`);
    refs.vuSegs.push(seg);
    vu.append(seg);
  }
  meterRow.append(oStripe, vu);
  oled.append(
    oMeta,
    oTitle,
    meterRow,
    el('span', 'oled-hint', selectedVoice === 16 ? 'BOOSTS GAIN ON ACCENTED STEPS · ⌫ CLR ROW' : 'PROGRAM STEPS BELOW · ⏎ AUDITION · ⌫ CLR ROW'),
  );
  chStrip.append(oled);

  const chCtrl = el('div', 'channel-controls');
  if (selectedVoice < 16) {
    const vi = selectedVoice;
    const lvlK = makeKnob({ label: 'LEVEL', get: () => state.levels[vi], set: v => { state.levels[vi] = v; persist(); }, lo: 0, hi: 100, defVal: vi === 0 ? 85 : 60, suffix: '%', dialPt: 72, colW: 82, capHex: '#ea5c26' });
    const tuneK = makeKnob({ label: 'TUNE', get: () => state.pitch[vi], set: v => { state.pitch[vi] = v; persist(); }, lo: -12, hi: 12, defVal: 0, suffix: ' st', dialPt: 72, colW: 82, capHex: '#e0d9c4' });
    const btns = el('div', 'ch-btns');
    const bAud = el('button', 'ch-btn', 'AUDITION');
    bAud.type = 'button';
    bAud.onclick = () => audition(vi);
    const bMute = el('button', `ch-btn${state.muted[vi] ? ' mute-on' : ''}`, 'MUTE');
    bMute.type = 'button';
    bMute.onclick = () => toggleMute(vi);
    const bSolo = el('button', `ch-btn${state.solo[vi] ? ' solo-on' : ''}`, 'SOLO');
    bSolo.type = 'button';
    bSolo.onclick = () => toggleSolo(vi);
    btns.append(bAud, bMute, bSolo);
    chCtrl.append(lvlK, tuneK, btns);
  } else {
    const accK = makeKnob({ label: 'ACCENT', get: () => state.accentLevel, set: setAccentLevel, lo: 0, hi: 100, defVal: 45, suffix: '%', dialPt: 72, colW: 88, capHex: '#ea5c26' });
    const btns = el('div', 'ch-btns');
    const bClr = el('button', 'ch-btn', 'CLR ROW');
    bClr.type = 'button';
    bClr.onclick = clearVoice;
    btns.append(bClr);
    chCtrl.append(accK, btns);
  }
  chStrip.append(chCtrl);
  voicePanel.append(chStrip);

  upper.append(transport, voicePanel);
  deck.append(upper);

  // Lower Sequencer Deck
  const lower = el('section', 'lower-deck');
  lower.append(buildMemoryToolbar(true));

  const ruler = svgEl('svg', { class: 'ruler-svg', viewBox: '0 0 946 20', preserveAspectRatio: 'none' });
  refs.consoleRuler = ruler;
  lower.append(ruler);

  const keyWell = el('div', 'key-well');
  refs.consolePads = [];
  for (let j = 0; j < 16; j++) {
    const col = el('div', 'pad-col');
    col.append(el('span', 'pad-num', String(j + 1)));
    const pad = el('button', `step-key g${Math.floor(j / 4)}`);
    pad.type = 'button';
    pad.setAttribute('aria-label', `${VOICE_LABELS[selectedVoice]} step ${j + 1}`);
    pad.onclick = () => toggleStep(selectedVoice, j);
    refs.consolePads.push(pad);
    col.append(pad);
    keyWell.append(col);
  }
  lower.append(keyWell);

  const leg = el('div', 'legend-row');
  leg.append(
    el('span', 'legend-dot'),
    el('span', '', 'SPACE PLAY  ·  ESC RESET  ·  1–4 BANKS  ·  Q–B VOICES  ·  -/= BPM  ·  ⌘C/⌘V COPY/PASTE  ·  ⌘Z UNDO'),
    el('span', 'spacer'),
    el('span', '', 'GOLD BAR = ACCENT'),
  );
  lower.append(leg);
  deck.append(lower);

  container.replaceChildren(deck);
  syncLiveUI();
}

// ==================== ROLAND CLOUD GRID EDITION RENDERER ====================
function renderGrid(container) {
  const deck = el('div', 'grid-deck');

  // Transport Bar
  const tBar = el('section', 'upper-bar');
  const playBtn = el('button', `grid-play-btn${playing ? ' playing' : ''}`, playing ? 'PAUSE' : 'START');
  playBtn.type = 'button';
  playBtn.disabled = !engine;
  playBtn.onclick = togglePlayPause;
  refs.playBtn = playBtn;

  const tapBtn = el('button', 'grid-tap-btn', 'TAP');
  tapBtn.type = 'button';
  tapBtn.onclick = handleTapTempo;
  refs.tapBtn = tapBtn;

  const resetBtn = el('button', 'hw-btn', 'RESET');
  resetBtn.type = 'button';
  resetBtn.onclick = resetStop;

  const miniVfd = el('div', 'mini-vfd');
  refs.miniVfdBox = miniVfd;
  const miniSvg = svgEl('svg', { width: 54, height: 20, viewBox: '0 0 54 20' });
  refs.miniVfdSvg = miniSvg;
  miniVfd.append(miniSvg, el('span', 'tagline', 'BPM'));

  refs.tempoFader = makeFader({ label: 'Tempo', get: () => state.bpm, set: setTempo, lo: 40, hi: 240, defVal: 120, width: 128, fillHex: '#e8424e' });
  refs.swingFader = makeFader({ label: 'Swing', get: () => state.swing, set: setSwing, lo: 0, hi: 75, defVal: 0, width: 88, fillHex: '#d8dce0' });
  refs.swingVal = el('span', 'val-mono', `${state.swing}%`);
  refs.masterFader = makeFader({ label: 'Master', get: () => state.master, set: setMaster, lo: 0, hi: 100, defVal: 75, width: 96, fillHex: '#e8424e' });
  refs.masterVal = el('span', 'val-mono', `${state.master}%`);

  tBar.append(
    playBtn, tapBtn, resetBtn, miniVfd, refs.tempoFader,
    el('span', 'spacer'),
    el('span', 'hw-label', 'SWING'), refs.swingFader, refs.swingVal,
    el('span', 'hw-label', 'MASTER'), refs.masterFader, refs.masterVal,
  );
  deck.append(tBar);

  // Pattern Toolbar
  const pBar = el('section', 'upper-bar');
  pBar.append(buildMemoryToolbar(false));
  pBar.firstChild.style.width = '100%';
  deck.append(pBar);

  // Roland Cloud Expanded Matrix Deck
  const mDeck = el('section', 'matrix-deck');
  const mInner = el('div', 'matrix-inner');

  const cols = el('div', 'matrix-cols');
  cols.append(
    el('span', 'matrix-col-hdr', 'CHANNEL / BANKS'),
    el('span', 'matrix-col-hdr center', 'M'),
    el('span', 'matrix-col-hdr center', 'S'),
    el('span', 'matrix-col-hdr center', 'LEVEL'),
    el('span', 'matrix-col-hdr center', 'TUNE'),
  );
  const hdrWrap = el('div', 'matrix-step-hdr-wrap');
  const gridRuler = svgEl('svg', { class: 'matrix-beat-svg', viewBox: '0 0 553 14', preserveAspectRatio: 'none' });
  refs.gridRuler = gridRuler;
  const nums = el('div', 'matrix-nums');
  for (let grp = 0; grp < 4; grp++) {
    const gDiv = el('div', 'matrix-num-grp');
    for (let off = 0; off < 4; off++) {
      const j = grp * 4 + off;
      const n = el('span', `matrix-num${off === 0 ? ` db g${grp}` : ''}`, String(j + 1));
      gDiv.append(n);
    }
    nums.append(gDiv);
  }
  hdrWrap.append(gridRuler, nums);
  cols.append(hdrWrap);
  mInner.append(cols);

  const well = el('div', 'matrix-well');
  refs.gridRows = [];
  const rowOrder = [16, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

  for (const voice of rowOrder) {
    const isAcc = voice === 16;
    const row = el('div', `matrix-row${isAcc ? ' accent-row' : ''}`);
    let chBtn = null;
    const bankPips = [];

    if (isAcc) {
      const accBar = el('div', 'mx-acc-bar');
      const accPct = el('span', 'val-mono', `${state.accentLevel}%`);
      refs.accPct = accPct;
      accBar.append(el('span', '', 'TOTAL ACCENT'), accPct);
      const bDiv = el('div', 'mx-acc-banks');
      for (let b = 0; b < 4; b++) {
        const pip = el('span', 'mx-b', String(b + 1));
        bankPips.push(pip);
        bDiv.append(pip);
      }
      const accFader = makeFader({ label: 'Accent Level', get: () => state.accentLevel, set: setAccentLevel, lo: 0, hi: 100, defVal: 45, width: 146, fillHex: '#f25864' });
      row.append(accBar, bDiv, accFader);
    } else {
      chBtn = el('button', `mx-ch-btn${state.muted[voice] ? ' muted' : ''}`);
      chBtn.type = 'button';
      chBtn.setAttribute('aria-label', `Audition ${VOICE_LABELS[voice]}`);
      chBtn.onclick = () => audition(voice);
      const bSpan = el('span', 'mx-banks');
      for (let b = 0; b < 4; b++) {
        const pip = el('span', 'mx-b', String(b + 1));
        bankPips.push(pip);
        bSpan.append(pip);
      }
      chBtn.append(el('span', 'mx-ch-name', VOICE_UPPER[voice]), bSpan);

      const mBtn = el('button', `mx-ms${state.muted[voice] ? ' mute-on' : ''}`, 'M');
      mBtn.type = 'button';
      mBtn.setAttribute('aria-label', `Mute ${VOICE_LABELS[voice]}`);
      mBtn.onclick = () => toggleMute(voice);

      const sBtn = el('button', `mx-ms${state.solo[voice] ? ' solo-on' : ''}`, 'S');
      sBtn.type = 'button';
      sBtn.setAttribute('aria-label', `Solo ${VOICE_LABELS[voice]}`);
      sBtn.onclick = () => toggleSolo(voice);

      const lvlF = makeFader({ label: `${VOICE_LABELS[voice]} Level`, get: () => state.levels[voice], set: v => { state.levels[voice] = v; persist(); }, lo: 0, hi: 100, defVal: voice === 0 ? 85 : 60, width: 71, fillHex: '#e8424e' });
      const tunF = makeFader({ label: `${VOICE_LABELS[voice]} Tune`, get: () => state.pitch[voice], set: v => { state.pitch[voice] = v; persist(); }, lo: -12, hi: 12, defVal: 0, width: 71, fillHex: '#d8dce0', bipolar: true });
      row.append(chBtn, mBtn, sBtn, lvlF, tunF);
    }

    const stepsWrap = el('div', 'mx-steps');
    const pads = [];
    for (let grp = 0; grp < 4; grp++) {
      const gDiv = el('div', 'mx-grp');
      for (let off = 0; off < 4; off++) {
        const j = grp * 4 + off;
        const slot = el('div', off === 0 ? `mx-rail g${grp}` : 'mx-pad-slot');
        const pad = el('button', `mx-pad g${grp}${off === 0 ? ' db' : ''}`);
        pad.type = 'button';
        pad.setAttribute('aria-label', `${VOICE_LABELS[voice]} step ${j + 1}`);
        pad.onclick = () => toggleStep(voice, j);
        slot.append(pad);
        pads.push(pad);
        gDiv.append(slot);
      }
      stepsWrap.append(gDiv);
    }
    row.append(stepsWrap);
    well.append(row);
    refs.gridRows.push({ voice, chBtn, bankPips, pads });
  }

  mInner.append(well);
  mDeck.append(mInner);
  deck.append(mDeck);

  container.replaceChildren(deck);
  syncLiveUI();
}

function syncChrome() {
  const tag = $('tagline');
  const toggle = $('modeToggle');
  const fLeft = $('footerLeft');
  if (tag) tag.textContent = hardware ? 'RHYTHM COMPOSER  •  COMPUTER CONTROLLED' : 'EXPANDED MATRIX  •  16-CH STEP SEQUENCER';
  if (toggle) toggle.textContent = hardware ? 'GRID EDITION' : 'CONSOLE EDITION';
  if (fLeft) {
    fLeft.textContent = hardware
      ? '16 VOICES   /   4 PATTERNS   /   CC0 SAMPLES'
      : 'SPACE PLAY  ·  ESC RESET  ·  1–4 BANKS  ·  ⌘Z UNDO  ·  ⌘C/⌘V COPY/PASTE  ·  ⌘G CONSOLE';
  }
}

function renderDeck() {
  refs = {};
  const deck = $('deck');
  if (!deck) return;
  if (hardware) renderConsole(deck);
  else renderGrid(deck);
}

// ==================== GLOBAL KEYBOARD SHORTCUTS (1:1 WITH NATIVE) ====================
document.addEventListener('keydown', e => {
  const tag = e.target?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  const mod = e.metaKey || e.ctrlKey;
  const k = e.key.toLowerCase();

  if (e.code === 'Space' && !mod && !e.shiftKey) {
    e.preventDefault();
    togglePlayPause();
    return;
  }
  if (e.key === 'Escape') {
    e.preventDefault();
    resetStop();
    return;
  }
  if (mod) {
    if (k === 'z') { e.preventDefault(); undoEdit(); return; }
    if (k === 'c') { e.preventDefault(); copyBank(); return; }
    if (k === 'v') { e.preventDefault(); pasteBank(); return; }
    if (k === 't') { e.preventDefault(); handleTapTempo(); return; }
    if (k === 'm') { e.preventDefault(); toggleMute(selectedVoice); return; }
    if (k === 's') { e.preventDefault(); toggleSolo(selectedVoice); return; }
    if (k === 'g') { e.preventDefault(); toggleEdition(); return; }
    if (k === 'e') { e.preventDefault(); exportJson(); return; }
    if (k === 'o') { e.preventDefault(); importJson(); return; }
    if (e.key === 'Backspace') { e.preventDefault(); clearPattern(); return; }
    return;
  }
  if (e.altKey) return;

  if (e.key === 'Backspace') { e.preventDefault(); clearVoice(); return; }
  if (e.key === 'Enter' && (e.target === document.body || e.target?.classList?.contains('voice-tile') || e.target?.classList?.contains('step-key'))) {
    e.preventDefault();
    audition(selectedVoice);
    return;
  }
  if (e.key === '-' || e.key === '_') { e.preventDefault(); setTempo(state.bpm - (e.shiftKey ? 5 : 1)); return; }
  if (e.key === '=' || e.key === '+') { e.preventDefault(); setTempo(state.bpm + (e.shiftKey ? 5 : 1)); return; }
  if (e.key >= '1' && e.key <= '4' && !e.shiftKey) { e.preventDefault(); switchBank(Number(e.key) - 1); return; }
  if (e.key === '[') { e.preventDefault(); stepVoice(-1); return; }
  if (e.key === ']') { e.preventDefault(); stepVoice(1); return; }
  if (e.target.getAttribute?.('role') !== 'slider') {
    if (e.key === 'ArrowLeft') { e.preventDefault(); stepVoice(-1); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); stepVoice(1); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); stepVoice(-6); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); stepVoice(6); return; }
  }
  if (!e.shiftKey && k.length === 1) {
    const vIdx = VOICE_KEYS.indexOf(k.toUpperCase());
    if (vIdx >= 0) {
      e.preventDefault();
      selectVoice(vIdx);
    }
  }
});

$('modeToggle').addEventListener('click', toggleEdition);
$('file').addEventListener('change', async () => {
  const f = $('file').files?.[0];
  if (!f) return;
  try {
    state = validate(JSON.parse(await f.text()));
    resetStop();
    if (master) master.gain.value = state.master / 100;
    persist();
    setToast('IMPORTED JSON');
    renderDeck();
  } catch (err) {
    setToast(err.message.toUpperCase());
  } finally {
    $('file').value = '';
  }
});

// Initial render
syncChrome();
renderDeck();

try {
  const r = await fetch('drum.wasm');
  if (!r.ok) throw Error('Build drum.wasm first');
  const result = await WebAssembly.instantiate(await r.arrayBuffer());
  engine = result.instance.exports;
  syncLiveUI();
} catch (err) {
  setToast(`ENGINE: ${err.message.toUpperCase()}`);
}
