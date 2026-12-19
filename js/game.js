/* PEG'D — A Viperbot Game
 * Pinball meets Plinko. Vanilla canvas, custom physics, zero dependencies.
 */
(() => {
'use strict';

// ---------------------------------------------------------------- config
const W = 540, H = 960;                 // logical board size (9:16)
const TOTAL_BALLS = 50, STAGE_LEN = 10;
const RB = 10, RP = 7, RS = 10;         // ball / peg / special-peg radius
const GRAV = 1500, REST = 0.55, MAXV = 1500;
const RAIL_Y = 128, RAIL_MIN = 26, RAIL_MAX = W - 26;
const SS_TOP = 772, SS_BOT = 928, NSLOT = 7, SLOT_W = W / NSLOT;   // slot bar as drawn on screen (always visible)
let SLOT_TOP = SS_TOP, SLOT_BOT = SS_BOT;                           // where the slots sit in the world (moves down as boards grow)
let camY = 0, camExtra = 0, boardRows = 14, userScrolled = false, dropPending = null, scrollHintSeen = false;                         // camera scroll, its max, and current row count
let camX = 0, zoom = 1, zCap = 9;
const CAM_FOCUS = 400;                                              // screen height the camera tries to keep the ball at
const BASE_PTS = 10;

// FOLLOW-CAM ZOOM: 1 = no zoom, 1.4 = default, bigger = closer (max 2). Try it live without editing: add ?zoom=1.6 to the URL.
const ZOOM = 1.4;

// BALL PACE: 1 = original speed, 0.85 = a touch slower. Same physics and same paths, only the clock runs slower. Try ?pace=0.8 in the URL.
const PACE = Math.max(0.4, Math.min(1.5, +(new URLSearchParams(location.search).get('pace') || 0.85)));
const ZMAX = Math.max(1, Math.min(2, +(new URLSearchParams(location.search).get('zoom') || ZOOM)));

const STAGES = [
  { name: 'WARM-UP',       dudShared: true, pegx: 1, jackpot: 5,  slots: [1, 1, 1.5, 2, 2, 3],
    mix: { bumper: 2, gold: 2, boost: 1, warp: 2 } },
  { name: 'GETTING SPICY', dudShared: true, pegx: 1.5, jackpot: 6,  slots: [0.5, 1, 1.5, 2, 2, 3],
    mix: { bumper: 2, gold: 2, boost: 2, warp: 2 } },
  { name: 'DEAD ZONES',    dudShared: true, pegx: 2, jackpot: 7,  slots: [0, 0.5, 0.5, 1, 2, 3],
    mix: { bumper: 2, gold: 2, boost: 1, warp: 2, dud: 2 } },
  { name: 'NO MERCY',      dudShared: false, pegx: 5, jackpot: 8,  slots: [0, 0, 0.5, 1, 2, 3],
    mix: { bumper: 2, gold: 1, boost: 1, warp: 4, dud: 3 } },
  { name: "PEG'D",         dudShared: false, pegx: 10, jackpot: 10, slots: [0, 0, -2, 1, 2, 3],
    mix: { bumper: 2, gold: 2, boost: 1, warp: 2, dud: 2, sub: 2 } },
];

const TYPES = {
  normal: { color: '#52e3ff', glyph: '',  pts: BASE_PTS },
  bumper: { color: '#ff4fd8', glyph: '◎', pts: 20 },
  gold:   { color: '#ffd23f', glyph: '$', pts: 50 },
  boost:  { color: '#5dff9a', glyph: '+', pts: BASE_PTS },
  warp:   { color: '#b06bff', glyph: '◌', pts: BASE_PTS },
  dud:    { color: '#ff8a3d', glyph: '½', pts: BASE_PTS },
  sub:    { color: '#ff2a55', glyph: '−', pts: 0 },
};

const RANKS = [ // [min score, title] — placeholder ladder, tuned later
  [-Infinity, "PEG'D"], [0, 'ROOKIE'], [3000, 'PEGGER'], [8000, 'PEG LORD'],
  [16000, 'PEG LEGEND'], [30000, 'PEG GOD'],
];

const BANKRUPT_FROM = 45;               // from this ball on, one x0 slot becomes BANKRUPT
// What the Bank window announces. EVENTS are shown (highlighted) in the window before the ball they name;
// HAZARDS are repeated as reminders in every later window once they are live.
const EVENTS = [
  { ball: 41, title: 'THE FINALE', danger: false, text: 'In stage 5 the Bank prompt comes after every ball. Bank it now, or risk the next one.' },
  { ball: BANKRUPT_FROM, title: 'NEW: BANKRUPT SLOT', danger: true,
    text: 'One of the ×0 slots turns into BANKRUPT. Land it and your run ENDS: you leave with only your locked-in stage 1 cash. Bank now to keep everything.' },
];
const HAZARDS = [
  { from: 41, text: '−×2 slot is live: a big ball can cost you.' },
  { from: 41, text: 'Subtractor pegs are live: they eat base points.' },
  { from: BANKRUPT_FROM, text: 'BANKRUPT is live: one ×0 slot ends your run. You keep only your locked-in stage 1 cash.' },
];
const PEG_NEWS = { dud: 'Dud pegs appear: they halve your base. Touch one and ALL duds are disabled for that drop.', sub: 'Subtractor pegs appear: they eat base points.' };
const ACH = {
  pegd:    { name: "Got Peg'd — finish below zero" },
  jackpot: { name: 'Jackpot — land the center slot' },
  fullsend:{ name: 'Full Send — drop a ×4 ball' },
  warp3:   { name: 'Warp Speed — 3 warps in one drop' },
  survivor:{ name: 'Survivor — finish all 50 with stage 5 in the green' },
};

// ---------------------------------------------------------------- helpers
const $ = id => document.getElementById(id);
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fmt = n => (n < 0 ? '−$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US');   // all money gets a $
const PEG_RAISE = 1.15;                                                                      // from the first Bankrupt ball, peg values climb 15% every ball
const pegMult = n => STAGES[stageOf(n)].pegx * (n >= BANKRUPT_FROM ? Math.pow(PEG_RAISE, n - BANKRUPT_FROM + 1) : 1);
const pegValue = n => Math.round(BASE_PTS * pegMult(n));
const fmtMult = m => (m === 'bankrupt' ? 'BANKRUPT' : m < 0 ? '−×' + Math.abs(m) : '×' + m);
const store = {
  get(k, d) { try { const v = localStorage.getItem('pegd.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('pegd.' + k, JSON.stringify(v)); } catch (e) {} },
};
const params = new URLSearchParams(location.search);
const BOT = params.has('bot');
const SPEED = clamp(parseFloat(params.get('speed')) || 1, 1, 40);
const BASE_ROWS = 14;                                                      // stage 1 board (the original single screen)
const ROW_GAIN = params.has('rowgain') ? clamp(parseInt(params.get('rowgain')) || 0, 0, 12) : 5;   // extra rows per stage; ?rowgain=N to experiment

// ---------------------------------------------------------------- state
const canvas = $('c'), ctx = canvas.getContext('2d');
let scale = 1, dpr = 1, sprites = {};
let mode = 'splash';                    // splash | menu | aim | drop | landed | bank | over
let ballNo = 0, score = 0, games = store.get('games', 0);
let lb = store.get('lb', { banked: [], survived: [], losers: [] });
lb.losers = lb.losers || [];
['banked', 'survived'].forEach(k => {                  // negative runs live on the Losers board only
  const neg = lb[k].filter(e => e.score < 0);
  if (neg.length) { neg.forEach(e => lb.losers.push({ score: e.score, balls: e.balls, kind: k, t: e.t })); lb[k] = lb[k].filter(e => e.score >= 0); }
});
lb.losers.sort((a, b) => a.score - b.score); lb.losers.length = Math.min(lb.losers.length, 10);
scrollHintSeen = store.get('scrolled', false);
const BANKAT = parseInt(params.get('bankAt')) || 0; let botT = 0;
let ach = store.get('ach', {});
if (store.get('achv', 1) < 2) { delete ach.survivor; store.set('ach', ach); store.set('achv', 2); }   // Survivor's rule changed: one-time reset
let stage5Start = null, vault = 0;                  // vault = cash locked in after stage 1: Bankrupt can't take it
let pendingBoost = 0, tier = 1, base = 0, baseShown = 0;
let aimX = W / 2, aimDir = 1, ball = null, trail = [];
let slotVals = [], slotAnim = 0, landedSlot = -1, landedTimer = 0;
let hitCount = 0, warpCount = 0, boostedThisDrop = new Set();
let bankruptHit = false, tierLog = [], maxTier = 1, stuckEvents = 0, stuckX = 0, stuckY = 0, log = [], shake = 0, banner = { t: 0, text: '', sub: '' }, stuckT = 0, dropT = 0;
const particles = [], floats = [];
const pegs = [];
const dividers = [], ramps = [];

// board geometry
function buildBoard(rows) {
  boardRows = rows; pegs.length = 0; dividers.length = 0; ramps.length = 0;
  for (let r = 0; r < rows; r++) {
    const y = 196 + r * 40, even = r % 2 === 0;
    const n = even ? 11 : 10, x0 = even ? 25 : 50;
    for (let i = 0; i < n; i++) {
      if (even && (i === 0 || i === n - 1)) continue;   // no wall-wedge gaps narrower than the ball
      pegs.push({ x: x0 + i * 50, y, type: 'normal', flash: 0, cd: 0, pair: -1, spent: false, r: RP });
    }
  }
  // side deflectors: every 4th row a diagonal runs from the top of the edge peg up to the wall, alternating sides
  for (let r = 3, k = 0; r < rows - 1; r += 4, k++) {
    const y = 196 + r * 40 - RP, left = k % 2 === 0;
    ramps.push(left ? { x1: 50, y1: y, x2: 0, y2: y - 40 } : { x1: W - 50, y1: y, x2: W, y2: y - 40 });
  }
  SLOT_TOP = 196 + (rows - 1) * 40 + 56; SLOT_BOT = SLOT_TOP + (SS_BOT - SS_TOP);
  camExtra = SLOT_TOP - SS_TOP;
  for (let i = 1; i < NSLOT; i++) dividers.push({ x: i * SLOT_W, y1: SLOT_TOP, y2: SLOT_BOT });
}
buildBoard(BASE_ROWS);

// ---------------------------------------------------------------- audio
let AC = null, master = null, muted = store.get('muted', false);
function audio() {
  if (!AC) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    AC = new C(); master = AC.createGain(); master.gain.value = muted ? 0 : 0.22; master.connect(AC.destination);
  }
  if (AC.state === 'suspended') AC.resume();
  return AC;
}
function tone(freq, dur = 0.12, type = 'sine', vol = 0.5, slideTo = 0, delay = 0) {
  if (muted || BOT) return;
  const a = audio(); if (!a) return;
  const t = a.currentTime + delay, o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
}
// ---- iOS/Safari audio unlock + three-track music ---------------------------------
// Safari only allows sound after a real tap, and plays WebAudio silently while the
// ringer switch is off unless an HTML <audio> element has claimed the session first.
// Three looping songs, streamed (they are minutes long) and crossfaded by game state:
//   menu    - title menu and results screen
//   waiting - any idle time: ball sliding, bank prompts
//   drop    - from release until the ball has landed
// A missing file falls back to the next-closest song; no files means synth-only.
const TRACKS = {
  menu:    { url: 'assets/music/menu.mp3',    trim: 1.0,  order: ['menu', 'waiting', 'drop'] },
  waiting: { url: 'assets/music/waiting.mp3', trim: 0.93, order: ['waiting', 'menu', 'drop'] },
  drop:    { url: 'assets/music/drop.mp3',    trim: 1.1,  order: ['drop', 'waiting', 'menu'] },
};
// Landing stingers: one-shots that cut the song instantly, then hand back to the current mood.
const STINGERS = { bad: 'assets/sfx/land-bad.wav', good: 'assets/sfx/land-good.wav', jackpot: 'assets/sfx/land-jackpot.wav', zero: 'assets/sfx/land-zero.wav' };
const stingerBuf = {}; let stingerActive = false, lastStinger = null;
const MUSIC_LEVEL = 0.5, FADE = 0.12, CUT = 0.02;
const SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
let audioPrimed = false, mood = null, musicBus = null, curActive = null;
function setupMusic() {
  if (BOT || musicBus || !AC) return;
  musicBus = AC.createGain(); musicBus.gain.value = muted ? 0 : MUSIC_LEVEL; musicBus.connect(AC.destination);
  for (const k in TRACKS) {
    const t = TRACKS[k], el = new Audio();
    el.loop = true; el.preload = 'auto'; el.setAttribute('playsinline', ''); el.src = t.url;
    el.addEventListener('error', () => { t.failed = true; mood = null; updateMood(); });
    t.el = el; t.gain = AC.createGain(); t.gain.gain.value = 0;
    try { AC.createMediaElementSource(el).connect(t.gain); t.gain.connect(musicBus); } catch (e) { t.failed = true; }
    t.el.play().catch(() => {});                       // inside the tap: unlocks this element for later play()
  }
  for (const k in STINGERS) {                     // decode ahead so the stinger can fire with zero delay
    fetch(STINGERS[k]).then(r => r.ok ? r.arrayBuffer() : null)
      .then(d => d && AC.decodeAudioData(d)).then(b => { if (b) stingerBuf[k] = b; }).catch(() => {});
  }
  setTimeout(() => { mood = null; updateMood(); }, 150);
}
function playStinger(kind) {                      // returns false if unavailable, so the caller can fall back to synth
  if (!musicBus || !stingerBuf[kind] || muted) return false;
  const src = AC.createBufferSource(); src.buffer = stingerBuf[kind]; src.connect(musicBus);
  stingerActive = true; lastStinger = kind;
  src.onended = () => {
    stingerActive = false;
    if (mode === 'landed') afterLanding();     // the stinger finishing is what releases the next ball / bank prompt
    updateMood(true);                          // then back to whatever the game state calls for (Waiting)
  };
  src.start(0); updateMood(true);
  return true;
}
function wantedMood() {
  if (stingerActive) return 'stinger';
  if (mode === 'drop' || mode === 'landed') return 'drop';
  if (mode === 'splash' || mode === 'menu' || mode === 'over') return 'menu';
  return 'waiting';
}
function updateMood(force) {
  if (!musicBus || !audioPrimed) return;
  const want = (muted || document.hidden) ? null : wantedMood();
  if (want === mood && !force) return;
  mood = want;
  const active = want && TRACKS[want] && TRACKS[want].order.find(k => !TRACKS[k].failed);
  const tc = want === 'stinger' ? CUT : FADE;                 // stingers cut the song almost instantly
  // A song restarts from its beginning whenever it plays again. Mute / background is only a
  // pause (want === null), so that resumes in place; a stinger or another song ends the run.
  const fresh = want !== null && (active || null) !== curActive;
  if (want !== null) curActive = active || null;
  for (const k in TRACKS) {
    const t = TRACKS[k]; if (t.failed) continue;
    if (k === active) {
      t.token = (t.token || 0) + 1;
      if (fresh) { try { t.el.currentTime = 0; } catch (e) {} }
      if (t.el.paused) t.el.play().catch(() => {});
      t.gain.gain.setTargetAtTime(t.trim, AC.currentTime, tc);
    } else {
      t.gain.gain.setTargetAtTime(0, AC.currentTime, tc);
      const tok = t.token = (t.token || 0) + 1;
      setTimeout(() => { if (t.token === tok && !t.el.paused) t.el.pause(); }, 700);   // keeps its place for next time
    }
  }
}
function unlockAudio() {                      // call synchronously from a tap/click handler
  const a = audio();
  if (!audioPrimed) {
    audioPrimed = true;
    try { const el = new Audio(SILENT_WAV); el.setAttribute('playsinline', ''); el.play().catch(() => {}); } catch (e) {}
    try { if (a) { const src = a.createBufferSource(); src.buffer = a.createBuffer(1, 1, 22050); src.connect(a.destination); src.start(0); } } catch (e) {}
    setupMusic();
  }
}
document.addEventListener('visibilitychange', () => {       // no music while the app is in the background
  if (!AC) return;
  if (document.hidden) AC.suspend(); else AC.resume();
  updateMood(true);
});

const PENT = [0, 2, 4, 7, 9];
const note = i => 392 * Math.pow(2, (PENT[i % 5] + 12 * Math.floor(i / 5)) / 12);
const sfx = {
  hit()    { tone(note(Math.min(hitCount, 14)), 0.14, 'triangle', 0.35); },
  bumper() { tone(180, 0.18, 'square', 0.3, 520); tone(note(hitCount + 5), 0.12, 'triangle', 0.3); },
  gold()   { tone(1318, 0.1, 'sine', 0.4); tone(1760, 0.16, 'sine', 0.35, 0, 0.06); },
  boost()  { tone(440, 0.25, 'sawtooth', 0.18, 1320); },
  warp()   { tone(900, 0.2, 'sine', 0.35, 200); tone(200, 0.2, 'sine', 0.3, 900, 0.1); },
  bad()    { tone(220, 0.22, 'sawtooth', 0.28, 90); },
  drop()   { tone(700, 0.1, 'square', 0.15, 300); },
  good(m)  { const n = m >= 3 ? 5 : m >= 1.5 ? 3 : 2; for (let i = 0; i < n; i++) tone(note(i * 2 + 2), 0.2, 'triangle', 0.35, 0, i * 0.07); },
  meh()    { tone(260, 0.3, 'sine', 0.3, 180); },
  nope()   { tone(150, 0.5, 'sawtooth', 0.3, 50); tone(95, 0.55, 'square', 0.2, 40, 0.05); },
  stage()  { [0, 4, 7, 12].forEach((s, i) => tone(330 * Math.pow(2, s / 12), 0.3, 'triangle', 0.3, 0, i * 0.09)); },
};

// ---------------------------------------------------------------- sizing & sprites
function resize() {
  const view = $('view');
  const aw = view.clientWidth, ah = view.clientHeight - 6;
  scale = Math.max(0.2, Math.min(aw / W, ah / H));
  dpr = Math.min(window.devicePixelRatio || 1, 3);
  const cw = Math.floor(W * scale), ch = Math.floor(H * scale);
  canvas.style.width = cw + 'px'; canvas.style.height = ch + 'px';
  canvas.width = Math.floor(cw * dpr); canvas.height = Math.floor(ch * dpr);
  buildSprites(); buildBackground();
}
function pegSprite(color, r, glyph) {
  const S = scale * dpr * ZMAX, pad = r * 3.2, size = Math.ceil((r + pad) * 2 * S);
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), m = size / 2;
  g.scale(S, S); g.translate(m / S, m / S);
  const glow = g.createRadialGradient(0, 0, r * 0.4, 0, 0, r * 3);
  glow.addColorStop(0, color + '88'); glow.addColorStop(1, color + '00');
  g.fillStyle = glow; g.beginPath(); g.arc(0, 0, r * 3, 0, 7); g.fill();
  g.fillStyle = color + '55'; g.beginPath(); g.arc(2.2, 3.4, r, 0, 7); g.fill();       // cylinder side
  g.strokeStyle = color + '99'; g.lineWidth = r * 0.9; g.beginPath(); g.moveTo(0, 0); g.lineTo(2.2, 3.4); g.stroke();
  const top = g.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r);
  top.addColorStop(0, '#ffffff'); top.addColorStop(0.35, color); top.addColorStop(1, color + 'cc');
  g.fillStyle = top; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill();
  if (glyph) {
    g.fillStyle = '#01112a'; g.font = '900 ' + Math.round(r * 1.25) + 'px Orbitron, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(glyph, 0, 0.5);
  }
  return { c, half: size / 2 / S };
}
function buildSprites() {
  sprites = {};
  for (const k in TYPES) sprites[k] = pegSprite(TYPES[k].color, k === 'normal' ? RP : RS, TYPES[k].glyph);
  const S = scale * dpr * ZMAX, size = Math.ceil(RB * 6 * S);
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); g.scale(S, S); g.translate(size / 2 / S, size / 2 / S);
  const glow = g.createRadialGradient(0, 0, 2, 0, 0, RB * 3);
  glow.addColorStop(0, '#9bf0ff77'); glow.addColorStop(1, '#52e3ff00');
  g.fillStyle = glow; g.beginPath(); g.arc(0, 0, RB * 3, 0, 7); g.fill();
  const b = g.createRadialGradient(-3, -4, 1, 0, 0, RB);
  b.addColorStop(0, '#ffffff'); b.addColorStop(0.3, '#bdf3ff'); b.addColorStop(0.75, '#3a9fc4'); b.addColorStop(1, '#bff6ff');
  g.fillStyle = b; g.beginPath(); g.arc(0, 0, RB, 0, 7); g.fill();
  g.strokeStyle = '#ffffffcc'; g.lineWidth = 1.2; g.stroke();
  g.fillStyle = '#ffffffcc'; g.beginPath(); g.ellipse(-3.2, -4, 2.4, 1.4, -0.7, 0, 7); g.fill();
  sprites.ball = { c, half: size / 2 / S };
}
let bg = null;
function buildBackground() {
  const S = scale * dpr; bg = document.createElement('canvas');
  bg.width = Math.floor(W * S); bg.height = Math.floor(H * S);
  const g = bg.getContext('2d'); g.scale(S, S);
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, '#04244a'); gr.addColorStop(0.5, '#021733'); gr.addColorStop(1, '#010c1c');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  g.strokeStyle = '#2aa9d422'; g.lineWidth = 1.2; g.beginPath();   // faint circuit traces
  const seed = [[0, 160, 70, 160, 95, 185, 95, 330], [W, 420, W - 60, 420, W - 80, 440, W - 80, 560],
                [0, 600, 50, 600, 70, 620, 70, 700], [W, 220, W - 45, 220, W - 65, 240, W - 65, 300]];
  seed.forEach(p => { g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); });
  g.stroke();
  const v = g.createRadialGradient(W / 2, H * 0.45, H * 0.25, W / 2, H * 0.45, H * 0.8);
  v.addColorStop(0, '#0000'); v.addColorStop(1, '#000a'); g.fillStyle = v; g.fillRect(0, 0, W, H);
}

// ---------------------------------------------------------------- game flow
function stageOf(n) { return Math.min(STAGES.length - 1, Math.floor((n - 1) / STAGE_LEN)); }

function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

function pickSpecials(st) {
  pegs.forEach(p => { p.type = 'normal'; p.pair = -1; p.cd = 0; p.spent = false; });
  const pool = pegs.filter(p => p.y > 230 && p.y < pegs[pegs.length - 1].y - 10);
  const chosen = [];
  const free = (p, d) => chosen.every(c => Math.hypot(c.x - p.x, c.y - p.y) > d);
  const take = (d, far) => {
    for (let tries = 0; tries < 200; tries++) {
      const p = pool[Math.floor(Math.random() * pool.length)];
      if (p.type === 'normal' && free(p, d) && (!far || Math.hypot(far.x - p.x, far.y - p.y) > 180)) { chosen.push(p); return p; }
    }
    return null;
  };
  const f = boardRows / BASE_ROWS, mix = {};
  for (const type in st.mix) mix[type] = type === 'warp' ? 2 * Math.max(1, Math.round(st.mix.warp / 2 * f)) : Math.max(1, Math.round(st.mix[type] * f));
  for (const type in mix) {
    if (type === 'warp') {
      for (let k = 0; k < mix.warp / 2; k++) {
        const a = take(75); if (!a) continue; a.type = 'warp';
        const b = take(75, a); if (!b) { a.type = 'normal'; continue; }
        b.type = 'warp'; a.pair = pegs.indexOf(b); b.pair = pegs.indexOf(a);
      }
    } else for (let k = 0; k < mix[type]; k++) { const p = take(75); if (p) p.type = type; }
  }
}

function setupBall() {
  ballNo++;
  const si = stageOf(ballNo), st = STAGES[si];
  if ((ballNo - 1) % STAGE_LEN === 0) {
    banner = { t: 2.2, text: 'STAGE ' + (si + 1), sub: st.name + '  ·  PEGS ' + fmt(pegValue(ballNo)) };
    if (ballNo > 1) sfx.stage();
    renderStageList();
  }
  const others = shuffle(st.slots.slice());
  slotVals = others.slice(0, 3).concat([st.jackpot], others.slice(3));
  if (ballNo >= BANKRUPT_FROM) {                                  // one of the x0 slots turns into BANKRUPT
    const zeros = slotVals.map((v, i) => v === 0 ? i : -1).filter(i => i >= 0);
    if (zeros.length) slotVals[zeros[Math.floor(Math.random() * zeros.length)]] = 'bankrupt';
  }
  slotAnim = 0.45;
  if ((ballNo - 1) % STAGE_LEN === 0 || !pegs.length) buildBoard(BASE_ROWS + ROW_GAIN * si);
  pickSpecials(st);
  if (ballNo === 4 * STAGE_LEN + 1) stage5Start = score;     // score going into stage 5
  tier = 1 + pendingBoost; pendingBoost = 0;
  base = 0; baseShown = 0; hitCount = 0; warpCount = 0; boostedThisDrop.clear();
  ball = null; trail = []; landedSlot = -1; dropT = 0; stuckT = 0;
  aimX = rnd(RAIL_MIN + 40, RAIL_MAX - 40); aimDir = Math.random() < 0.5 ? -1 : 1;
  mode = 'aim'; userScrolled = false; dropPending = null; bankruptHit = false;
  maxTier = Math.max(maxTier, tier); tierLog.push(tier);
  updateSide();
}

function enterMenu() {
  unlockAudio();
  mode = 'menu';
  $('over').classList.add('hidden'); $('bank').classList.add('hidden');
  $('splash').classList.remove('hidden'); $('tapGroup').classList.add('hidden'); $('menuGroup').classList.remove('hidden');
  updateSide(); mood = null; updateMood();
}

function startGame() {
  unlockAudio();
  score = 0; ballNo = (params.has('debug') && parseInt(params.get('skipto')) > 1) ? parseInt(params.get('skipto')) - 1 : 0;   // skipto: test-only
  pendingBoost = 0; log = []; stage5Start = null; vault = 0;
  $('splash').classList.add('hidden'); $('over').classList.add('hidden'); $('bank').classList.add('hidden');
  setupBall();
}

function drop() {
  if (mode !== 'aim' || dropPending) return;
  if (camY > 3) { dropPending = { x: aimX }; userScrolled = false; return; }   // scrolled away: lock the aim, glide up, then release
  release(aimX);
}
function release(x) {
  mode = 'drop'; zCap = 9;
  if (tier >= 4) unlock('fullsend');           // earned by actually dropping the x4+ ball, not by aiming it
  ball = { x, y: RAIL_Y + 6, vx: rnd(-12, 12), vy: 40 };
  sfx.drop();
}

function pegHit(p, nx, ny, speed) {
  const t = TYPES[p.type];
  p.flash = 1; hitCount++;
  const px = pegMult(ballNo);          // peg values scale up each stage
  let pts = Math.round(t.pts * px * tier);
  switch (p.type) {
    case 'bumper': ball.vx += nx * 650; ball.vy += ny * 650; sfx.bumper(); burst(p.x, p.y, t.color, 12); break;
    case 'gold': sfx.gold(); burst(p.x, p.y, t.color, 14); floatText(p.x, p.y - 14, fmt(pts), t.color); break;
    case 'boost':
      if (boostedThisDrop.size === 0) {                  // first boost this drop: chain up one tier
        pendingBoost = tier;                              // next ball = tier + 1
        floatText(p.x, p.y - 14, 'NEXT BALL ×' + (tier + 1), t.color); burst(p.x, p.y, t.color, 14);
      }
      boostedThisDrop.add(p);
      sfx.boost(); break;
    case 'warp': if (p.cd <= 0) doWarp(p); break;
    case 'dud':
      if (p.spent) { sfx.hit(); break; }                // already fired this drop: acts like a plain peg
      p.spent = true;
      if (STAGES[stageOf(ballNo)].dudShared) for (const q of pegs) if (q.type === 'dud') q.spent = true;   // early stages: one dud disables them all this drop
      base = Math.round(base / 2); pts = 0; sfx.bad(); burst(p.x, p.y, t.color, 10);
      floatText(p.x, p.y - 14, fmt(Math.max(0, base)), t.color); break;   // shows the base you're left with, as a plain $ amount
    case 'sub':
      pts = -Math.round(50 * px * tier); sfx.bad(); burst(p.x, p.y, t.color, 12);
      floatText(p.x, p.y - 14, fmt(pts), t.color); break;
    default: sfx.hit();
  }
  base += pts;
  if (p.type === 'normal' || p.type === 'warp') burst(p.x, p.y, t.color, 3);
}

function doWarp(p) {
  const q = pegs[p.pair]; if (!q) return;
  const sp = Math.hypot(ball.vx, ball.vy) || 1, ux = ball.vx / sp, uy = ball.vy / sp;
  burst(p.x, p.y, '#b06bff', 16);
  ball.x = q.x + ux * (RB + RS + 3); ball.y = q.y + uy * (RB + RS + 3);
  p.cd = q.cd = 0.5; q.flash = 1; trail = [];
  burst(q.x, q.y, '#b06bff', 16); sfx.warp();
  if (++warpCount >= 3) unlock('warp3');
}

function collide(ball, cx, cy, cr, rest) {
  const dx = ball.x - cx, dy = ball.y - cy, rr = RB + cr, d2 = dx * dx + dy * dy;
  if (d2 >= rr * rr) return null;
  const d = Math.sqrt(d2) || 0.001, nx = dx / d, ny = dy / d;
  ball.x = cx + nx * rr; ball.y = cy + ny * rr;
  const vn = ball.vx * nx + ball.vy * ny;
  if (vn < 0) {
    ball.vx -= (1 + rest) * vn * nx; ball.vy -= (1 + rest) * vn * ny;
    ball.vx += rnd(-6, 6);                           // tiny chaos so nothing balances forever
    return { nx, ny, speed: -vn };
  }
  return null;
}

function physicsStep(dt) {
  ball.vy += GRAV * dt;
  const sp = Math.hypot(ball.vx, ball.vy);
  if (sp > MAXV) { ball.vx *= MAXV / sp; ball.vy *= MAXV / sp; }
  ball.x += ball.vx * dt; ball.y += ball.vy * dt;
  if (ball.x < RB) { ball.x = RB; ball.vx = Math.abs(ball.vx) * 0.6; }
  if (ball.x > W - RB) { ball.x = W - RB; ball.vx = -Math.abs(ball.vx) * 0.6; }
  if (ball.y < RB) { ball.y = RB; ball.vy = Math.abs(ball.vy) * 0.5; }
  if (mode === 'drop') {
    for (let i = 0; i < pegs.length; i++) {
      const p = pegs[i];
      if (Math.abs(p.x - ball.x) > 30 || Math.abs(p.y - ball.y) > 30) continue;
      const h = collide(ball, p.x, p.y, p.type === 'normal' ? RP : RS, REST);
      if (h && h.speed > 70) pegHit(p, h.nx, h.ny, h.speed);
    }
    for (const rp of ramps) {
      if (Math.abs(rp.y1 - 20 - ball.y) > 60) continue;
      const ex = rp.x2 - rp.x1, ey = rp.y2 - rp.y1, t = clamp(((ball.x - rp.x1) * ex + (ball.y - rp.y1) * ey) / (ex * ex + ey * ey), 0, 1);
      collide(ball, rp.x1 + ex * t, rp.y1 + ey * t, 0, 0.45);
    }
    if (ball.y > SLOT_TOP - 30) {
      for (const d of dividers) {
        const cy = clamp(ball.y, d.y1, d.y2);
        collide(ball, d.x, cy, 2.5, 0.35);
      }
    }
    if (ball.y > SLOT_TOP + 26) land();
  } else {                                           // settling inside the slot
    for (const d of dividers) collide(ball, d.x, clamp(ball.y, d.y1, d.y2), 2.5, 0.2);
    if (ball.y > SLOT_BOT - RB) { ball.y = SLOT_BOT - RB; ball.vy = -Math.abs(ball.vy) * 0.3; ball.vx *= 0.8; }
  }
}

function land() {
  const slot = clamp(Math.floor(ball.x / SLOT_W), 0, NSLOT - 1), m = slotVals[slot];
  landedSlot = slot; mode = 'landed'; landedTimer = 1.25;
  if (boostedThisDrop.size === 0) pendingBoost = 0;        // missed a boost peg: chain breaks
  const bust = m === 'bankrupt';
  const result = bust ? Math.min(score, vault) - score : Math.round(base * m);     // bankrupt wipes everything except the stage 1 vault
  score += result; bankruptHit = bust;
  const cx = slot * SLOT_W + SLOT_W / 2;
  floatText(cx, SLOT_TOP - 20, fmt(result), result < 0 ? '#ff4f6d' : m >= 5 ? '#ffd23f' : '#9bf0ff', 1.4, 30);
  burst(cx, SLOT_TOP + 30, result < 0 ? '#ff4f6d' : m >= 5 ? '#ffd23f' : '#52e3ff', 26);
  shake = bust ? 26 : result < 0 || m >= 5 ? 14 : 6;
  if (bust) floatText(cx, SLOT_TOP - 58, 'BANKRUPT', '#ff1744', 2, 28);
  const kind = bust ? 'bad' : slot === 3 ? 'jackpot' : (m < 0 || (m > 0 && m < 1)) ? 'bad' : m === 0 ? 'zero' : 'good';
  if (playStinger(kind)) landedTimer = stingerBuf[kind].duration + 1.5;      // safety net only; normally released by onended
  else if (bust || m < 0) sfx.nope(); else if (m === 0 || m < 1) sfx.meh(); else sfx.good(m);
  if (slot === 3) unlock('jackpot');
  log.unshift({ n: ballNo, base, m, result }); if (log.length > 10) log.pop();
  updateSide();
}

function afterLanding() {
  if (bankruptHit) return endGame('bankrupt');          // the run is over: you leave with nothing
  if (ballNo >= TOTAL_BALLS) return endGame('survived');
  if (ballNo % STAGE_LEN === 0 || ballNo > 4 * STAGE_LEN) return showBank();   // every 10th, then every ball in the last stage
  setupBall();
}

function stageChanges(si) {                  // auto-generated from the stage data, so it never goes stale when we retune
  const a = STAGES[si - 1], b = STAGES[si], out = [];
  if (ROW_GAIN > 0) out.push('Board grows to ' + (BASE_ROWS + ROW_GAIN * si) + ' rows.');
  if (a.pegx !== b.pegx) out.push('Pegs are worth more: ' + fmt(BASE_PTS * a.pegx) + ' → ' + fmt(BASE_PTS * b.pegx) + ' each.');
  if (a.jackpot !== b.jackpot) out.push('Center jackpot rises: ' + fmtMult(a.jackpot) + ' → ' + fmtMult(b.jackpot) + '.');
  const cnt = arr => arr.reduce((m, v) => (m[v] = (m[v] || 0) + 1, m), {});
  const ca = cnt(a.slots), cb = cnt(b.slots), gone = [], came = [];
  for (const k in ca) for (let n = 0; n < ca[k] - (cb[k] || 0); n++) gone.push(+k);
  for (const k in cb) for (let n = 0; n < cb[k] - (ca[k] || 0); n++) came.push(+k);
  gone.sort((x, y) => y - x); came.sort((x, y) => y - x);
  if (came.length) out.push('Slots change: ' + came.map((v, n) => fmtMult(gone[n]) + ' → ' + fmtMult(v)).join(', ') + '.');
  if (a.dudShared && !b.dudShared) out.push('Duds act separately now: every dud you touch halves your base.');
  for (const t in b.mix) if (!(t in a.mix) && PEG_NEWS[t]) out.push(PEG_NEWS[t]);
  return out;
}

function showBank() {
  mode = 'bank';
  if (ballNo === STAGE_LEN) vault = Math.max(0, score);                 // stage 1 is guaranteed
  const free = ballNo === STAGE_LEN;                                     // stage 1 window: nothing to bank yet, just the explanation
  const N = ballNo + 1, last = ballNo > 4 * STAGE_LEN, nextSt = STAGES[stageOf(N)];
  $('bankScore').textContent = fmt(score); $('bankScore').classList.toggle('neg', score < 0);
  $('bankTitle').textContent = last ? 'BANK IT?' : 'STAGE ' + (stageOf(ballNo) + 1) + ' CLEARED';
  $('bankSub').textContent = last
    ? 'Ball ' + ballNo + '/' + TOTAL_BALLS + ' done. ' + (TOTAL_BALLS - ballNo) + ' to go.'
    : 'Next up: stage ' + (stageOf(N) + 1) + ' — ' + nextSt.name;
  const notes = [];
  if ((N - 1) % STAGE_LEN === 0) stageChanges(stageOf(N)).forEach(t => notes.push({ t, remind: false }));
  HAZARDS.filter(h => h.from < N).forEach(h => notes.push({ t: h.text, remind: true }));
  if (N >= BANKRUPT_FROM) notes.push({ t: 'Peg values climb 15% every ball: ' + fmt(pegValue(N - 1)) + ' → ' + fmt(pegValue(N)) + ' each.', remind: N > BANKRUPT_FROM });
  if (!free && vault > 0) notes.push({ t: 'Locked in: ' + fmt(vault) + '. Bankrupt can\'t take it.', remind: true });
  const ev = free ? [{ title: fmt(vault) + ' LOCKED IN', text: 'Everything you made in stage 1 is guaranteed. Whatever happens from here, even Bankrupt, you walk away with it. Banking opens after stage 2.', danger: false }] : EVENTS.filter(e => e.ball === N);
  const al = $('bankAlert');
  al.classList.toggle('hidden', !ev.length);
  if (ev.length) { $('bankAlertTitle').textContent = ev[0].title; $('bankAlertText').textContent = ev[0].text; al.classList.toggle('gold', !ev[0].danger); }
  const ul = $('bankNotes'); ul.innerHTML = '';
  notes.forEach(n => { const li = document.createElement('li'); li.textContent = n.t; if (n.remind) li.className = 'remind'; ul.appendChild(li); });
  ul.classList.toggle('hidden', !notes.length);
  $('bankBtn').textContent = 'BANK ' + fmt(score); $('bankBtn').classList.toggle('hidden', free);
  $('bankHint').classList.toggle('hidden', free); $('keepBtn').textContent = free ? 'CONTINUE' : 'KEEP GOING'; $('keepBtn').classList.toggle('ghost', !free);
  $('bank').classList.remove('hidden'); updateSide();
  if (params.has('debug')) (window.__bankLog = window.__bankLog || []).push({ after: ballNo, alert: ev[0] ? ev[0].title : null, notes: notes.map(n => n.t) });
}
function doBank() { if (mode !== 'bank' || ballNo === STAGE_LEN) return; $('bank').classList.add('hidden'); endGame('banked'); }
function doKeep() { if (mode !== 'bank') return; $('bank').classList.add('hidden'); setupBall(); }

function endGame(kind) {
  mode = 'over'; games++; store.set('games', games);
  const bust = kind === 'bankrupt';
  if (score < 0) unlock('pegd');
  if (kind === 'survived' && stage5Start !== null && score > stage5Start) unlock('survivor');   // stage 5 was a net gain
  let entry = null, pos = 0;
  const lose = score < 0, key = (lose || bust) ? 'losers' : kind;   // negative or bankrupt (with its take-home) -> Losers
  if (key) {
    const list = lb[key]; entry = { score, balls: ballNo, kind, t: Date.now() };
    list.push(entry); list.sort(key === 'losers' ? (a, b) => a.score - b.score : (a, b) => b.score - a.score);
    pos = list.indexOf(entry) + 1; if (list.length > 10) list.length = 10;
    store.set('lb', lb);
  }
  let rank = RANKS[0][1];
  for (const [min, name] of RANKS) if (score >= min) rank = name;
  if (bust) rank = score > 0 ? 'ONLY THE VAULT' : 'LEFT WITH NOTHING';
  $('endKind').textContent = bust ? 'BANKRUPT AT BALL ' + ballNo : kind === 'banked' ? 'BANKED AT BALL ' + ballNo : 'SURVIVED ALL ' + TOTAL_BALLS;
  const fs = $('finalScore'); fs.textContent = fmt(score); fs.classList.toggle('neg', score < 0 || bust);
  $('rank').textContent = rank;
  $('boardPos').textContent = !key ? 'No score recorded' : pos <= 10 ? '#' + pos + ' on the ' + (key === 'losers' ? 'LOSERS' : kind === 'banked' ? 'BANKED' : 'SURVIVED') + ' board' : '';
  const nb = $('newBest'); nb.textContent = lose ? 'WORST RUN YET' : 'NEW #1'; nb.classList.toggle('neg', lose);
  nb.classList.toggle('hidden', !key || pos !== 1 || (key === 'losers' && !lose));
  renderBoard($('overSurvived'), 'survived', 3, key === 'survived' ? entry : null, false);
  renderBoard($('overBanked'), 'banked', 3, key === 'banked' ? entry : null, false);
  renderBoard($('overLosers'), 'losers', 3, key === 'losers' ? entry : null, false);
  renderAch($('achList'));
  $('over').classList.remove('hidden');
  updateSide();
}

function unlock(id) {
  if (ach[id]) return;
  ach[id] = true; store.set('ach', ach);
  const t = $('toast'); t.textContent = '★ ' + ACH[id].name; t.classList.remove('hidden');
  t.style.animation = 'none'; void t.offsetWidth; t.style.animation = '';
  clearTimeout(unlock.h); unlock.h = setTimeout(() => t.classList.add('hidden'), 3000);
  renderAch($('achSide'));
}

// ---------------------------------------------------------------- fx
function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, s = rnd(40, 240);
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rnd(0.3, 0.7), max: 0.7, color });
  }
  if (particles.length > 400) particles.splice(0, particles.length - 400);
}
function floatText(x, y, text, color, life = 0.9, size = 16) { floats.push({ x, y, text, color, life, max: life, size }); }

// ---------------------------------------------------------------- update
function update(dt) {
  updateMood();
  // camera: follow the ball down, hold at the slots while it lands, glide back up for the next ball
  let camT = 0, zT = 1, cxT = 0;
  if (mode === 'drop' && ball) {                      // zoom in on the ball; pull back out before the slots so they line up
    zCap = Math.min(zCap, 1 + (ZMAX - 1) * clamp((SLOT_TOP - 110 - ball.y) / 120, 0, 1)); zT = zCap;   // only ever zooms out during a drop
    cxT = clamp(ball.x - W / (2 * zoom), 0, W - W / zoom);
  }
  zoom += (zT - zoom) * Math.min(1, dt * (zT < zoom ? 14 : 7));
  camX += (cxT - camX) * Math.min(1, dt * (mode === 'drop' ? 9 : 12));
  camX = clamp(camX, 0, W - W / zoom);
  if (mode === 'drop' && ball) camT = ball.y - CAM_FOCUS / zoom; else if (mode === 'landed') camT = camExtra;
  else if (mode === 'aim' && userScrolled && !dropPending) camT = camY;        // player is looking around: hands off
  camT = clamp(camT, 0, camExtra);
  camY += (camT - camY) * Math.min(1, dt * (mode === 'drop' ? 10 : mode === 'landed' ? 6 : 14));
  if (mode === 'drop' && ball) camY = clamp(camY, ball.y - 640 / zoom, ball.y - 180 / zoom);   // never lose the ball
  camY = clamp(camY, 0, camExtra);
  for (const p of pegs) { p.flash = Math.max(0, p.flash - dt * 3.5); p.cd = Math.max(0, p.cd - dt); }
  if (shake > 0) shake = Math.max(0, shake - dt * 40);
  if (banner.t > 0) banner.t -= dt;
  if (slotAnim > 0) slotAnim -= dt;
  baseShown += (base - baseShown) * Math.min(1, dt * 14);

  if (mode === 'aim') {
    if (!dropPending) {                                  // the aim freezes the moment DROP is pressed
      const spd = 240 * (1 + 0.3 * (tier - 1));          // no cap: high tiers become a blur
      aimX += aimDir * spd * dt;
      if (aimX > RAIL_MAX) { aimX = RAIL_MAX; aimDir = -1; }
      if (aimX < RAIL_MIN) { aimX = RAIL_MIN; aimDir = 1; }
      if (BOT) { dropT += dt; if (dropT > 0.15 + Math.random() * 0.4) drop(); }
    } else if (camY <= 3) { const x = dropPending.x; dropPending = null; release(x); }   // camera is back at the rail: let go
  } else if (mode === 'bank') {
    if (BOT) { botT += dt; if (botT > 0.2) { botT = 0; ballNo === BANKAT ? doBank() : doKeep(); } }
  } else if (mode === 'drop' || mode === 'landed') {
    const pdt = dt * (mode === 'drop' ? PACE : 1), steps = Math.ceil(pdt / (1 / 240)), h = pdt / steps;   // same physics, just played slower
    for (let i = 0; i < steps; i++) physicsStep(h);
    if (mode === 'drop') {
      // anti-stuck: if the ball barely moved for ~0.5s, shove it away from the nearest wall
      if (Math.hypot(ball.x - stuckX, ball.y - stuckY) > 8) { stuckX = ball.x; stuckY = ball.y; stuckT = 0; }
      else stuckT += dt;
      if (stuckT > 0.5) {
        const dir = ball.x < W / 2 ? 1 : -1;
        ball.vx = dir * rnd(140, 260); ball.vy = -rnd(120, 220); stuckT = 0; stuckEvents++;
      }
      if (mode === 'drop' && (trail.length === 0 || Math.hypot(trail[0].x - ball.x, trail[0].y - ball.y) > 4))
        { trail.unshift({ x: ball.x, y: ball.y }); if (trail.length > 16) trail.pop(); }
    }
    if (mode === 'landed') { landedTimer -= dt; if (landedTimer <= 0) afterLanding(); }
  }
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i]; p.life -= dt; if (p.life <= 0) { particles.splice(i, 1); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.96; p.vy = p.vy * 0.96 + 220 * dt;
  }
  for (let i = floats.length - 1; i >= 0; i--) {
    const f = floats[i]; f.life -= dt; f.y -= 34 * dt; if (f.life <= 0) floats.splice(i, 1);
  }
}

// ---------------------------------------------------------------- draw
function slotColor(m) {
  if (m === 'bankrupt') return '#ff1744';
  return m < 0 ? '#ff2a55' : m === 0 ? '#ff6a4d' : m < 1 ? '#ff9a3d' : m >= 5 ? '#ffd23f' : m >= 2 ? '#5dff9a' : '#52e3ff';
}
function drawSprite(s, x, y) { ctx.drawImage(s.c, x - s.half, y - s.half, s.half * 2, s.half * 2); }

function draw(time) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bg, 0, 0, canvas.width, canvas.height);
  const S = scale * dpr;
  const sx = shake ? rnd(-shake, shake) * 0.3 : 0, sy = shake ? rnd(-shake, shake) * 0.3 : 0;
  const screenLayer = () => ctx.setTransform(S, 0, 0, S, sx * S, sy * S);
  const worldLayer = () => ctx.setTransform(S * zoom, 0, 0, S * zoom, (sx - camX * zoom) * S, (sy - camY * zoom) * S);

  // ---- world layer, part 1: rail, aim guide, pegs (these scroll)
  worldLayer();
  ctx.strokeStyle = '#52e3ff55'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(RAIL_MIN - 8, RAIL_Y); ctx.lineTo(RAIL_MAX + 8, RAIL_Y); ctx.stroke();
  ctx.strokeStyle = '#52e3ff'; ctx.lineWidth = 1; ctx.beginPath();
  ctx.moveTo(RAIL_MIN - 8, RAIL_Y); ctx.lineTo(RAIL_MAX + 8, RAIL_Y); ctx.stroke();
  if (mode === 'aim') {
    ctx.save(); ctx.setLineDash([3, 9]); ctx.strokeStyle = '#9bf0ff44'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(aimX, RAIL_Y + 14); ctx.lineTo(aimX, SLOT_TOP); ctx.stroke(); ctx.restore();
  }
  ctx.lineCap = 'round';
  for (const rp of ramps) {
    const vy = rp.y1 - camY; if (vy < -60 || vy > H / zoom + 60) continue;
    ctx.strokeStyle = '#52e3ff44'; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(rp.x1, rp.y1); ctx.lineTo(rp.x2, rp.y2); ctx.stroke();
    ctx.strokeStyle = '#9bf0ff'; ctx.lineWidth = 2; ctx.stroke();
  }
  for (const p of pegs) {
    const vy = p.y - camY; if (vy < -24 || vy > H / zoom + 24) continue;          // off-screen: skip
    const spr = sprites[p.type];
    if (p.type !== 'normal') {
      const pulse = 0.5 + 0.5 * Math.sin(time / 260 + p.x);
      ctx.globalAlpha = p.spent ? 0.28 : 0.5 + 0.5 * pulse; drawSprite(spr, p.x, p.y); ctx.globalAlpha = 1;
    } else drawSprite(spr, p.x, p.y);
    if (p.flash > 0) {
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = p.flash;
      ctx.fillStyle = TYPES[p.type].color; ctx.beginPath(); ctx.arc(p.x, p.y, (p.type === 'normal' ? RP : RS) * (1.4 + (1 - p.flash)), 0, 7); ctx.fill();
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }
  }

  // ---- screen layer: header fade + fixed slot bar (pegs scroll underneath both)
  screenLayer();
  const hg = ctx.createLinearGradient(0, 0, 0, 128);
  hg.addColorStop(0, '#04244aff'); hg.addColorStop(0.72, '#04244af0'); hg.addColorStop(1, '#04244a00');
  ctx.fillStyle = hg; ctx.fillRect(0, 0, W, 128);
  const bgp = ctx.createLinearGradient(0, SS_TOP - 46, 0, SS_TOP);
  bgp.addColorStop(0, '#010c1c00'); bgp.addColorStop(1, '#010c1cff');
  ctx.fillStyle = bgp; ctx.fillRect(0, SS_TOP - 46, W, 46);
  ctx.fillStyle = '#010c1c'; ctx.fillRect(0, SS_TOP, W, H - SS_TOP);
  const labelFlicker = slotAnim > 0;
  for (let i = 0; i < NSLOT; i++) {
    const x = i * SLOT_W, m = slotVals[i] ?? 1, col = slotColor(m);
    const g = ctx.createLinearGradient(0, SS_TOP, 0, SS_BOT);
    g.addColorStop(0, col + '10'); g.addColorStop(1, col + (landedSlot === i ? 'aa' : '40'));
    ctx.fillStyle = g; ctx.fillRect(x + 2, SS_TOP, SLOT_W - 4, SS_BOT - SS_TOP);
    ctx.fillStyle = col; ctx.fillRect(x + 6, SS_BOT - 3, SLOT_W - 12, 3);
    const shown = labelFlicker ? STAGES[0].slots[Math.floor(time / 55 + i) % 6] : m;
    ctx.font = '900 ' + (i === 3 ? 26 : 22) + 'px Orbitron, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.shadowColor = col; ctx.shadowBlur = 12; ctx.fillStyle = labelFlicker ? '#9bf0ff' : col;
    if (m === 'bankrupt' && !labelFlicker) {                    // BANKRUPT: pulsing red slot, two-line label
      const pul = 0.5 + 0.5 * Math.sin(time / 170);
      ctx.fillStyle = 'rgba(255,23,68,' + (0.18 + 0.22 * pul) + ')'; ctx.fillRect(x + 2, SS_TOP, SLOT_W - 4, SS_BOT - SS_TOP);
      ctx.font = '900 14px Orbitron, sans-serif'; ctx.fillStyle = '#ff5a78'; ctx.shadowColor = '#ff1744'; ctx.shadowBlur = 14;
      ctx.fillText('BANK', x + SLOT_W / 2, SS_TOP + 66); ctx.fillText('RUPT', x + SLOT_W / 2, SS_TOP + 86);
    } else ctx.fillText(labelFlicker ? fmtMult(shown) : fmtMult(m), x + SLOT_W / 2, SS_TOP + 80);
    ctx.shadowBlur = 0;
  }
  ctx.strokeStyle = '#52e3ff'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.shadowColor = '#52e3ff'; ctx.shadowBlur = 10;
  for (const d of dividers) { ctx.beginPath(); ctx.moveTo(d.x, SS_TOP); ctx.lineTo(d.x, SS_BOT); ctx.stroke(); }
  ctx.shadowBlur = 0;
  if (camExtra > 0 && (mode === 'aim' || mode === 'drop' || mode === 'landed')) {        // scroll position
    const top = 140, bot = SS_TOP - 18, th = 46, ty = top + (bot - top - th) * (camY / camExtra);
    ctx.fillStyle = '#52e3ff22'; ctx.fillRect(W - 8, top, 3, bot - top);
    ctx.fillStyle = '#9bf0ffcc'; ctx.fillRect(W - 8, ty, 3, th);
  }
  if (!scrollHintSeen && camExtra > 0 && mode === 'aim' && !dropPending) {
    ctx.globalAlpha = 0.55 + 0.35 * Math.sin(time / 300); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '700 12px Orbitron, sans-serif'; ctx.fillStyle = '#9bf0ff'; ctx.shadowColor = '#52e3ff'; ctx.shadowBlur = 8;
    ctx.fillText('DRAG OR SCROLL TO LOOK AHEAD', W / 2, SS_TOP - 62);
    ctx.shadowBlur = 0; ctx.globalAlpha = 1;
  }

  // ---- world layer, part 2: ball, trail, effects (on top of the slot bar so the ball lands visibly inside it)
  worldLayer();
  if (mode === 'aim') drawBall(aimX, RAIL_Y, 1);
  if (trail.length > 1 && mode === 'drop') {
    for (let i = 1; i < trail.length; i++) {
      ctx.strokeStyle = 'rgba(155,240,255,' + (0.5 * (1 - i / trail.length)) + ')';
      ctx.lineWidth = RB * 1.4 * (1 - i / trail.length);
      ctx.beginPath(); ctx.moveTo(trail[i - 1].x, trail[i - 1].y); ctx.lineTo(trail[i].x, trail[i].y); ctx.stroke();
    }
  }
  if (ball) drawBall(ball.x, ball.y, mode === 'landed' ? Math.max(0, landedTimer / 1.25) * 0.6 + 0.4 : 1);
  ctx.globalCompositeOperation = 'lighter';
  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.max); ctx.fillStyle = p.color;
    ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const f of floats) {
    ctx.globalAlpha = Math.min(1, f.life / f.max * 1.6);
    ctx.font = '900 ' + f.size + 'px Orbitron, sans-serif';
    ctx.shadowColor = f.color; ctx.shadowBlur = 8; ctx.fillStyle = f.color; ctx.fillText(f.text, clamp(f.x, camX + 60, camX + W / zoom - 60), f.y);
  }
  ctx.globalAlpha = 1; ctx.shadowBlur = 0;

  // ---- screen layer: HUD + stage banner
  screenLayer();
  drawHUD(time);
  if (banner.t > 0 && mode !== 'splash') {
    const a = Math.min(1, banner.t * 2, (2.2 - banner.t) * 4);
    ctx.globalAlpha = Math.max(0, a); ctx.textAlign = 'center';
    ctx.shadowColor = '#52e3ff'; ctx.shadowBlur = 24; ctx.fillStyle = '#e8fbff';
    ctx.font = '900 54px Orbitron, sans-serif'; ctx.fillText(banner.text, W / 2, 430);
    ctx.font = '900 20px Orbitron, sans-serif'; ctx.fillStyle = '#ffd23f'; ctx.shadowColor = '#ffd23f';
    ctx.fillText(banner.sub + (boardRows > BASE_ROWS ? '  ·  ' + boardRows + ' ROWS' : ''), W / 2, 478);
    ctx.shadowBlur = 0; ctx.globalAlpha = 1;
  }
}

function drawBall(x, y, a) {
  ctx.globalAlpha = a; drawSprite(sprites.ball, x, y);
  if (tier > 1) {                                   // boosted ball gets a gold ring
    ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 2; ctx.shadowColor = '#ffd23f'; ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.arc(x, y, RB + 3, 0, 7); ctx.stroke(); ctx.shadowBlur = 0;
  }
  ctx.globalAlpha = 1;
}

function drawHUD(time) {
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left'; ctx.fillStyle = '#6fa6bd'; ctx.font = '700 11px Orbitron, sans-serif';
  ctx.fillText('CASH', 22, 28);
  ctx.font = '900 38px Orbitron, sans-serif'; ctx.fillStyle = score < 0 ? '#ff4f6d' : '#9bf0ff';
  ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 14; ctx.fillText(fmt(score), 22, 68); ctx.shadowBlur = 0;
  ctx.textAlign = 'right'; ctx.fillStyle = '#6fa6bd'; ctx.font = '700 11px Orbitron, sans-serif';
  ctx.fillText('BALL', W - 22, 28);
  ctx.font = '900 26px Orbitron, sans-serif'; ctx.fillStyle = '#d8f7ff';
  ctx.fillText(ballNo + '/' + TOTAL_BALLS, W - 22, 58);
  // base + tier line
  ctx.textAlign = 'left'; ctx.font = '700 12px Orbitron, sans-serif'; ctx.fillStyle = '#6fa6bd';
  ctx.fillText('BASE', 22, 96);
  ctx.font = '900 20px Orbitron, sans-serif'; ctx.fillStyle = baseShown < 0 ? '#ff4f6d' : '#ffffff';
  ctx.fillText(fmt(baseShown), 74, 97);
  ctx.textAlign = 'right'; ctx.font = '700 12px Orbitron, sans-serif';
  ctx.fillStyle = tier > 1 ? '#ffd23f' : '#6fa6bd';
  ctx.fillText((tier > 1 ? 'BALL ×' + tier + '  ' : '') + 'STAGE ' + (ballNo ? stageOf(ballNo) + 1 : 1) + ' · ' + STAGES[ballNo ? stageOf(ballNo) : 0].name, W - 22, 97);
  if (pendingBoost > 0 && mode !== 'aim') {
    ctx.textAlign = 'center'; ctx.fillStyle = '#5dff9a'; ctx.font = '700 11px Orbitron, sans-serif';
    ctx.fillText('NEXT BALL ×' + (1 + pendingBoost), W / 2, 96);
  }
}

// ---------------------------------------------------------------- DOM / UI
function renderStageList() {
  const ol = $('stageList'); ol.innerHTML = '';
  STAGES.forEach((s, i) => {
    const li = document.createElement('li'); li.textContent = s.name + ' (' + (i * 10 + 1) + '–' + (i * 10 + 10) + ') · pegs ' + fmt(BASE_PTS * s.pegx) + (i === 4 ? '+' : '');
    if (ballNo && stageOf(ballNo) === i) li.className = 'on'; ol.appendChild(li);
  });
}
function renderAch(ul) {
  ul.innerHTML = '';
  for (const id in ACH) { const li = document.createElement('li'); li.textContent = ACH[id].name; if (ach[id]) li.className = 'got'; ul.appendChild(li); }
}
function updateSide() {
  $('sideScore').textContent = fmt(score); $('sideGames').textContent = games;
  const top = k => lb[k].length ? fmt(lb[k][0].score) : '—';
  $('bestSplash').textContent = 'SURVIVED ' + top('survived') + '  ·  BANKED ' + top('banked');
  $('bestMenu').textContent = $('bestSplash').textContent;
  renderBoard($('lbSurvived'), 'survived', 5); renderBoard($('lbBanked'), 'banked', 5); renderBoard($('lbLosers'), 'losers', 5);
  const ol = $('log'); ol.innerHTML = '';
  log.forEach(e => {
    const li = document.createElement('li');
    li.innerHTML = '<span>#' + e.n + ' ' + fmt(e.base) + ' ' + fmtMult(e.m) + '</span><span class="' + (e.result < 0 ? 'neg' : 'pos') + '">' + fmt(e.result) + '</span>';
    ol.appendChild(li);
  });
}
function renderBoard(ol, kind, n, hi, detail = true) {
  if (!ol) return; ol.innerHTML = '';
  const list = lb[kind];
  if (!list.length) { ol.innerHTML = '<li class="muted"><span>no runs yet</span></li>'; return; }
  list.slice(0, n).forEach((e, i) => {
    const li = document.createElement('li'); if (e === hi || (hi && e.t === hi.t)) li.className = 'me';
    li.innerHTML = '<span>#' + (i + 1) + (!detail ? '' : kind === 'banked' ? ' · ball ' + e.balls : kind === 'losers' ? ' · ' + (e.kind === 'bankrupt' ? 'bankrupt ' : e.kind === 'banked' ? 'banked ' : 'survived ') + (e.kind === 'survived' ? '' : e.balls) : '') + '</span><span class="' + (e.score < 0 ? 'neg' : 'pos') + '">' + fmt(e.score) + '</span>';
    ol.appendChild(li);
  });
}
function setMute(m) {
  muted = m; store.set('muted', m); $('muteBtn').textContent = m ? 'SFX OFF' : 'SFX ON'; $('muteBtn').classList.toggle('off', m);
  if (master) master.gain.value = m ? 0 : 0.22;
  if (musicBus) musicBus.gain.value = m ? 0 : MUSIC_LEVEL;
  updateMood(true);
}

// ---------------------------------------------------------------- input
function press() {
  if (mode === 'splash') return enterMenu();
  if (mode === 'menu') return startGame();
  if (mode === 'over' || mode === 'bank') return;
  drop();
}
window.addEventListener('keydown', e => {
  if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault();
    if (mode === 'over' || mode === 'menu') return startGame();
    press();
  } else if (e.code === 'KeyM') setMute(!muted);
  else if (e.code === 'KeyB') doBank();
  else if (mode === 'aim' && camExtra > 0 && ['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End'].includes(e.code)) {
    e.preventDefault();
    if (e.code === 'Home') { userScrolled = true; camY = 0; } else if (e.code === 'End') { userScrolled = true; camY = camExtra; }
    else lookAround((e.code.endsWith('Down') ? 1 : -1) * (e.code.startsWith('Page') ? 500 : 120));
  }
});
// The board itself only scrolls (before the drop). Dropping is the DROP button, Space or Enter, so
// dragging to look around can never start a round by accident.
function lookAround(dy) {                       // dy in board units; positive scrolls down the board
  if (mode !== 'aim' || camExtra <= 0 || dropPending) return;
  userScrolled = true; camY = clamp(camY + dy, 0, camExtra);
  if (!scrollHintSeen) { scrollHintSeen = true; store.set('scrolled', true); }
}
let dragY = null;
canvas.addEventListener('pointerdown', e => { e.preventDefault(); if (mode !== 'aim' || camExtra <= 0) return; dragY = e.clientY; try { canvas.setPointerCapture(e.pointerId); } catch (x) {} });
canvas.addEventListener('pointermove', e => { if (dragY === null) return; lookAround(-(e.clientY - dragY) / scale); dragY = e.clientY; });
['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => canvas.addEventListener(t, () => { dragY = null; }));
canvas.addEventListener('wheel', e => { if (mode !== 'aim' || camExtra <= 0) return; e.preventDefault(); lookAround(e.deltaY / scale); }, { passive: false });
$('dropBtn').addEventListener('click', e => { e.currentTarget.blur(); press(); });
$('startBtn').addEventListener('click', enterMenu);
$('playBtn').addEventListener('click', startGame);
$('menuBtn').addEventListener('click', enterMenu);
$('againBtn').addEventListener('click', startGame);
$('bankBtn').addEventListener('click', doBank);
$('keepBtn').addEventListener('click', doKeep);
$('muteBtn').addEventListener('click', e => { e.currentTarget.blur(); unlockAudio(); setMute(!muted); });
window.addEventListener('resize', resize);
if (window.ResizeObserver) new ResizeObserver(resize).observe($('view'));

// ---------------------------------------------------------------- loop
let last = performance.now();
function frame(now) {
  let dt = Math.min(0.05, (now - last) / 1000); last = now;
  const n = Math.round(SPEED);
  for (let i = 0; i < n; i++) update(dt);
  draw(now);
  requestAnimationFrame(frame);
}

setMute(muted); renderStageList(); renderAch($('achSide')); updateSide(); resize();
for (const [min, name] of RANKS) void min, void name;
if (BOT) { $('splash').classList.add('hidden'); startGame(); }
if (params.has('debug')) window.__pegd = { music: () => ({ mood, stingerActive, lastStinger, stingers: Object.keys(stingerBuf), tracks: Object.fromEntries(Object.keys(TRACKS).map(k => [k, TRACKS[k].el ? { paused: TRACKS[k].el.paused, failed: !!TRACKS[k].failed, gain: +TRACKS[k].gain.gain.value.toFixed(2), t: +TRACKS[k].el.currentTime.toFixed(1) } : null])) }), primed: () => audioPrimed, setSlots: v => { slotVals = v; }, setScore: v => { score = v; }, setAim: v => { aimX = v; }, doBank, doKeep, lb: () => lb, get state() { return { bankruptHit, aimX: +aimX.toFixed(1), ballX: ball ? +ball.x.toFixed(1) : null, dropPending: !!dropPending, userScrolled, boardRows, camY, camX, zoom, camExtra, stage5Start, ach: Object.assign({}, ach), tierLog: tierLog.slice(), maxTier, stuckEvents, mode, ballNo, score, tier, base, slotVals: slotVals.slice(), log: log.slice(), games }; }, drop, startGame };
requestAnimationFrame(frame);
})();
