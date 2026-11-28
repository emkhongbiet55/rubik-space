import { invertToken } from './cube-logic.js';

export const MOVE_COMMANDS = [
  { id: 'U', label: 'Mặt Trên', face: 'U' },
  { id: "U'", label: 'Trên ngược', face: 'U', optional: true },
  { id: 'D', label: 'Mặt Dưới', face: 'D' },
  { id: "D'", label: 'Dưới ngược', face: 'D', optional: true },
  { id: 'F', label: 'Mặt Trước', face: 'F' },
  { id: "F'", label: 'Trước ngược', face: 'F', optional: true },
  { id: 'B', label: 'Mặt Sau', face: 'B' },
  { id: "B'", label: 'Sau ngược', face: 'B', optional: true },
  { id: 'R', label: 'Mặt Phải', face: 'R' },
  { id: "R'", label: 'Phải ngược', face: 'R', optional: true },
  { id: 'L', label: 'Mặt Trái', face: 'L' },
  { id: "L'", label: 'Trái ngược', face: 'L', optional: true },
  { id: 'M', label: 'Lớp giữa M' },
  { id: "M'", label: 'Lớp M ngược', optional: true },
  { id: 'E', label: 'Lớp giữa E' },
  { id: 'S', label: 'Lớp giữa S' },
  { id: 'x', label: 'Xoay khối X' },
  { id: "x'", label: 'Xoay X ngược', optional: true },
  { id: 'y', label: 'Xoay khối Y' },
  { id: "y'", label: 'Xoay Y ngược', optional: true },
  { id: 'z', label: 'Xoay khối Z' },
  { id: "z'", label: 'Xoay Z ngược', optional: true },
];

export const ACTION_COMMANDS = [
  { id: 'scramble', label: 'Xáo trộn' },
  { id: 'undo', label: 'Hoàn tác' },
  { id: 'redo', label: 'Làm lại', optional: true },
  { id: 'reset', label: 'Đặt lại khối' },
  { id: 'view', label: 'Góc nhìn mặc định' },
];

export const ALL_COMMANDS = [...MOVE_COMMANDS, ...ACTION_COMMANDS];
const MOVE_IDS = new Set(MOVE_COMMANDS.map((c) => c.id));
const BLOCKED_KEYS = new Set(['shift', 'control', 'alt', 'meta', 'escape', 'tab', 'enter', 'capslock', 'dead']);

export const PRESETS = {
  notation: {
    U: 'u', D: 'd', F: 'f', B: 'b', R: 'r', L: 'l',
    M: 'm', E: 'e', S: 's', x: 'x', y: 'y', z: 'z',
    scramble: ' ', undo: 'backspace', redo: '', reset: 'delete', view: 'home',
  },
  cstimer: {
    R: 'i', "R'": 'k', U: 'j', "U'": 'f', F: 'h', "F'": 'g',
    L: 'd', "L'": 'e', D: 's', "D'": 'l', B: 'w', "B'": 'o',
    M: '5', "M'": 'x', x: 't', "x'": 'b', y: ';', "y'": 'a', z: 'p', "z'": 'q',
    scramble: ' ', undo: 'backspace', redo: '', reset: 'delete', view: 'home',
  },
};

export function normalizeKey(key) {
  if (!key) return '';
  return key.length === 1 ? key.toLowerCase() : key.toLowerCase();
}

export function isBindableKey(key) {
  const k = normalizeKey(key);
  return Boolean(k) && !BLOCKED_KEYS.has(k);
}

const KEY_LABELS = {
  ' ': 'Space',
  backspace: 'Bksp',
  delete: 'Del',
  home: 'Home',
  end: 'End',
  pageup: 'PgUp',
  pagedown: 'PgDn',
  arrowup: '↑',
  arrowdown: '↓',
  arrowleft: '←',
  arrowright: '→',
};

export function formatKey(key) {
  const k = normalizeKey(key);
  if (!k) return '';
  return KEY_LABELS[k] ?? (k.length === 1 ? k.toUpperCase() : k.charAt(0).toUpperCase() + k.slice(1));
}

export function clonePreset(name) {
  const src = PRESETS[name] ?? PRESETS.notation;
  const out = {};
  for (const c of ALL_COMMANDS) out[c.id] = src[c.id] ?? '';
  return out;
}

// Rebinds `cmd` to `rawKey`, clearing any conflicting command that previously held that key.
export function setBinding(bindings, cmd, rawKey) {
  const k = rawKey ? normalizeKey(rawKey) : '';
  if (k && !isBindableKey(k)) return { bindings, cleared: null, rejected: true };
  const next = { ...bindings };
  let cleared = null;
  if (k) {
    for (const [id, bound] of Object.entries(next)) {
      if (id !== cmd && bound === k) {
        next[id] = '';
        cleared = id;
      }
    }
  }
  next[cmd] = k;
  return { bindings: next, cleared, rejected: false };
}

export function resolveKey(bindings, rawKey, shiftKey = false) {
  const k = normalizeKey(rawKey);
  if (!k) return null;
  for (const [id, bound] of Object.entries(bindings)) {
    if (bound !== k) continue;
    if (MOVE_IDS.has(id)) {
      return { kind: 'move', token: shiftKey ? invertToken(id) : id, base: id };
    }
    return { kind: 'action', action: id };
  }
  return null;
}

export function commandLabel(id) {
  return ALL_COMMANDS.find((c) => c.id === id)?.label ?? id;
}
