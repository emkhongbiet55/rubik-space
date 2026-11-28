import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  FACE_DEF, createCube, applyMove, parseMove, isSolved, invertToken, toToken,
  randomScramble, scrambleLength, hitToGridPos, faceTurnTangent,
} from './cube-logic.js';
import {
  MOVE_COMMANDS, ACTION_COMMANDS, clonePreset, setBinding, resolveKey, formatKey, commandLabel,
} from './keymap.js';
import { CubeView, SCHEMES, ease } from './cube-view.js';
import './style.css';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const load = (k, f) => { try { return JSON.parse(localStorage.getItem(k)) ?? f; } catch { return f; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

// ---------- icons (lucide paths) ----------
const ICONS = {
  box: '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
  shuffle: '<path d="M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.7-1.1 2-1.7 3.3-1.7H22"/><path d="m18 2 4 4-4 4"/><path d="M2 6h1.9c1.5 0 2.9.9 3.6 2.2"/><path d="M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8"/><path d="m18 14 4 4-4 4"/>',
  reset: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
  wand: '<path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.21 1.21 0 0 0 1.72 0L21.64 5.36a1.21 1.21 0 0 0 0-1.72"/><path d="m14 7 3 3"/><path d="M5 6v4"/><path d="M19 14v4"/><path d="M10 2v2"/><path d="M7 8H3"/><path d="M21 16h-4"/><path d="M11 3H9"/>',
  focus: '<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3"/>',
  maximize: '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
  settings: '<path d="M21 4h-7"/><path d="M10 4H3"/><path d="M21 12h-9"/><path d="M8 12H3"/><path d="M21 20h-5"/><path d="M12 20H3"/><path d="M14 2v4"/><path d="M8 10v4"/><path d="M16 18v4"/>',
  keyboard: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  grid: '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',
};
for (const el of $$('[data-icon]')) {
  el.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[el.dataset.icon]}</svg>`);
}

// ---------- device + settings ----------
const mqCoarse = matchMedia('(pointer: coarse)');
const mqNarrow = matchMedia('(max-width: 760px)');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const detectMobile = () => mqCoarse.matches || mqNarrow.matches;
let isMobile = detectMobile();

const DEFAULTS = {
  labels: true, names: true, hints: true, grid: true, autoRotate: false,
  size: 3, scheme: 'classic', animStyle: 'spring', speed: 1,
  controlMode: 'both', keymap: 'notation', customBindings: null, sensitivity: 1, inspection: false, scrambleLen: 0,
  quality: 'auto', brightness: 1, shadows: !isMobile, fov: 40,
};
const settings = { ...DEFAULTS, ...load('rs.settings', {}) };
const effectiveMode = () => (isMobile ? 'both' : settings.controlMode);
let solves = load('rs.solves', []);

let bindingsCache = null;
function invalidateBindings() { bindingsCache = null; }
function activeBindings() {
  if (!bindingsCache) {
    bindingsCache = settings.keymap === 'custom'
      ? { ...clonePreset('notation'), ...(settings.customBindings || {}) }
      : clonePreset(settings.keymap);
  }
  return bindingsCache;
}

// ---------- scene ----------
const canvas = $('#scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
// NeutralToneMapping preserves true sticker hues without ACES desaturation/glare.
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 0.9 * settings.brightness;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// Shadow map only updates when cube transforms change, not during camera orbit.
renderer.shadowMap.autoUpdate = false;

const scene = new THREE.Scene();
const BG = 0x0f1117;
scene.background = new THREE.Color(BG);
scene.fog = new THREE.Fog(BG, 16, 70);
{
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new RoomEnvironment();
  scene.environment = pmrem.fromScene(envScene, 0.04).texture;
  envScene.dispose();
  pmrem.dispose();
}
scene.environmentIntensity = 0.22; // subtle edge reflections without blowing out stickers

let viewW = innerWidth, viewH = innerHeight;
const camera = new THREE.PerspectiveCamera(settings.fov, viewW / viewH, 0.1, 300);

scene.add(new THREE.HemisphereLight(0xd8e2f0, 0x161924, 0.55));
const key = new THREE.DirectionalLight(0xfffaf2, 0.95);
key.position.set(6, 11, 7);
key.shadow.mapSize.set(512, 512);
key.shadow.radius = 3;
scene.add(key);
const fill = new THREE.DirectionalLight(0xc4d8ff, 0.3);
fill.position.set(-7, 5, 5);
scene.add(fill);
const rim = new THREE.DirectionalLight(0xff8a3d, 0.25);
rim.position.set(-6, 3, -7);
scene.add(rim);

// Blender-like infinite floor: fine grid, major grid, red/green axes, shadow catcher.
const floor = new THREE.Group();
const minor = new THREE.GridHelper(240, 240, 0x22262f, 0x1b1e26);
const major = new THREE.GridHelper(240, 24, 0x2e3340, 0x2e3340);
major.position.y = 0.002;
const axisLine = (a, b, color) => new THREE.Line(
  new THREE.BufferGeometry().setFromPoints([a, b]), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.75 }),
);
const xAxis = axisLine(new THREE.Vector3(-120, 0.004, 0), new THREE.Vector3(120, 0.004, 0), 0xe5484d);
const zAxis = axisLine(new THREE.Vector3(0, 0.004, -120), new THREE.Vector3(0, 0.004, 120), 0x7fd13b);
floor.add(minor, major, xAxis, zAxis);
scene.add(floor);
const catcher = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.36 }));
catcher.rotation.x = -Math.PI / 2;
catcher.receiveShadow = true;
scene.add(catcher);

// ---------- dirty-driven rendering ----------
let dirty = true;
let shadowDirty = true;
function markDirty(withShadow = false) {
  dirty = true;
  if (withShadow) shadowDirty = true;
}

// ---------- cube ----------
let n = settings.size;
let logic = createCube(n);
const view = new CubeView(settings.scheme, settings.animStyle);
scene.add(view.group);
view.build(n);

function placeFloor() {
  floor.position.y = -n / 2 - 0.75;
  catcher.position.y = floor.position.y + 0.006;
  const s = key.shadow.camera;
  s.left = s.bottom = -n; s.right = s.top = n;
  s.updateProjectionMatrix();
  markDirty(true);
}

const homePos = () => {
  const d = (n * 2.4 + 2) / Math.min(1, Math.max(camera.aspect, 0.55));
  return new THREE.Vector3(1, 0.78, 1.3).normalize().multiplyScalar(d);
};

// ---------- interaction: drag on cube turns a layer (registered before OrbitControls) ----------
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const _dragT = new THREE.Vector3(), _dragS0 = new THREE.Vector3(), _dragS1 = new THREE.Vector3();
let drag = null;

function pick(e) {
  ndc.set((e.clientX / viewW) * 2 - 1, -(e.clientY / viewH) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  // Raycast against the 12-triangle proxy box instead of thousands of beveled cubie triangles.
  const hit = raycaster.intersectObject(view.hitBox, false)[0];
  if (!hit?.face) return null;
  const point = view.group.worldToLocal(hit.point.clone());
  const fn = hit.face.normal;
  const a = [Math.abs(fn.x), Math.abs(fn.y), Math.abs(fn.z)];
  const normalAxis = a.indexOf(Math.max(...a));
  const normalSign = Math.sign(fn.getComponent(normalAxis)) || 1;
  const pos = hitToGridPos([point.x, point.y, point.z], normalAxis, normalSign, n);
  return { pos, point, normalAxis, normalSign };
}

// Uses true face-plane tangents (e_axis × faceNormal) so corners never skew drag direction.
// Returns true once direction is unambiguous and the turn has been triggered.
function resolveDrag(d, dx, dy) {
  const hw = viewW / 2, hh = viewH / 2, len = Math.hypot(dx, dy);
  const cands = [];
  for (const ai of [0, 1, 2]) {
    if (ai === d.normalAxis) continue;
    const [tx, ty, tz] = faceTurnTangent(ai, d.normalAxis, d.normalSign);
    _dragT.set(tx, ty, tz);
    _dragS0.copy(d.point).applyMatrix4(view.group.matrixWorld).project(camera);
    _dragS1.copy(d.point).addScaledVector(_dragT, 0.5).applyMatrix4(view.group.matrixWorld).project(camera);
    const sx = (_dragS1.x - _dragS0.x) * hw, sy = -(_dragS1.y - _dragS0.y) * hh, sl = Math.hypot(sx, sy);
    if (sl < 1e-4) continue;
    cands.push({ ai, dot: (sx * dx + sy * dy) / (sl * len) });
  }
  if (!cands.length) return false;
  cands.sort((a, b) => Math.abs(b.dot) - Math.abs(a.dot));
  const best = cands[0], other = cands[1];
  const margin = other ? Math.abs(best.dot) - Math.abs(other.dot) : 1;
  // Wait for a clearer swipe if the drag is diagonal between the two face axes.
  if ((Math.abs(best.dot) < 0.65 || margin < 0.18) && len < 44) return false;
  const layer = d.pos[best.ai];
  userTurn(toToken({ axis: best.ai, layers: [layer], dir: best.dot > 0 ? 1 : -1 }, n));
  return true;
}

canvas.addEventListener('pointerdown', (e) => {
  if (effectiveMode() === 'keyboard') return;
  // Only left-click / touch turns layers; right & middle mouse always orbit camera even on the cube.
  // Allow starting a new drag while a previous turn finishes animating so rapid drags never fall through to OrbitControls.
  if (e.button !== 0 || drag || !canTurn()) return;
  const hit = pick(e);
  if (!hit) return;
  controls.enabled = false; // OrbitControls checks this in its own pointerdown, which runs after ours
  drag = { ...hit, x: e.clientX, y: e.clientY, id: e.pointerId, done: false };
  try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic events */ }
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag || drag.done || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (Math.hypot(dx, dy) < (isMobile ? 20 : 18)) return;
  if (resolveDrag(drag, dx, dy)) drag.done = true;
});
const endDrag = (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  try { canvas.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
  drag = null;
  controls.enabled = effectiveMode() !== 'keyboard';
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.enablePan = false;
controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.ROTATE };
controls.maxDistance = 90;
controls.autoRotateSpeed = 0.8;
controls.addEventListener('change', () => markDirty(false));

// ---------- floating face labels (direct GPU translate3d projection) ----------
const FACE_NAMES = { U: 'Trên', D: 'Dưới', F: 'Trước', B: 'Sau', R: 'Phải', L: 'Trái' };
const labelLayer = $('#label-layer');
const labels = {};
for (const f of 'URFDLB') {
  const el = document.createElement('div');
  el.className = 'face-label';
  el.innerHTML = `<span class="sw"></span><b>${f}</b><span class="nm">${FACE_NAMES[f]}</span><kbd></kbd>`;
  labelLayer.appendChild(el);
  labels[f] = {
    el, pos: new THREE.Vector3(),
    sw: el.querySelector('.sw'), b: el.querySelector('b'), kb: el.querySelector('kbd'),
    sx: NaN, sy: NaN, away: false, hidden: false,
  };
}

function refreshLabels() {
  const dist = n / 2 + 0.95, scheme = SCHEMES[settings.scheme];
  const showKey = settings.hints && !isMobile && effectiveMode() !== 'mouse';
  const map = activeBindings();
  document.body.classList.toggle('show-names', settings.names);
  labelLayer.hidden = !settings.labels;
  for (const f in labels) {
    const it = labels[f], [axis, side] = FACE_DEF[f];
    const k = formatKey(map[f]);
    it.pos.set(0, 0, 0).setComponent(axis, side * dist);
    it.sw.style.setProperty('--c', scheme[f]);
    it.b.classList.toggle('as-key', showKey && k === f);
    it.kb.textContent = k;
    it.kb.hidden = !showKey || !k || k === f;
  }
  updateLabels(true);
}

const _proj = new THREE.Vector3();
function updateLabels(force = false) {
  if (!settings.labels) return;
  const hw = viewW * 0.5, hh = viewH * 0.5, yOff = view.group.position.y;
  for (const f in labels) {
    const it = labels[f], [axis, side] = FACE_DEF[f];
    _proj.copy(it.pos);
    _proj.y += yOff;
    const away = (camera.position.getComponent(axis) - _proj.getComponent(axis)) * side < 0;
    if (force || away !== it.away) {
      it.away = away;
      it.el.classList.toggle('away', away);
    }
    _proj.project(camera);
    const hidden = _proj.z >= 1;
    if (force || hidden !== it.hidden) {
      it.hidden = hidden;
      it.el.style.visibility = hidden ? 'hidden' : '';
    }
    if (hidden) continue;
    // Snap to 0.5px increments to prevent Chrome subpixel text shimmer.
    const sx = Math.round((_proj.x * hw + hw) * 2) * 0.5;
    const sy = Math.round((-_proj.y * hh + hh) * 2) * 0.5;
    if (force || sx !== it.sx || sy !== it.sy) {
      it.sx = sx;
      it.sy = sy;
      it.el.style.transform = `translate3d(${sx}px,${sy}px,0) translate(-50%,-50%)`;
    }
  }
}

function flash(token) {
  const f = token.match(/[URFDLB]/)?.[0];
  if (!f) return;
  const el = labels[f].el;
  el.classList.add('hit');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('hit'), 200);
}

// ---------- game state ----------
let history = [], redoStack = [], scrambleSeq = [];
let status = 'idle', t0 = 0, inspectEnd = 0, lastTimerStr = '';
const hud = $('#hud'), timerEl = $('#timer');
const STATUS_TEXT = {
  idle: 'Tự do', scrambling: 'Đang xáo…', ready: 'Quay để bắt đầu', inspect: 'Quan sát',
  running: 'Đang giải', solved: 'Hoàn thành!', autosolve: 'Đang tự giải…',
};
const fmt = (ms) => { const s = ms / 1000; return `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`; };
const isRotation = (t) => /^[xyz]/.test(t);
const movesCount = () => history.filter((t) => !isRotation(t)).length;
const baseMs = () => 260 / settings.speed;
const canTurn = () => status !== 'scrambling' && status !== 'autosolve' && !view.spinning;

function setTimerText(s) {
  if (s !== lastTimerStr) { lastTimerStr = s; timerEl.textContent = s; }
}
function setStatus(s) {
  status = s;
  hud.dataset.state = s;
  $('#status').textContent = STATUS_TEXT[s];
  if (s === 'idle' || s === 'ready') setTimerText(fmt(0));
}
function updateHUD() {
  $('#moves').textContent = `${movesCount()} nước`;
  for (const b of $$('[data-action="undo"]')) b.disabled = !history.length;
  for (const b of $$('[data-action="redo"]')) b.disabled = !redoStack.length;
}

function turn(token, ms = baseMs()) {
  const mv = parseMove(token, n);
  if (!mv) return false;
  applyMove(logic, mv);
  view.enqueue(mv, settings.animStyle === 'instant' ? 0 : ms);
  markDirty(true);
  return true;
}
function afterChange(t) {
  if (status === 'solved') setStatus('idle');
  if (!isRotation(t) && (status === 'ready' || status === 'inspect')) startTimer();
  if (status === 'running' && isSolved(logic)) finishSolve();
  updateHUD();
}
function userTurn(t) {
  if (!canTurn() || !turn(t)) return;
  flash(t);
  history.push(t);
  redoStack.length = 0;
  afterChange(t);
}
function undo() {
  if (!canTurn() || !history.length) return;
  const t = history.pop();
  turn(invertToken(t));
  redoStack.push(t);
  afterChange(t);
}
function redo() {
  if (!canTurn() || !redoStack.length) return;
  const t = redoStack.pop();
  turn(t);
  history.push(t);
  afterChange(t);
}

function resetCube() {
  logic = createCube(n);
  view.build(n);
  history = []; redoStack = []; scrambleSeq = [];
  setStatus('idle');
  updateHUD();
  markDirty(true);
}
function doScramble() {
  if (status === 'scrambling' || status === 'autosolve') return;
  resetCube();
  scrambleSeq = randomScramble(n, settings.scrambleLen || scrambleLength(n));
  setStatus('scrambling');
  const ms = Math.max(45, Math.min(baseMs(), 1500 / scrambleSeq.length));
  scrambleSeq.forEach((t) => turn(t, ms));
  view.whenIdle(() => {
    if (settings.inspection) { inspectEnd = performance.now() + 15000; setStatus('inspect'); } else setStatus('ready');
    toast(`Đã xáo ${scrambleSeq.length} nước — quay để bắt đầu tính giờ`);
  });
}
// Every state is reached from solved via scramble + history, so replaying their inverse solves it.
function autoSolve() {
  if (!canTurn()) return;
  const tokens = [];
  for (const t of [...history].reverse().concat([...scrambleSeq].reverse()).map(invertToken)) {
    if (tokens.length && tokens.at(-1) === invertToken(t)) tokens.pop(); else tokens.push(t);
  }
  if (!tokens.length) { toast('Khối đã ở trạng thái giải'); return; }
  setStatus('autosolve');
  const ms = Math.max(55, Math.min(baseMs(), 2800 / tokens.length));
  tokens.forEach((t) => turn(t, ms));
  view.whenIdle(() => {
    history = []; redoStack = []; scrambleSeq = [];
    setStatus('idle');
    updateHUD();
    toast('Đã giải tự động (không tính vào thống kê)');
  });
}

function startTimer() { t0 = performance.now(); setStatus('running'); }
function finishSolve() {
  const ms = performance.now() - t0, moves = movesCount();
  setStatus('solved');
  setTimerText(fmt(ms));
  solves.unshift({ ms, moves, n, at: Date.now() });
  solves = solves.slice(0, 300);
  save('rs.solves', solves);
  renderStats();
  view.whenIdle(() => { if (!reduceMotion) { view.celebrate(); markDirty(true); } });
  toast(`Hoàn thành ${n}×${n}! ${fmt(ms)} · ${moves} nước`, 'win');
}
function tickTimer(now) {
  if (status === 'running') setTimerText(fmt(now - t0));
  else if (status === 'inspect') {
    const left = Math.ceil((inspectEnd - now) / 1000);
    if (left <= 0) startTimer(); else setTimerText(String(left));
  }
}

function renderStats() {
  const mine = solves.filter((s) => s.n === n);
  $('#st-count').textContent = mine.length;
  $('#st-best').textContent = mine.length ? fmt(Math.min(...mine.map((s) => s.ms))) : '—';
  const last5 = mine.slice(0, 5).map((s) => s.ms).sort((a, b) => a - b);
  $('#st-ao5').textContent = last5.length === 5 ? fmt((last5[1] + last5[2] + last5[3]) / 3) : '—';
  $('#st-list').innerHTML = mine.slice(0, 8).map((s) => `<li title="${s.moves} nước">${fmt(s.ms)}</li>`).join('');
}

// ---------- camera moves (zero per-frame allocations) ----------
let camTween = null;
const heldNav = new Set();
const _navOff = new THREE.Vector3(), _navSph = new THREE.Spherical();
const _r0 = new THREE.Vector3(), _r1 = new THREE.Vector3(), _tgt = new THREE.Vector3(), _rel = new THREE.Vector3();
function flyTo(pos, target = new THREE.Vector3()) {
  if (reduceMotion) {
    camera.position.copy(pos);
    controls.target.copy(target);
    markDirty(false);
    return;
  }
  camTween = { p0: camera.position.clone(), p1: pos, q0: controls.target.clone(), q1: target, t: 0 };
  markDirty(false);
}
function stepNavCamera(dt) {
  if (!heldNav.size) return false;
  camTween = null;
  _navOff.copy(camera.position).sub(controls.target);
  _navSph.setFromVector3(_navOff);
  const rot = 2.0 * dt * settings.sensitivity;
  if (heldNav.has('left')) _navSph.theta -= rot;
  if (heldNav.has('right')) _navSph.theta += rot;
  if (heldNav.has('up')) _navSph.phi = Math.max(0.16, _navSph.phi - rot);
  if (heldNav.has('down')) _navSph.phi = Math.min(Math.PI - 0.16, _navSph.phi + rot);
  if (heldNav.has('in')) _navSph.radius = Math.max(controls.minDistance, _navSph.radius * (1 - 1.4 * dt));
  if (heldNav.has('out')) _navSph.radius = Math.min(controls.maxDistance, _navSph.radius * (1 + 1.4 * dt));
  _navOff.setFromSpherical(_navSph);
  camera.position.copy(controls.target).add(_navOff);
  camera.lookAt(controls.target);
  return true;
}
function stepCamera(dt) {
  if (!camTween) return false;
  const c = camTween;
  c.t = Math.min(1, c.t + dt / 0.55);
  const e = ease(c.t);
  _r0.copy(c.p0).sub(c.q0);
  _r1.copy(c.p1).sub(c.q1);
  _tgt.copy(c.q0).lerp(c.q1, e);
  _rel.copy(_r0).lerp(_r1, e);
  if (_rel.lengthSq() < 1e-6) _rel.copy(_r1);
  _rel.setLength(THREE.MathUtils.lerp(_r0.length(), _r1.length(), e)); // orbit around instead of cutting through
  camera.position.copy(_tgt).add(_rel);
  controls.target.copy(_tgt);
  if (c.t === 1) camTween = null;
  return true;
}
function snapView(dir) {
  const d = camera.position.distanceTo(controls.target);
  const v = dir.clone();
  if (Math.abs(v.y) > 0.99) v.z += 0.002; // OrbitControls can't look straight down its up axis
  flyTo(controls.target.clone().add(v.normalize().multiplyScalar(d)), controls.target.clone());
}
const resetView = () => flyTo(homePos());

// ---------- gizmo ----------
const NS = 'http://www.w3.org/2000/svg';
const gzSvg = $('#gizmo svg');
const gzItems = [];
for (const [name, v, color] of [['X', [1, 0, 0], '#E5484D'], ['Y', [0, 1, 0], '#7FD13B'], ['Z', [0, 0, 1], '#4C8DFF']]) {
  for (const s of [1, -1]) {
    const g = document.createElementNS(NS, 'g');
    g.setAttribute('class', s > 0 ? 'gz' : 'gz neg');
    g.setAttribute('tabindex', '0');
    g.setAttribute('role', 'button');
    g.setAttribute('aria-label', `Nhìn từ trục ${s > 0 ? '+' : '−'}${name}`);
    const item = { g, v: new THREE.Vector3(...v).multiplyScalar(s), z: 0 };
    if (s > 0) {
      item.line = document.createElementNS(NS, 'line');
      item.line.setAttribute('stroke', color);
      g.appendChild(item.line);
    }
    item.circle = document.createElementNS(NS, 'circle');
    item.circle.setAttribute('r', s > 0 ? 9 : 7);
    item.circle.setAttribute('fill', color);
    item.circle.setAttribute('stroke', color);
    g.appendChild(item.circle);
    if (s > 0) {
      item.text = document.createElementNS(NS, 'text');
      item.text.textContent = name;
      g.appendChild(item.text);
    }
    g.addEventListener('click', () => snapView(item.v));
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); snapView(item.v); }
    });
    gzSvg.appendChild(g);
    gzItems.push(item);
  }
}
const qInv = new THREE.Quaternion(), prevGzQ = new THREE.Quaternion(9, 9, 9, 9), _g = new THREE.Vector3();
let gzOrder = '';
function updateGizmo(force = false) {
  if (!force && Math.abs(camera.quaternion.dot(prevGzQ)) > 0.999999) return;
  prevGzQ.copy(camera.quaternion);
  qInv.copy(camera.quaternion).invert();
  for (const it of gzItems) {
    _g.copy(it.v).applyQuaternion(qInv);
    const x = (_g.x * 34).toFixed(1), y = (-_g.y * 34).toFixed(1);
    it.z = _g.z;
    it.circle.setAttribute('cx', x); it.circle.setAttribute('cy', y);
    it.line?.setAttribute('x2', x); it.line?.setAttribute('y2', y);
    it.text?.setAttribute('x', x); it.text?.setAttribute('y', y);
  }
  const sorted = [...gzItems].sort((a, b) => a.z - b.z);
  const order = sorted.map((it) => gzItems.indexOf(it)).join();
  if (order !== gzOrder) { gzOrder = order; sorted.forEach((it) => gzSvg.appendChild(it.g)); }
}

// ---------- UI ----------
let toastTimer;
function toast(msg, kind = '') {
  const el = $('#toast');
  el.textContent = msg;
  el.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

function setPropsOpen(open) {
  document.body.classList.toggle('props-open', open);
  for (const b of $$('.actions [data-action="settings"]')) b.setAttribute('aria-expanded', open);
}
const toggleProps = () => setPropsOpen(!document.body.classList.contains('props-open'));

function togglePad() {
  const open = $('#movepad').classList.toggle('open');
  $('[data-action="pad"]').setAttribute('aria-pressed', open);
}
function renderPad() {
  const scheme = SCHEMES[settings.scheme], faces = [...'URFDLB'];
  const rows = [faces, faces.map((f) => f + "'"), (n % 2 ? ['M', "M'"] : ['x', "x'"]).concat(['y', "y'", 'z', "z'"])];
  $('#movepad').innerHTML = rows.flat().map((t) => {
    const f = t.match(/[URFDLB]/)?.[0];
    return `<button data-turn="${t}" aria-label="Quay ${t}"${f ? ` style="--c:${scheme[f]}"` : ''}>${t}</button>`;
  }).join('');
}

// ---------- keybind customizer ----------
const keysDialog = $('#keys-dialog');
let capturingCmd = null;

function renderKeysDialog() {
  const map = activeBindings(), scheme = SCHEMES[settings.scheme];
  const item = (c) => {
    const k = formatKey(map[c.id]);
    const listening = capturingCmd === c.id;
    const sw = c.face ? `<span class="sw" style="--c:${scheme[c.face]}"></span>` : '';
    const code = MOVE_COMMANDS.includes(c) ? `<code>${c.id}</code>` : '';
    return `<div class="kb-item">
      <span class="kb-name">${sw}${code}<span>${c.label}</span></span>
      <span class="kb-ctrl">
        <button type="button" class="kb-cap${listening ? ' listening' : k ? '' : ' empty'}" data-rebind="${c.id}">${listening ? 'Nhấn phím…' : (k || 'Chưa gán')}</button>
        ${k ? `<button type="button" class="kb-clear" data-clear-cmd="${c.id}" aria-label="Xoá phím ${c.label}" title="Xoá phím">×</button>` : ''}
      </span>
    </div>`;
  };
  const faces = MOVE_COMMANDS.filter((c) => c.face);
  const extra = MOVE_COMMANDS.filter((c) => !c.face);
  $('#keys-body').innerHTML = `
    <h3>6 mặt Rubik</h3><div class="kb-grid">${faces.map(item).join('')}</div>
    <h3>Lớp giữa &amp; xoay cả khối</h3><div class="kb-grid">${extra.map(item).join('')}</div>
    <h3>Thao tác nhanh</h3><div class="kb-grid">${ACTION_COMMANDS.map(item).join('')}</div>
  `;
}

function openKeysDialog() {
  if ($('#help').open) $('#help').close();
  capturingCmd = null;
  renderKeysDialog();
  keysDialog.showModal();
}

function commitBinding(cmd, rawKey) {
  const res = setBinding(activeBindings(), cmd, rawKey);
  if (res.rejected) return false;
  settings.customBindings = res.bindings;
  settings.keymap = 'custom';
  invalidateBindings();
  save('rs.settings', settings);
  syncInputs();
  refreshLabels();
  renderKeyHints();
  renderKeysDialog();
  if (res.cleared) {
    toast(`Đã chuyển phím ${formatKey(rawKey)} từ "${commandLabel(res.cleared)}" sang "${commandLabel(cmd)}"`);
  }
  return true;
}

keysDialog.addEventListener('close', () => { capturingCmd = null; });
keysDialog.addEventListener('click', (e) => {
  const preset = e.target.closest('[data-preset]');
  if (preset) {
    const name = preset.dataset.preset;
    settings.keymap = name;
    settings.customBindings = clonePreset(name);
    capturingCmd = null;
    invalidateBindings();
    save('rs.settings', settings);
    syncInputs();
    refreshLabels();
    renderKeyHints();
    renderKeysDialog();
    toast(`Đã nạp bố cục ${name === 'cstimer' ? 'cstimer' : 'Ký hiệu'}`);
    return;
  }
  const rebind = e.target.closest('[data-rebind]');
  if (rebind) {
    capturingCmd = capturingCmd === rebind.dataset.rebind ? null : rebind.dataset.rebind;
    renderKeysDialog();
    return;
  }
  const clr = e.target.closest('[data-clear-cmd]');
  if (clr) {
    capturingCmd = null;
    commitBinding(clr.dataset.clearCmd, '');
  }
});

// Capture phase so Esc cancels listening instead of closing the dialog.
addEventListener('keydown', (e) => {
  if (!keysDialog.open || !capturingCmd) return;
  e.preventDefault();
  e.stopPropagation();
  if (e.key === 'Escape') {
    capturingCmd = null;
    renderKeysDialog();
    return;
  }
  const cmd = capturingCmd;
  if (commitBinding(cmd, e.key)) capturingCmd = null;
  renderKeysDialog();
}, true);

const MODE_DESC = {
  both: 'Dùng cả chuột và bàn phím. Chuột phải / giữa luôn xoay góc nhìn kể cả khi trỏ vào khối.',
  mouse: 'Chỉ xoay mặt bằng chuột (chuột phải luôn xoay góc nhìn). Phím chỉ giữ thao tác cơ bản, xoay nguyên khối (X Y Z) và xoay góc nhìn (←↑↓→ / WASD).',
  keyboard: 'Tắt hoàn toàn điều khiển chuột trên vùng 3D. Dùng bàn phím để xoay khối và ←↑↓→ / Numpad để xoay góc nhìn.',
};

function applyControlMode() {
  const mode = effectiveMode();
  heldNav.clear();
  drag = null;
  controls.enabled = mode !== 'keyboard';
  canvas.style.cursor = mode === 'keyboard' ? 'default' : '';
  const desc = $('#mode-desc');
  if (desc) desc.textContent = MODE_DESC[settings.controlMode];
  refreshLabels();
  renderKeyHints();
}

function renderKeyHints() {
  const map = activeBindings(), mode = effectiveMode();
  const k = (s) => s.split(' ').filter(Boolean).map((x) => `<kbd>${x}</kbd>`).join('');
  const faceKeys = ['R', 'L', 'U', 'D', 'F', 'B'].map((f) => formatKey(map[f])).filter(Boolean).join(' ');
  const rotKeys = ['x', 'y', 'z'].map((r) => formatKey(map[r])).filter(Boolean).join(' ') || 'X Y Z';
  const scrKey = formatKey(map.scramble) || '—';
  let bar;
  if (mode === 'mouse') {
    bar = `<span>Chỉ chuột: kéo trái xoay lớp · chuột phải xoay góc</span>`
      + `<span>${k('← ↑ ↓ →')} / ${k('W A S D')} góc nhìn</span>`
      + `<span>${k(rotKeys)} xoay khối</span>`;
  } else {
    const prefix = mode === 'keyboard' ? 'Chỉ phím · ' : '';
    bar = settings.keymap === 'notation'
      ? `<span>${prefix}${k('R L U D F B')} quay</span><span>${k('Shift')} ngược</span><span>${k('M E S')} lớp giữa</span>`
        + `<span>${k('X Y Z')} xoay khối</span><span>${k('← ↑ ↓ →')} góc nhìn</span>`
      : `<span>${prefix}${settings.keymap === 'custom' ? 'Phím tuỳ chỉnh' : 'cstimer'}: ${k(faceKeys || '—')}</span>`
        + `<span>${k('Shift')} đảo chiều</span><span>${k('← ↑ ↓ →')} góc nhìn</span>`;
  }
  $('#statusbar').innerHTML = `${bar}<span>${k(scrKey)} xáo</span><span>${k('Ctrl Z')} hoàn tác</span><span>${k('?')} trợ giúp</span>`;

  const rows = (list) => `<table>${list.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>`;
  const boundMoves = MOVE_COMMANDS.filter((c) => map[c.id] && (mode !== 'mouse' || isRotation(c.id)));
  const turns = mode === 'mouse'
    ? rows([
      [k(rotKeys), 'Xoay cả khối theo trục (giữ Shift để xoay ngược)'],
      [`${k('← ↑ ↓ →')} / ${k('W A S D')}`, 'Xoay góc nhìn camera quanh khối (giữ để xoay mượt)'],
      [`${k('+')} / ${k('-')}`, 'Thu phóng gần / xa'],
      ['Phím mặt U R L…', 'Đã tắt ở chế độ Chỉ chuột để tránh bấm nhầm'],
    ])
    : settings.keymap === 'notation'
      ? rows([
        [k('R L U D F B'), 'Quay mặt Phải, Trái, Trên, Dưới, Trước, Sau theo chiều kim đồng hồ'],
        [`${k('Shift')} + phím`, 'Quay ngược chiều kim đồng hồ'],
        [k('M E S'), 'Quay lớp giữa (khối lẻ)'],
        [k('X Y Z'), 'Xoay cả khối theo trục'],
        [`${k('2–9')} rồi phím mặt`, 'Quay lớp bên trong, ví dụ 2 rồi R = lớp thứ 2 bên phải (khối 4×4 trở lên)'],
        [`${k('← ↑ ↓ →')} · ${k('+')} ${k('-')}`, 'Xoay góc nhìn camera và thu phóng'],
      ])
      : `<div class="keygrid">${boundMoves.map((c) => `<span><kbd>${formatKey(map[c.id])}</kbd>${c.id}</span>`).join('')}</div>`
        + `<p style="color:var(--muted);font-size:13px;margin-top:8px">${k('Shift')} + phím để quay ngược. Dùng ${k('← ↑ ↓ →')} và ${k('+')} ${k('-')} để xoay góc nhìn.</p>`;

  const actKey = (id, fb) => (map[id] ? k(formatKey(map[id])) : fb);
  $('#help-body').innerHTML = `<h3>Quay khối</h3>${turns}<h3>Thao tác</h3>${rows([
    [actKey('scramble', 'Chưa gán'), 'Xáo trộn và chuẩn bị tính giờ'],
    [`${map.undo ? `${k(formatKey(map.undo))} / ` : ''}${k('Ctrl Z')}`, 'Hoàn tác'],
    [`${map.redo ? `${k(formatKey(map.redo))} / ` : ''}${k('Ctrl Y')} / ${k('Ctrl Shift Z')}`, 'Làm lại'],
    [actKey('reset', 'Chưa gán'), 'Đặt lại khối'],
    [actKey('view', 'Chưa gán'), 'Góc nhìn mặc định'],
    [`${k('Num1')} ${k('Num3')} ${k('Num7')}`, 'Nhìn từ Trước / Phải / Trên (thêm Ctrl để nhìn từ phía ngược lại)'],
    [k('`'), 'Ẩn / hiện bảng thuộc tính'],
    [k('Esc'), 'Đóng bảng / hộp thoại'],
  ])}<h3>Chuột</h3>${rows(mode === 'keyboard'
    ? [['Đang ở chế độ Chỉ phím', 'Kéo và cuộn chuột trên vùng 3D đã được tắt (vẫn bấm được thanh công cụ và trục góc nhìn).']]
    : [
      ['Kéo chuột trái trên khối', 'Xoay lớp theo hướng kéo (chỉ xoay khi kéo rõ hướng)'],
      ['Kéo chuột phải / chuột giữa', 'Luôn xoay góc nhìn quanh khối — kể cả khi trỏ trực tiếp lên Rubik'],
      ['Kéo chuột trái trên nền', 'Xoay góc nhìn quanh khối'],
      ['Cuộn chuột', 'Thu phóng gần / xa'],
      ['Bấm trục ở góc phải', 'Nhảy tới góc nhìn theo trục như Blender'],
    ])}`;
}
const openHelp = () => { renderKeyHints(); $('#help').showModal(); };

const toggleFullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch?.(() => {});

const ACTIONS = {
  scramble: doScramble, reset: resetCube, undo, redo, solve: autoSolve, view: resetView,
  fullscreen: toggleFullscreen, settings: toggleProps, help: openHelp, pad: togglePad,
  'edit-keys': openKeysDialog,
  'clear-stats': () => { solves = solves.filter((s) => s.n !== n); save('rs.solves', solves); renderStats(); toast(`Đã xoá thống kê ${n}×${n}`); },
  defaults: () => {
    const size = settings.size;
    Object.assign(settings, DEFAULTS);
    invalidateBindings();
    save('rs.settings', settings);
    syncInputs();
    for (const k in settings) if (k !== 'size' || size !== settings.size) applySetting(k);
    toast('Đã khôi phục cài đặt mặc định');
  },
};
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-action]');
  if (a) { ACTIONS[a.dataset.action]?.(); return; }
  const t = e.target.closest('[data-turn]');
  if (t) userTurn(t.dataset.turn);
});

// ---------- settings binding ----------
const OUT = {
  speed: (v) => `${v}×`,
  sensitivity: (v) => `${v.toFixed(1)}×`,
  scrambleLen: (v) => (v ? `${v} nước` : `Tự động (${scrambleLength(n)})`),
  brightness: (v) => `${Math.round(v * 100)}%`,
  fov: (v) => `${v}°`,
};
function syncInputs() {
  for (const el of $$('[data-setting]')) {
    const v = settings[el.dataset.setting];
    if (el.type === 'checkbox') el.checked = v;
    else if (el.type === 'radio') el.checked = String(v) === el.value;
    else el.value = v;
  }
  for (const o of $$('[data-out]')) o.textContent = OUT[o.dataset.out](settings[o.dataset.out]);
}
function applyQuality() {
  const dpr = devicePixelRatio || 1;
  const cap = settings.quality === 'low' ? 1 : settings.quality === 'high' ? 2 : isMobile ? 1.25 : 1.5;
  renderer.setPixelRatio(Math.min(dpr, cap));
  resize();
}
function applySetting(k) {
  switch (k) {
    case 'labels': case 'names': case 'hints': refreshLabels(); break;
    case 'controlMode': applyControlMode(); break;
    case 'keymap': case 'customBindings': invalidateBindings(); refreshLabels(); renderKeyHints(); break;
    case 'grid': floor.visible = settings.grid; markDirty(false); break;
    case 'autoRotate': controls.autoRotate = settings.autoRotate; markDirty(false); break;
    case 'animStyle': view.setAnimStyle(settings.animStyle); break;
    case 'size':
      n = settings.size;
      resetCube(); placeFloor(); refreshLabels(); renderPad(); renderStats(); resetView();
      controls.minDistance = n * 1.2;
      syncInputs();
      break;
    case 'scheme': view.setScheme(settings.scheme); refreshLabels(); renderPad(); markDirty(false); break;
    case 'sensitivity': controls.rotateSpeed = settings.sensitivity; break;
    case 'brightness': renderer.toneMappingExposure = 0.9 * settings.brightness; markDirty(false); break;
    case 'fov': camera.fov = settings.fov; camera.updateProjectionMatrix(); markDirty(false); break;
    case 'quality': applyQuality(); break;
    case 'shadows': key.castShadow = settings.shadows; catcher.visible = settings.shadows; markDirty(true); break;
  }
}
for (const el of $$('[data-setting]')) {
  el.addEventListener(el.type === 'range' ? 'input' : 'change', () => {
    const k = el.dataset.setting;
    settings[k] = el.type === 'checkbox' ? el.checked : typeof DEFAULTS[k] === 'number' ? Number(el.value) : el.value;
    if (k === 'keymap' && settings.keymap === 'custom' && !settings.customBindings) {
      settings.customBindings = clonePreset('notation');
    }
    save('rs.settings', settings);
    if (OUT[k]) $(`[data-out="${k}"]`).textContent = OUT[k](settings[k]);
    applySetting(k);
  });
}

// ---------- keyboard ----------
let depth = 0;
const depthChip = $('#depth');
const NUMPAD_VIEWS = { Numpad1: [0, 0, 1], Numpad3: [1, 0, 0], Numpad7: [0, 1, 0] };
const ARROW_NAV = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
  '+': 'in', '=': 'in', '-': 'out', _: 'out',
};
const WASD_NAV = { a: 'left', d: 'right', w: 'up', s: 'down' };

addEventListener('keydown', (e) => {
  if ($('#help').open || keysDialog.open) return; // dialogs own keyboard while open
  const tgt = e.target;
  if (tgt.closest?.('input, select, textarea')) return;
  const onControl = tgt.closest?.('button, [role="button"], summary, a');
  if (onControl && (e.key === ' ' || e.key === 'Enter')) return; // keep native activation

  if (NUMPAD_VIEWS[e.code]) {
    const v = new THREE.Vector3(...NUMPAD_VIEWS[e.code]);
    if (e.ctrlKey) v.negate();
    snapView(v);
    e.preventDefault();
    return;
  }
  const k = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) {
    if (k === 'z') { e.shiftKey ? redo() : undo(); e.preventDefault(); }
    else if (k === 'y') { redo(); e.preventDefault(); }
    return;
  }
  if (e.altKey) return;
  switch (e.key) {
    case '`': toggleProps(); return;
    case '?': heldNav.clear(); openHelp(); return;
    case 'Escape': setPropsOpen(false); return;
  }

  const mode = effectiveMode();
  const map = activeBindings();
  let match = resolveKey(map, e.key, e.shiftKey);
  // In mouse-only mode, block face/slice keys (U R L D F B M E S) while keeping whole-cube rotations & basic actions.
  if (mode === 'mouse' && match?.kind === 'move' && !isRotation(match.token)) match = null;

  if (match) {
    e.preventDefault();
    if (match.kind === 'action') {
      if (match.action === 'scramble' && e.repeat) return;
      ACTIONS[match.action]?.();
      return;
    }
    if (e.repeat) return;
    let t = match.token;
    if (depth > 1 && /^[URFDLB]'?$/.test(t)) t = depth + t;
    depth = 0;
    depthChip.classList.remove('show');
    userTurn(t);
    return;
  }

  // Camera orbit keys: arrows & +/- in all modes, plus WASD when in mouse-only mode.
  const nav = ARROW_NAV[e.key] || (mode === 'mouse' ? WASD_NAV[k] : null);
  if (nav) {
    e.preventDefault();
    heldNav.add(nav);
    markDirty(false);
    return;
  }

  if (e.repeat || mode === 'mouse') return;
  if (/^[2-9]$/.test(e.key)) {
    depth = +e.key <= n - 1 ? +e.key : 0;
    depthChip.textContent = depth ? `Lớp ${depth} → chọn mặt` : `Khối ${n}×${n} không có lớp ${e.key}`;
    depthChip.classList.add('show');
    clearTimeout(depthChip._t);
    depthChip._t = setTimeout(() => { depth = 0; depthChip.classList.remove('show'); }, 1800);
  }
});

addEventListener('keyup', (e) => {
  const a = ARROW_NAV[e.key];
  if (a) heldNav.delete(a);
  const w = WASD_NAV[e.key.toLowerCase()];
  if (w) heldNav.delete(w);
});
addEventListener('blur', () => {
  heldNav.clear();
  drag = null;
  controls.enabled = effectiveMode() !== 'keyboard';
});

// ---------- device + resize ----------
function resize() {
  viewW = innerWidth;
  viewH = innerHeight;
  renderer.setSize(viewW, viewH, false);
  camera.aspect = viewW / viewH;
  camera.updateProjectionMatrix();
  markDirty(false);
}
function onDeviceChange() {
  isMobile = detectMobile();
  document.documentElement.dataset.device = isMobile ? 'mobile' : 'desktop';
  setPropsOpen(!isMobile && innerWidth >= 1100); // narrow windows: keep the cube unobstructed
  applyQuality();
  applyControlMode();
}
mqCoarse.addEventListener('change', onDeviceChange);
mqNarrow.addEventListener('change', onDeviceChange);
addEventListener('resize', resize);

// ---------- boot ----------
syncInputs();
for (const k of ['grid', 'autoRotate', 'animStyle', 'sensitivity', 'brightness', 'fov', 'shadows']) applySetting(k);
controls.minDistance = n * 1.2;
placeFloor();
renderPad();
renderStats();
updateHUD();
onDeviceChange();
camera.position.copy(homePos()).multiplyScalar(2.2);
resetView();

const clock = new THREE.Clock();
const lastCamPos = new THREE.Vector3(9e9, 9e9, 9e9);
const lastCamQ = new THREE.Quaternion(9, 9, 9, 9);
let prevBusy = false;

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  const cubeMoved = view.update(dt);
  const camTweaked = stepNavCamera(dt) || stepCamera(dt);
  const ctrlMoved = controls.update();
  tickTimer(performance.now());

  if (cubeMoved || prevBusy) { dirty = true; shadowDirty = true; }
  prevBusy = view.busy;

  const camMoved = camera.position.distanceToSquared(lastCamPos) > 1e-10
    || Math.abs(camera.quaternion.dot(lastCamQ)) < 0.9999999;

  if (dirty || camTweaked || ctrlMoved || camMoved) {
    lastCamPos.copy(camera.position);
    lastCamQ.copy(camera.quaternion);
    if (shadowDirty && settings.shadows) {
      renderer.shadowMap.needsUpdate = true;
      shadowDirty = false;
    }
    renderer.render(scene, camera);
    updateGizmo(dirty);
    updateLabels(dirty);
    dirty = false;
  }
});
