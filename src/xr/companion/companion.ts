/**
 * Mochi, the companion's body: an abstract holographic assistant, no face, no creature. A bright core
 * sits inside three gyroscope rings that turn at their own pace, and a voice ring around the core
 * ripples while it speaks. Mood shows only in the light: its hue (always in the cyan family), how fast
 * the rings turn and how strongly the core breathes. It sits just outside the lower-left corner of
 * the card you are reading, a little in front of it, so it is in view whenever you read and never
 * hidden behind the card or covering its text. With no card open it waits at the left end of the
 * menu. A small gold badge shows how many possible links it has found; its bubble says what and why,
 * with buttons to act on it. A pinch on Mochi pokes it.
 *
 * Human factors: it moves with the card (never head-locked), its idle motion is a slow 5 mm bob, the
 * bubble is drawn on top so nothing hides it, it steps aside while you write, search or read the
 * insights panel, and with "reduce motion" the rings stand still.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Group,
  LineBasicMaterial,
  LineLoop,
  Mesh,
  MeshBasicMaterial,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
} from '@iwsdk/core';
import { COLORS } from '../theme';
import { drawButton, font, glassBox, wrap, type Ctx } from '../ui/draw';
import { Surface } from '../ui/surface';
import { t } from '../../app/i18n';
import type { Act, Mood, Speech, SpeechButton } from './brain';
import { damp, follow } from '../motion/ease';

/** The light of each mood, all in the cyan family, and how lively the rings are. */
const MOOD: Record<Mood, { color: string; spin: number; glow: number }> = {
  idle: { color: '#5ff2ff', spin: 1, glow: 1 },
  happy: { color: '#8ffcff', spin: 1.8, glow: 1.25 },
  love: { color: '#a6ecff', spin: 1.4, glow: 1.35 },
  sleep: { color: '#2b8ea6', spin: 0.25, glow: 0.45 },
  surprised: { color: '#e6fdff', spin: 2.6, glow: 1.6 },
  curious: { color: '#4fb6ff', spin: 1.3, glow: 1.1 },
};

/** The core's shell: light gathers at its edges (fresnel), so it reads as a glowing orb. */
const SHELL_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const SHELL_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uGlow;
varying vec3 vN;
varying vec3 vV;
void main() {
  float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
  gl_FragColor = vec4(uColor * (0.12 + f) * uGlow, 1.0);
}`;

/** A soft round glow for the core (drawn once). */
function glowTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.18, 'rgba(255,255,255,0.75)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.18)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

const CENTRE_Y = 0.45;
const VOICE_N = 96;

const BW = 960;
const BH = 440;

const label = (b: SpeechButton): string => {
  const tr = t();
  return { show: tr.petBtnShow, connect: tr.petBtnConnect, dismiss: tr.petBtnDismiss, next: tr.petShow, insights: tr.petInsights }[b];
};

/** The speech bubble: what it noticed, why, and up to three buttons. Drawn on top of everything. */
export class Bubble extends Surface {
  speech: Speech | null = null;

  constructor() {
    super(0.36, BW, BH);
    this.mesh.name = 'companion-bubble';
    this.mesh.renderOrder = 40;
    this.mesh.material.depthTest = false;
  }

  set(s: Speech | null): void {
    if (s === this.speech) return;
    this.speech = s;
    this.mesh.visible = !!s;
    this.invalidate();
  }

  protected paint(ctx: Ctx): void {
    ctx.clearRect(0, 0, BW, BH);
    const s = this.speech;
    if (!s) return;
    const n = s.buttons.length;
    ctx.font = font(44, 650);
    const lines = wrap(ctx, s.text, BW - 110, 2);
    ctx.font = font(32, 400);
    const subs = s.sub ? wrap(ctx, s.sub, BW - 110, 2) : [];
    const h = 56 + lines.length * 56 + subs.length * 42 + (subs.length ? 10 : 0) + (n ? 100 : 0);
    const y0 = BH - h - 6;
    glassBox(ctx, 24, y0 + 4, BW - 48, h - 8, 18, COLORS.accent, 0.45, 'rgba(4, 22, 30, 0.9)');
    ctx.textBaseline = 'middle';
    ctx.font = font(44, 650);
    ctx.fillStyle = COLORS.text;
    lines.forEach((l, i) => ctx.fillText(l, 50, y0 + 50 + i * 56));
    ctx.font = font(32, 400);
    ctx.fillStyle = COLORS.textDim;
    const subY = y0 + 50 + lines.length * 56 - 6;
    subs.forEach((l, i) => ctx.fillText(l, 50, subY + i * 42));
    let x = 44;
    const by = y0 + h - 96;
    for (const b of s.buttons) {
      ctx.font = font(32, 700);
      const w = Math.max(170, ctx.measureText(label(b)).width + 60);
      const r = { x, y: by, w, h: 76 };
      drawButton(ctx, r, label(b), b === 'dismiss' ? 'ghost' : b === 'connect' ? 'primary' : 'gold', this.isHover(b), 32);
      this.hit({ id: b, ...r });
      x += w + 16;
    }
    ctx.textBaseline = 'alphabetic';
  }
}

function badgeTexture(n: number): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const g = c.getContext('2d')!;
  g.beginPath();
  g.arc(48, 48, 40, 0, Math.PI * 2);
  g.fillStyle = COLORS.gold;
  g.fill();
  g.fillStyle = '#1a1206';
  g.font = font(n > 9 ? 40 : 50, 800);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(n > 99 ? '99' : String(n), 48, 52);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

interface Anim {
  kind: Act;
  t: number;
  dur: number;
}

const DUR: Record<Act, number> = { hop: 0.45, wiggle: 0.6, spin: 0.7, nod: 0.4, look: 0.5, hearts: 1.2, wave: 0.9 };

export class Companion {
  readonly group = new Group();
  /** the pokable body (a ray target) */
  readonly body = new Group();
  readonly bubble = new Bubble();
  /** which way the bubble reaches from it: +1 to your right (it sits at the left edge of your view), -1 left */
  reach: 1 | -1 = -1;
  private readonly badge: Sprite;
  private badgeN = -1;
  private anims: Anim[] = [];
  private time = 0;
  /** how much it is running (0..1), and where in its stride */
  private running = 0;
  private stride = 0;
  private blinkAt = 2;
  private fade = 0;
  private readonly color = new Color(MOOD.idle.color);
  private spin = 1;
  private glow = 1;
  private readonly shell: ShaderMaterial;
  private readonly coreMat: MeshBasicMaterial;
  private readonly core: Mesh;
  private readonly halo: Sprite;
  private readonly ringMat: MeshBasicMaterial;
  private readonly ringMatDim: MeshBasicMaterial;
  /** the three gyroscope rings: [group, axis spin speed] */
  private readonly rings: { g: Group; speed: number }[] = [];
  private readonly voice: LineLoop;
  private readonly pulse: Mesh;
  private speech: Speech | null = null;
  /** seconds of "talking" left, and the voice level it drives */
  private talk = 0;
  private level = 0;
  shown = 1;

  constructor() {
    this.group.name = 'companion';
    const add = { transparent: true, depthWrite: false, blending: AdditiveBlending } as const;
    // the pick target: an invisible sphere the size of the rings (writes no colour, no depth)
    const pick = new Mesh(new SphereGeometry(0.46, 16, 12), new MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    pick.position.y = CENTRE_Y;
    this.body.add(pick);
    // the core: a hot point, a fresnel orb around it and a soft glow
    this.coreMat = new MeshBasicMaterial({ color: '#ffffff', ...add });
    const core = (this.core = new Mesh(new SphereGeometry(0.075, 18, 12), this.coreMat));
    core.position.y = CENTRE_Y;
    this.shell = new ShaderMaterial({
      vertexShader: SHELL_VERT,
      fragmentShader: SHELL_FRAG,
      ...add,
      uniforms: { uColor: { value: this.color.clone() }, uGlow: { value: 1 } },
    });
    const orb = new Mesh(new SphereGeometry(0.17, 28, 20), this.shell);
    orb.position.y = CENTRE_Y;
    this.halo = new Sprite(new SpriteMaterial({ map: glowTexture(), color: this.color.clone(), ...add }));
    this.halo.position.y = CENTRE_Y;
    this.halo.scale.setScalar(0.75);
    this.body.add(core, orb, this.halo);
    // three rings at different tilts, each turning about its own axis: one whole, two broken into arcs
    this.ringMat = new MeshBasicMaterial({ color: this.color.clone(), ...add });
    this.ringMatDim = new MeshBasicMaterial({ color: this.color.clone(), ...add, opacity: 0.55 });
    const spec: { r: number; arcs: number; tilt: [number, number]; speed: number; tube: number; dim: boolean }[] = [
      { r: 0.44, arcs: 1, tilt: [1.2, 0.3], speed: 0.35, tube: 0.007, dim: true },
      { r: 0.36, arcs: 3, tilt: [0.45, -0.6], speed: -0.6, tube: 0.011, dim: false },
      { r: 0.28, arcs: 2, tilt: [-0.9, 0.9], speed: 0.9, tube: 0.008, dim: false },
    ];
    for (const r of spec) {
      const tilt = new Group();
      tilt.position.y = CENTRE_Y;
      tilt.rotation.set(r.tilt[0], r.tilt[1], 0);
      const g = new Group();
      const arc = r.arcs === 1 ? Math.PI * 2 : (Math.PI * 2) / r.arcs - 0.5;
      const geo = new TorusGeometry(r.r, r.tube, 5, r.arcs === 1 ? 96 : 40, arc);
      for (let i = 0; i < r.arcs; i++) {
        const m = new Mesh(geo, r.dim ? this.ringMatDim : this.ringMat);
        m.rotation.z = (i * Math.PI * 2) / r.arcs;
        g.add(m);
      }
      tilt.add(g);
      this.body.add(tilt);
      this.rings.push({ g, speed: r.speed });
    }
    // the voice ring: faces you, its radius ripples with the voice while it speaks
    const vg = new BufferGeometry();
    vg.setAttribute('position', new BufferAttribute(new Float32Array(VOICE_N * 3), 3));
    this.voice = new LineLoop(vg, new LineBasicMaterial({ color: this.color.clone(), ...add, opacity: 0.9 }));
    this.voice.position.set(0, CENTRE_Y, 0.02);
    this.voice.frustumCulled = false;
    this.body.add(this.voice);
    this.shapeVoice(0);
    // a ring of light that spreads out once when it is pleased (instead of hearts)
    this.pulse = new Mesh(new TorusGeometry(0.3, 0.012, 5, 64), new MeshBasicMaterial({ color: this.color.clone(), ...add, opacity: 0 }));
    this.pulse.position.y = CENTRE_Y;
    this.pulse.visible = false;
    this.body.add(this.pulse);
    for (const o of [core, orb, this.halo, this.voice, this.pulse]) o.raycast = () => undefined;
    for (const r of this.rings) r.g.traverse((o) => (o.raycast = () => undefined));
    this.badge = new Sprite(new SpriteMaterial({ map: badgeTexture(0), transparent: true, depthTest: false }));
    this.badge.scale.setScalar(0.32);
    this.badge.position.set(0.42, 0.9, 0.1);
    this.badge.renderOrder = 41;
    this.badge.raycast = () => undefined;
    this.badge.visible = false;
    this.group.add(this.badge);
    this.group.add(this.body);
    this.group.traverse((o) => {
      if (o !== this.badge) o.renderOrder = 30;
    });
    this.bubble.mesh.visible = false;
  }

  /** Lay the voice ring out: a circle, rippled by `amp` (0 = still). */
  private shapeVoice(amp: number): void {
    const p = this.voice.geometry.getAttribute('position') as BufferAttribute;
    const t = this.time;
    for (let i = 0; i < VOICE_N; i++) {
      const a = (i / VOICE_N) * Math.PI * 2;
      const w = Math.sin(a * 6 + t * 9) * 0.5 + Math.sin(a * 11 - t * 13) * 0.3 + Math.sin(a * 3 + t * 5) * 0.2;
      const r = 0.21 + amp * 0.045 * w;
      p.setXYZ(i, Math.cos(a) * r, Math.sin(a) * r, 0);
    }
    p.needsUpdate = true;
  }

  /** How many possible links are waiting (0 hides the badge). */
  setBadge(n: number): void {
    if (n === this.badgeN) return;
    this.badgeN = n;
    this.badge.visible = n > 0;
    if (n > 0) {
      this.badge.material.map?.dispose();
      this.badge.material.map = badgeTexture(n);
      this.badge.material.needsUpdate = true;
    }
  }

  play(a: Act): void {
    this.anims = this.anims.filter((x) => x.kind !== a);
    this.anims.push({ kind: a, t: 0, dur: DUR[a] });
  }

  /**
   * Per frame. `at`: where it floats (world), `eye`: your head, `size`: body height (m),
   * `look`: optional point it should glance at (the note it talks about).
   */
  update(dt: number, at: Vector3, eye: Vector3, size: number, mood: Mood, speech: Speech | null, reduced: boolean, look?: Vector3 | null): void {
    this.time += dt;
    this.fade = damp(this.fade, this.shown, this.shown ? 5 : 10, dt); // steps aside quickly, returns gently
    this.group.visible = this.fade > 0.02;
    if (!this.group.visible) {
      this.bubble.mesh.visible = false;
      return;
    }
    const first = this.group.position.lengthSq() === 0;
    const was = this.group.position.clone();
    if (first) this.group.position.copy(at);
    else {
      // it runs to a new spot (at most 1.6 m/s) and settles into it gently
      const to = at.clone().sub(this.group.position);
      const d = to.length();
      const step = Math.min(d * follow(6, dt), 1.6 * dt);
      if (d > 1e-5) this.group.position.addScaledVector(to, step / d);
    }
    const speed = dt > 0 ? this.group.position.distanceTo(was) / dt : 0;
    this.running = damp(this.running, reduced ? 0 : Math.min(1, speed / 0.5), 10, dt);
    this.group.scale.setScalar(size * (0.6 + 0.4 * this.fade));
    // face you, turning a little towards what it talks about
    // (blend directions, not points: a note far behind it must not turn its back on you)
    const pos = this.group.position;
    const dir = new Vector3(eye.x - pos.x, 0, eye.z - pos.z).normalize();
    if (look) dir.multiplyScalar(0.75).addScaledVector(new Vector3(look.x - pos.x, 0, look.z - pos.z).normalize(), 0.25);
    this.group.lookAt(pos.x + dir.x, pos.y, pos.z + dir.z);

    // mood: the hue, the pace of the rings and the strength of the light ease towards it
    const m = MOOD[mood];
    const k = follow(3, dt);
    this.color.lerp(new Color(m.color), k);
    this.spin += (m.spin - this.spin) * k;
    this.glow += (m.glow - this.glow) * k;
    // talking: a new line starts the voice for about as long as it takes to read it
    if (speech !== this.speech) {
      this.speech = speech;
      if (speech) this.talk = Math.min(4, 0.8 + speech.text.length * 0.035);
    }
    this.talk = Math.max(0, this.talk - dt);
    this.level = damp(this.level, this.talk > 0 ? 1 : 0, 8, dt);

    // idle: a slow bob (5 mm at 0.45 Hz) and a slow breath of light; a "blink" is a brief dip of the core
    const breath = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(this.time * 1.25);
    this.blinkAt -= dt;
    const blink = this.blinkAt < 0.12 && this.blinkAt > 0;
    if (this.blinkAt <= 0) this.blinkAt = 3.5 + ((this.time * 7.3) % 4);
    let y = reduced ? 0 : Math.sin(this.time * 2.8) * 0.05;
    let rotY = 0;
    let rotZ = 0;
    // running: quick little bounds, leaning into the run
    if (this.running > 0.02) {
      this.stride += dt * 15;
      y += Math.abs(Math.sin(this.stride)) * 0.35 * this.running;
      const v = this.group.position.clone().sub(was);
      const side = v.dot(new Vector3().crossVectors(new Vector3(0, 1, 0), dir)) >= 0 ? 1 : -1;
      rotZ += -0.3 * side * this.running;
    }
    let coreS = 1 + (reduced ? 0 : 0.12 * this.level * Math.abs(Math.sin(this.time * 11)));
    let burst = 0;
    let pulseK = -1;
    for (const a of this.anims) {
      a.t += dt;
      const t = Math.min(1, a.t / a.dur);
      if (reduced && a.kind !== 'hearts') continue;
      switch (a.kind) {
        case 'hop':
          y += Math.sin(t * Math.PI) * 0.18;
          break;
        case 'wiggle':
          rotZ += Math.sin(t * Math.PI * 4) * 0.15 * (1 - t);
          break;
        case 'spin':
        case 'wave':
          burst += Math.sin(t * Math.PI) * 6;
          break;
        case 'nod':
          coreS *= 1 + Math.sin(t * Math.PI) * 0.35;
          break;
        case 'look':
          rotY += Math.sin(t * Math.PI) * 0.35;
          break;
        case 'hearts':
          pulseK = t;
          break;
      }
    }
    this.anims = this.anims.filter((a) => a.t < a.dur);
    this.body.position.y = y;
    this.body.rotation.set(0, rotY, rotZ);
    if (!reduced) for (const r of this.rings) r.g.rotation.z += r.speed * (this.spin + burst) * dt;

    const light = this.glow * (0.75 + 0.25 * breath) * (blink ? 0.45 : 1) * (1 + 0.35 * this.level);
    this.coreMat.color.copy(this.color).lerp(new Color('#ffffff'), 0.6).multiplyScalar(light);
    this.core.scale.setScalar(coreS);
    (this.shell.uniforms.uColor!.value as Color).copy(this.color);
    this.shell.uniforms.uGlow!.value = 1.2 * light;
    this.halo.material.color.copy(this.color).multiplyScalar(0.55 * light);
    this.halo.scale.setScalar(0.75 * coreS);
    this.ringMat.color.copy(this.color).multiplyScalar(Math.min(1.4, 0.8 + 0.3 * this.glow));
    this.ringMatDim.color.copy(this.color);
    const vm = this.voice.material as LineBasicMaterial;
    vm.color.copy(this.color);
    vm.opacity = 0.35 + 0.6 * this.level;
    this.shapeVoice(reduced ? 0 : this.level);
    this.pulse.visible = pulseK >= 0;
    if (pulseK >= 0) {
      const pm = this.pulse.material as MeshBasicMaterial;
      pm.color.copy(this.color);
      pm.opacity = Math.sin(pulseK * Math.PI) * 0.9;
      this.pulse.scale.setScalar(0.6 + pulseK * 1.4);
    }

    // bubble: just above it, reaching towards the middle of your view (`reach`), facing you
    this.bubble.set(this.fade > 0.5 ? speech : null);
    if (this.bubble.mesh.visible) {
      const toEye = eye.clone().sub(this.group.position).setY(0).normalize();
      const right = new Vector3().crossVectors(new Vector3(0, 1, 0), toEye).normalize();
      const p = this.group.position
        .clone()
        .addScaledVector(right, this.reach * (this.bubble.widthM / 2 - size * 0.6))
        .addScaledVector(toEye, 0.01)
        .setY(this.group.position.y + size * 1.05 + this.bubble.heightM / 2);
      this.bubble.mesh.position.copy(p);
      this.bubble.mesh.lookAt(eye);
      this.bubble.update();
    }
  }
}
