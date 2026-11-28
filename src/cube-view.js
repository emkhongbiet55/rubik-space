import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { FACE_DEF, rotateVec } from './cube-logic.js';

export const SCHEMES = {
  classic: { U: '#E6EAF0', D: '#F5C400', F: '#009E49', B: '#0051BA', R: '#C81D25', L: '#FF6D00' },
  neon: { U: '#E8EEF5', D: '#FACC15', F: '#22C55E', B: '#3B82F6', R: '#EF4444', L: '#F97316' },
  pastel: { U: '#E8ECF2', D: '#FDE07A', F: '#7CE3A2', B: '#82BAFC', R: '#F89696', L: '#FBB063' },
};

export const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeSpring = (t) => {
  const c1 = 1.35, c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
};

function roundedSquare(size, r) {
  const h = size / 2, s = new THREE.Shape();
  s.moveTo(-h + r, -h); s.lineTo(h - r, -h); s.quadraticCurveTo(h, -h, h, -h + r);
  s.lineTo(h, h - r); s.quadraticCurveTo(h, h, h - r, h);
  s.lineTo(-h + r, h); s.quadraticCurveTo(-h, h, -h, h - r);
  s.lineTo(-h, -h + r); s.quadraticCurveTo(-h, -h, -h + r, -h);
  return new THREE.ShapeGeometry(s, 3);
}

const _snapMat = new THREE.Matrix4();

// Visual cube: cubies live in `group`; a turn re-parents a layer to `pivot`,
// animates it (with optional magnetic overshoot + slice lift), then bakes transforms back.
export class CubeView {
  constructor(scheme, animStyle = 'spring') {
    this.group = new THREE.Group();
    this.pivot = new THREE.Object3D();
    this.group.add(this.pivot);
    // 2 bevel segments keeps smooth rounded edges while cutting triangle count >50%.
    this.bodyGeo = new RoundedBoxGeometry(0.98, 0.98, 0.98, 2, 0.1);
    this.stickerGeo = roundedSquare(0.84, 0.14);
    this.bodyMat = new THREE.MeshStandardMaterial({ color: 0x101218, roughness: 0.45, metalness: 0.12, envMapIntensity: 0.45 });
    this.mats = {};
    for (const f of 'URFDLB') {
      this.mats[f] = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.02, envMapIntensity: 0.25 });
    }
    // Single 12-triangle invisible proxy for instant raycasting regardless of cube size.
    this.hitBox = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ visible: false }));
    this.group.add(this.hitBox);
    this.animStyle = animStyle;
    this.n = 3;
    this.setScheme(scheme);
    this.queue = []; this.cur = null; this.spin = null; this.idleCbs = [];
  }

  setScheme(name) {
    const s = SCHEMES[name];
    for (const f in this.mats) {
      this.mats[f].color.set(s[f]);
      this.mats[f].emissive.set(name === 'neon' ? s[f] : '#000000');
      this.mats[f].emissiveIntensity = 0.14;
    }
  }

  setAnimStyle(style) { this.animStyle = style; }

  build(n) {
    this.n = n;
    for (const c of [...this.group.children]) if (c !== this.pivot && c !== this.hitBox) this.group.remove(c);
    for (const c of [...this.pivot.children]) this.pivot.remove(c);
    this.pivot.rotation.set(0, 0, 0);
    this.pivot.position.set(0, 0, 0);
    this.pivot.scale.setScalar(1);
    this.group.rotation.set(0, 0, 0);
    this.group.position.set(0, 0, 0);
    this.hitBox.scale.setScalar(n);
    this.queue = []; this.cur = null; this.spin = null; this.idleCbs = [];
    const m = n - 1, nv = new THREE.Vector3();
    for (let x = -m; x <= m; x += 2) for (let y = -m; y <= m; y += 2) for (let z = -m; z <= m; z += 2) {
      const pos = [x, y, z];
      if (pos.every((c) => Math.abs(c) < m)) continue; // hidden core
      const cubie = new THREE.Group();
      const body = new THREE.Mesh(this.bodyGeo, this.bodyMat);
      body.castShadow = true;
      cubie.add(body);
      for (const [f, [axis, side]] of Object.entries(FACE_DEF)) {
        if (pos[axis] !== side * m) continue;
        nv.set(0, 0, 0).setComponent(axis, side);
        const st = new THREE.Mesh(this.stickerGeo, this.mats[f]);
        st.position.copy(nv).multiplyScalar(0.492);
        st.lookAt(nv.multiplyScalar(2)); // cubie is still at origin, so world == local
        cubie.add(st);
      }
      cubie.position.set(x / 2, y / 2, z / 2);
      cubie.userData.pos = pos;
      this.group.add(cubie);
    }
  }

  enqueue(move, ms) { this.queue.push({ move, ms }); }
  get spinning() { return !!this.spin; }
  get busy() { return !!this.cur || this.queue.length > 0 || !!this.spin; }
  whenIdle(cb) { this.busy ? this.idleCbs.push(cb) : cb(); }
  celebrate() { this.spin = { t: 0 }; }

  // Returns true if any visual transform changed this frame.
  update(dt) {
    let changed = false;
    if (!this.cur && this.queue.length) this.start(this.queue.shift());
    if (this.cur) {
      changed = true;
      const c = this.cur;
      // Catch up when the user types faster than the animation.
      const ms = c.ms / Math.min(1 + this.queue.length * 0.5, 4);
      c.t = ms > 0 ? c.t + (dt * 1000) / ms : 1;
      const p = Math.min(c.t, 1);
      const axisKey = 'xyz'[c.move.axis];
      const useSpring = this.animStyle === 'spring' && this.queue.length === 0 && ms >= 90;
      const curve = useSpring ? easeSpring(p) : ease(p);

      this.pivot.rotation.set(0, 0, 0);
      this.pivot.rotation[axisKey] = (c.move.dir * Math.PI) / 2 * curve;

      // Subtle tactile slice lift & micro-pop during single-layer turns.
      this.pivot.position.set(0, 0, 0);
      if (ms > 0 && c.move.layers.length < this.n) {
        const lift = Math.sin(p * Math.PI) * (useSpring ? 1 : 0.45);
        const layer = c.move.layers[0];
        if (layer !== 0) this.pivot.position[axisKey] = Math.sign(layer) * lift * 0.045;
        this.pivot.scale.setScalar(1 + lift * 0.015);
      } else {
        this.pivot.scale.setScalar(1);
      }
      if (c.t >= 1) this.finish();
    }
    if (this.spin) {
      changed = true;
      this.spin.t = Math.min(1, this.spin.t + dt / 1.4);
      const p = this.spin.t;
      this.group.rotation.y = ease(p) * Math.PI * 2;
      this.group.position.y = Math.sin(p * Math.PI) * 0.25;
      if (p === 1) { this.group.rotation.y = 0; this.group.position.y = 0; this.spin = null; }
    }
    if (!this.busy && this.idleCbs.length) {
      const cbs = this.idleCbs; this.idleCbs = [];
      cbs.forEach((f) => f());
    }
    return changed;
  }

  start({ move, ms }) {
    this.pivot.rotation.set(0, 0, 0);
    this.pivot.position.set(0, 0, 0);
    this.pivot.scale.setScalar(1);
    this.cur = { move, ms, t: 0, cubies: [] };
    for (const c of [...this.group.children]) {
      if (c !== this.pivot && c !== this.hitBox && move.layers.includes(c.userData.pos[move.axis])) {
        this.pivot.attach(c);
        this.cur.cubies.push(c);
      }
    }
  }

  finish() {
    const { move, cubies } = this.cur;
    // Reset temporary lift/scale before re-attaching cubies so local transforms stay exact.
    this.pivot.position.set(0, 0, 0);
    this.pivot.scale.setScalar(1);
    this.pivot.rotation.set(0, 0, 0);
    this.pivot.rotation['xyz'[move.axis]] = (move.dir * Math.PI) / 2;
    this.pivot.updateMatrixWorld(true);

    for (const c of cubies) {
      this.group.attach(c);
      c.userData.pos = rotateVec(c.userData.pos, move.axis, move.dir);
      const [x, y, z] = c.userData.pos;
      c.position.set(x / 2, y / 2, z / 2);
      c.scale.setScalar(1);
      _snapMat.makeRotationFromQuaternion(c.quaternion); // snap float drift to exact quarter turns
      for (const i of [0, 1, 2, 4, 5, 6, 8, 9, 10]) _snapMat.elements[i] = Math.round(_snapMat.elements[i]);
      c.quaternion.setFromRotationMatrix(_snapMat);
    }
    this.pivot.rotation.set(0, 0, 0);
    this.cur = null;
  }
}
