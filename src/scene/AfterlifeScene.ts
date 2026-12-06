import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { VisionId } from '../narrative/AfterlifeDialogue';

type Tint = 'main' | 'cool' | 'warm';

interface Station {
  text: string;
  angle: number;
  y: number;
  radius: number;
  scale: number;
  tint: Tint;
  opacity: number;
  mirror: boolean;
  flip: boolean;
}

interface WordPlane {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  angle: number;
  baseY: number;
  radius: number;
  width: number;
  height: number;
  scale: number;
  opacity: number;
  age: number;
  delay: number;
  phase: number;
}

interface Diorama {
  group: THREE.Group;
  facing: THREE.Quaternion;
  index: number;
  age: number;
  update: (dt: number, t: number) => void;
}

const GOD_FONT = "600 68px 'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif";
const SERIF = "'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif";
const WRAP_CHARS = 18;
/** The scripture ring: fixed canvas, long replies get smaller letters rather than a wider canvas. */
const BAND_W = 8192;
const BAND_H = 160;
const bandFont = (px: number) => `600 ${px}px ${SERIF}`;
const PLANE = new THREE.PlaneGeometry(1, 1);

const VOID_VERTEX = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// A slowly folding nebula: domain-warped noise in indigo and violet with teal veins, and
// concentric ripples breathing out from overhead for the tunnel feel.
const VOID_FRAGMENT = /* glsl */ `
  varying vec3 vDir;
  uniform float uTime;
  uniform float uPulse;
  uniform float uSilence;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1.0, 0.0, 0.0)), f.x),
                   mix(hash(i + vec3(0.0, 1.0, 0.0)), hash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
               mix(mix(hash(i + vec3(0.0, 0.0, 1.0)), hash(i + vec3(1.0, 0.0, 1.0)), f.x),
                   mix(hash(i + vec3(0.0, 1.0, 1.0)), hash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 5; i++) {
      v += a * noise(p);
      p = p * 2.03 + vec3(1.7, 9.2, 3.1);
      a *= 0.5;
    }
    return v;
  }
  void main() {
    vec3 d = normalize(vDir);
    float t = uTime * 0.045;
    vec3 p = d * 2.3;
    vec3 q = p + vec3(fbm(p + t), fbm(p + vec3(5.2, 1.3, 2.8) - t), fbm(p + vec3(1.1, 7.7, 4.3) + t * 0.6));
    float n = fbm(q * 1.5 + t * 0.6);
    vec3 col = mix(vec3(0.012, 0.006, 0.035), vec3(0.07, 0.025, 0.2), smoothstep(0.25, 0.62, n));
    col = mix(col, vec3(0.36, 0.08, 0.5), smoothstep(0.56, 0.86, n));
    float veins = smoothstep(0.6, 0.72, fbm(q * 2.9 - t * 1.2));
    col += vec3(0.03, 0.42, 0.46) * veins * 0.5;
    float ripples = sin(d.y * 11.0 + n * 7.0 + uTime * 0.5) * 0.5 + 0.5;
    col += vec3(0.2, 0.08, 0.32) * ripples * 0.1;
    float horizon = exp(-abs(d.y) * 5.5);
    col += vec3(0.12, 0.05, 0.16) * horizon;
    // Kept well under white: the words need a dark sky to be read against
    col *= 0.78;
    col *= 1.0 + uPulse * 0.6;
    col *= 1.0 - uSilence * 0.93;
    gl_FragColor = vec4(col, 1.0);
  }
`;

function smooth01(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

function wrap(text: string, maxChars: number): string[] {
  const lines: string[] = [];
  let cur = '';
  for (const word of text.split(/\s+/)) {
    const next = cur ? `${cur} ${word}` : word;
    if (next.length > maxChars && cur) {
      lines.push(cur);
      cur = word;
    } else {
      cur = next;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/**
 * The afterlife: Jude stands in a folding nebula, and when God answers the answer is everywhere —
 * repeated on a ring of glowing text around the player, who can turn a full 360° — with a small
 * floating diorama of the analogy for each reply. Rendered with bloom.
 */
export class AfterlifeScene {
  readonly root = new THREE.Group();

  private readonly center: THREE.Vector3;
  private readonly renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private readonly renderPass: RenderPass;
  private readonly bloomPass: UnrealBloomPass;
  private readonly voidMat: THREE.ShaderMaterial;

  private readonly words = new THREE.Group();
  private active: WordPlane[] = [];
  private fading: WordPlane[] = [];
  private dioramas: Diorama[] = [];

  private readonly bandTex: THREE.CanvasTexture;
  private readonly bandMat: THREE.MeshBasicMaterial;
  private readonly bandCanvas: HTMLCanvasElement;
  private bandTarget = 0;

  private readonly wave: THREE.Mesh;
  private readonly waveMat: THREE.MeshBasicMaterial;
  private waveAge = 99;

  private readonly rings: { mesh: THREE.Mesh; spin: [number, number]; mat: THREE.MeshBasicMaterial }[] = [];
  private readonly particles: THREE.Points;
  private readonly keyLight: THREE.PointLight;
  private readonly fillLight: THREE.AmbientLight;

  private time = 0;
  private pulse = 0;
  private silence = 0;
  private silenceTarget = 0;
  private yaw = 0;

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera, renderer: THREE.WebGLRenderer, center: THREE.Vector3) {
    this.renderer = renderer;
    this.center = center.clone();

    // ── The void ────────────────────────────────────────────────────────────────────────
    this.voidMat = new THREE.ShaderMaterial({
      vertexShader: VOID_VERTEX,
      fragmentShader: VOID_FRAGMENT,
      uniforms: { uTime: { value: 0 }, uPulse: { value: 0 }, uSilence: { value: 0 } },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    const sky = mesh(new THREE.SphereGeometry(38, 48, 32), this.voidMat, center.x, center.y, center.z);
    sky.renderOrder = -10;
    this.root.add(sky);

    // Orbiting rings
    const ringPalette: [number, number, number][] = [
      [0.5, 0.2, 0.9],
      [0.1, 0.7, 0.8],
      [0.9, 0.2, 0.6],
      [0.9, 0.6, 0.2],
    ];
    for (let i = 0; i < 16; i++) {
      const color = ringPalette[i % ringPalette.length];
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(color[0], color[1], color[2]).multiplyScalar(0.9),
        transparent: true,
        opacity: 0.22 + Math.random() * 0.2,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      });
      const ring = mesh(new THREE.TorusGeometry(5 + Math.random() * 8, 0.008 + Math.random() * 0.014, 6, 120), mat, center.x, center.y, center.z);
      ring.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
      this.rings.push({ mesh: ring, spin: [(Math.random() - 0.5) * 0.12, (Math.random() - 0.5) * 0.12], mat });
      this.root.add(ring);
    }

    // Drifting motes
    const moteN = 900;
    const motePos = new Float32Array(moteN * 3);
    const moteCol = new Float32Array(moteN * 3);
    for (let i = 0; i < moteN; i++) {
      const dir = new THREE.Vector3().randomDirection();
      const r = 3 + Math.random() * 13;
      motePos[i * 3] = center.x + dir.x * r;
      motePos[i * 3 + 1] = center.y + dir.y * r;
      motePos[i * 3 + 2] = center.z + dir.z * r;
      const pc = ringPalette[i % ringPalette.length];
      const c = new THREE.Color(pc[0], pc[1], pc[2]).lerp(new THREE.Color(1, 1, 1), 0.4).multiplyScalar(0.8 + Math.random() * 0.8);
      moteCol[i * 3] = c.r;
      moteCol[i * 3 + 1] = c.g;
      moteCol[i * 3 + 2] = c.b;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    moteGeo.setAttribute('color', new THREE.BufferAttribute(moteCol, 3));
    this.particles = new THREE.Points(
      moteGeo,
      new THREE.PointsMaterial({ size: 0.05, vertexColors: true, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    );
    this.root.add(this.particles);

    // The band of scripture ringing the player
    this.bandCanvas = document.createElement('canvas');
    // Its size never changes: a canvas resized after its texture's first upload leaves the GPU copy stale
    this.bandCanvas.width = BAND_W;
    this.bandCanvas.height = BAND_H;
    this.bandTex = new THREE.CanvasTexture(this.bandCanvas);
    this.bandTex.colorSpace = THREE.SRGBColorSpace;
    this.bandTex.wrapS = THREE.RepeatWrapping;
    this.bandMat = new THREE.MeshBasicMaterial({
      map: this.bandTex,
      color: new THREE.Color(0.95, 0.92, 1.1),
      transparent: true,
      opacity: 0,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    // One turn of the ring measures 8192 texture pixels; the wall is as tall as 160 of them, so letters keep their shape.
    // It runs low, behind the dioramas, under the words.
    const bandHeight = ((BAND_H / BAND_W) * Math.PI * 2 * 7.4);
    const band = mesh(new THREE.CylinderGeometry(7.4, 7.4, bandHeight, 96, 1, true), this.bandMat, center.x, center.y - 0.75, center.z);
    this.root.add(band);

    // Shockwave that races outward each time God speaks
    this.waveMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.4, 1.1, 1.8),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    this.wave = mesh(new THREE.TorusGeometry(1, 0.025, 8, 96), this.waveMat, center.x, center.y, center.z);
    this.wave.rotation.x = Math.PI / 2;
    this.root.add(this.wave);

    this.keyLight = new THREE.PointLight(0xfff1dc, 36, 0, 2);
    this.keyLight.position.copy(center);
    this.fillLight = new THREE.AmbientLight(0x4a5270, 1.3);
    this.root.add(this.keyLight, this.fillLight);

    this.root.add(this.words);
    this.root.visible = false;
    scene.add(this.root);

    // ── Bloom ────────────────────────────────────────────────────────────────────────────
    this.composer = new EffectComposer(renderer);
    this.renderPass = new RenderPass(scene, camera);
    // Only true highlights bloom: the words must stay letters, not flare into blobs
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.5, 0.82);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
  }

  /** Shown for the first time, or again after a restart: begin with an empty, waiting void. */
  enter(): void {
    this.clearContent();
    this.time = 0;
    this.pulse = 0;
    this.silence = 0;
    this.silenceTarget = 0;
    this.bandTarget = 0;
    this.bandMat.opacity = 0;
    this.waveAge = 99;
    this.root.visible = true;
  }

  exit(): void {
    this.clearContent();
    this.root.visible = false;
  }

  resize(width: number, height: number): void {
    this.composer?.setPixelRatio(this.renderer.getPixelRatio());
    this.composer?.setSize(width, height);
  }

  setBloom(enabled: boolean): void {
    this.bloomPass.enabled = enabled;
  }

  /** Where the player is looking when a reply arrives; new words and dioramas appear in front of them. */
  setFacing(yaw: number): void {
    this.yaw = yaw;
  }

  /**
   * God speaks: the reply is set all around the player, sentence by sentence, and the analogy it
   * makes is staged as a little floating diorama that stays in the void afterwards.
   */
  showResponse(sentences: string[], vision: VisionId | null): void {
    this.dissolveWords();
    this.pulse = 1;
    this.waveAge = 0;
    this.silenceTarget = 0;
    this.paintBand(sentences.join('  ✦  '));
    // Quiet enough to sit behind the plaques rather than compete with them
    this.bandTarget = 0.3;

    const yaw = this.yaw;
    const stations: Station[] = [];
    sentences.forEach((text, i) => {
      // The first piece hangs high, dead ahead. The rest alternate right and left of the gaze, a little lower
      // and a step further out each pair, so none is hidden behind another or behind the diorama below.
      const side = i % 2 === 1 ? 1 : -1;
      const lead = i === 0 ? 0 : side * (0.46 + 0.6 * Math.floor((i - 1) / 2));
      const height = i === 0 ? 1.2 : i >= 3 ? 0.9 : 0.2;
      stations.push({ text, angle: yaw + lead, y: height, radius: 4.2, scale: i === 0 ? 1.75 : 1.2, tint: 'main', opacity: 1, mirror: false, flip: false });
      // The same words again on the far side of the ring
      stations.push({ text, angle: yaw + lead + Math.PI, y: 0.4, radius: 5, scale: 1.1, tint: 'cool', opacity: 0.85, mirror: false, flip: false });
    });
    // Distant echoes on every side, some mirrored or upside down
    const n = Math.max(1, sentences.length);
    for (let k = 0; k < 14; k++) {
      stations.push({
        text: sentences[k % n],
        angle: yaw + (k / 14) * Math.PI * 2 + 0.41,
        y: ((k * 5) % 9) * 0.42 - 1.5,
        radius: 9 + (k % 3) * 1.5,
        scale: 0.7,
        tint: k % 2 ? 'warm' : 'cool',
        opacity: 0.55,
        mirror: k % 3 === 0,
        flip: k % 4 === 0,
      });
    }
    stations.forEach((s, i) => this.addWord(s, i * 0.06));

    if (vision) this.addDiorama(vision);
  }

  /** God says nothing: the words drain out of the void. */
  showSilence(): void {
    this.dissolveWords();
    this.bandTarget = 0;
    this.silenceTarget = 1;
  }

  /** The last line has been said. Everything thins out toward black. */
  showEnding(): void {
    this.showSilence();
    this.pulse = 0.5;
    this.waveAge = 0;
    for (const d of this.dioramas) d.update = () => {};
  }

  update(dt: number, yaw: number): void {
    if (!this.root.visible) return;
    const time = (this.time += dt);
    this.yaw = yaw;
    this.pulse = Math.max(0, this.pulse - dt * 1.1);
    this.silence += (this.silenceTarget - this.silence) * (1 - Math.exp(-0.45 * dt));

    this.voidMat.uniforms.uTime.value = time;
    this.voidMat.uniforms.uPulse.value = this.pulse;
    this.voidMat.uniforms.uSilence.value = this.silence;
    const live = 1 - this.silence;

    for (const r of this.rings) {
      r.mesh.rotation.x += r.spin[0] * dt;
      r.mesh.rotation.y += r.spin[1] * dt;
      r.mat.opacity = r.mat.opacity * 0.98 + (0.22 + Math.sin(time * 0.6 + r.spin[0] * 50) * 0.06) * live * 0.02;
    }
    this.particles.rotation.y = time * 0.012;
    this.particles.rotation.x = Math.sin(time * 0.05) * 0.08;
    (this.particles.material as THREE.PointsMaterial).opacity = 0.85 * live;

    this.bandMat.opacity += (this.bandTarget * live - this.bandMat.opacity) * (1 - Math.exp(-2.2 * dt));
    this.bandTex.offset.x += dt * 0.01;

    this.waveAge += dt;
    const waveK = smooth01(this.waveAge / 1.6);
    this.wave.scale.setScalar(0.4 + waveK * 15);
    this.waveMat.opacity = Math.max(0, 1 - this.waveAge / 1.6) * 0.9;

    this.keyLight.intensity = 36 * (1 - this.silence * 0.75);
    this.fillLight.intensity = 1.3 * (1 - this.silence * 0.6);

    // Words fly in from further out, breathe, and dissolve again
    const place = (w: WordPlane, k: number, boost: number) => {
      const radius = w.radius + (1 - k) * 2.4;
      const float = Math.sin(time * 0.7 + w.phase) * 0.05;
      w.mesh.position.set(
        this.center.x - Math.sin(w.angle) * radius,
        this.center.y + w.baseY + float,
        this.center.z - Math.cos(w.angle) * radius,
      );
      const breathe = (1 + Math.sin(time * 0.9 + w.phase) * 0.03) * (k * w.scale + (1 - k) * w.scale * 0.6) * boost;
      w.mesh.scale.set(w.width * breathe * (w.mesh.userData.mirror ? -1 : 1), w.height * breathe, 1);
      w.material.opacity = w.opacity * k;
    };
    for (const w of this.active) {
      w.age += dt;
      place(w, smooth01((w.age - w.delay) / 0.9), 1);
    }
    for (let i = this.fading.length - 1; i >= 0; i--) {
      const w = this.fading[i];
      w.age += dt;
      const k = Math.max(0, 1 - w.age / 0.55);
      place(w, k, 1 + (1 - k) * 0.25);
      if (k === 0) {
        this.words.remove(w.mesh);
        w.material.map?.dispose();
        w.material.dispose();
        this.fading.splice(i, 1);
      }
    }

    for (let i = 0; i < this.dioramas.length; i++) {
      const d = this.dioramas[i];
      d.age += dt;
      const k = smooth01(d.age / 1.2);
      const overshoot = 1 + Math.sin(k * Math.PI) * 0.16 * (1 - k);
      d.group.scale.setScalar(Math.max(0.001, k * overshoot));
      d.group.quaternion.copy(d.facing);
      d.group.rotateY(Math.sin(time * 0.35 + i * 1.7) * 0.3);
      d.group.position.y = d.group.userData.baseY + Math.sin(time * 0.65 + i * 1.3) * 0.035;
      d.update(dt, time);
    }

    if (this.composer) this.composer.render();
  }

  // ── Words ──────────────────────────────────────────────────────────────────────────────

  private dissolveWords(): void {
    for (const w of this.active) {
      w.age = 0;
      this.fading.push(w);
    }
    this.active = [];
  }

  private addWord(s: Station, delay: number): void {
    const lines = wrap(s.text, WRAP_CHARS);
    const cv = document.createElement('canvas');
    const c = cv.getContext('2d')!;
    // Sized to the words themselves, so a short piece gets a short plaque
    c.font = GOD_FONT;
    const widest = Math.max(...lines.map((line) => c.measureText(line).width));
    cv.width = Math.max(384, Math.ceil(widest) + 150);
    cv.height = lines.length * 92 + 92;

    c.translate(cv.width / 2, cv.height / 2);
    if (s.mirror) c.scale(-1, 1);
    if (s.flip) c.scale(1, -1);
    c.font = GOD_FONT;
    c.textAlign = 'center';
    c.textBaseline = 'middle';

    // The pieces meant to be read sit on a soft dark plaque, so they hold against any part of the nebula
    const plaque = s.opacity >= 0.8;
    if (plaque) {
      c.shadowColor = 'rgba(4, 2, 12, 0.9)';
      c.shadowBlur = 40;
      c.fillStyle = s.tint === 'main' ? 'rgba(6, 3, 16, 0.8)' : 'rgba(6, 3, 16, 0.5)';
      const w = Math.min(cv.width - 24, widest + 130);
      const h = lines.length * 92 + 24;
      c.fillRect((-w) / 2, (-h) / 2, w, h);
      c.fillRect((-w) / 2, (-h) / 2, w, h);
      c.shadowBlur = 0;
    }

    c.shadowColor = s.tint === 'main' ? 'rgba(255, 214, 150, 0.6)' : s.tint === 'cool' ? 'rgba(130, 220, 255, 0.55)' : 'rgba(255, 150, 225, 0.55)';
    c.shadowBlur = 14;
    c.fillStyle = s.tint === 'main' ? '#fff8ec' : s.tint === 'cool' ? '#e6f7ff' : '#ffe6f8';
    const rows = lines.map((_line, i) => (i - (lines.length - 1) / 2) * 92);
    lines.forEach((line, i) => c.fillText(line, 0, rows[i]));
    // A second pass without the blur keeps the letters crisp inside their halo
    c.shadowBlur = 0;
    lines.forEach((line, i) => c.fillText(line, 0, rows[i]));

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    // Only a little above the bloom threshold: a halo, not a flare
    const boost = s.tint === 'main' ? 1.4 : 1.15;
    const material = new THREE.MeshBasicMaterial({
      map: tex,
      color: new THREE.Color(boost, boost, boost),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
    });
    const height = (0.2 * lines.length + 0.1) * s.scale;
    const m = new THREE.Mesh(PLANE, material);
    m.userData.mirror = s.mirror;
    m.lookAt(this.center.x, this.center.y, this.center.z);
    if (s.flip) m.rotateZ(Math.PI);
    this.words.add(m);
    this.active.push({
      mesh: m,
      material,
      angle: s.angle,
      baseY: s.y,
      radius: s.radius,
      width: height * (cv.width / cv.height),
      height,
      scale: 1,
      opacity: s.opacity,
      age: 0,
      delay,
      phase: Math.random() * Math.PI * 2,
    });
  }

  /** The whole reply, once around the ring. Seen from inside the cylinder, so it is drawn mirrored. */
  private paintBand(text: string): void {
    const c = this.bandCanvas.getContext('2d')!;
    const W = BAND_W;
    c.clearRect(0, 0, W, BAND_H);
    let px = 78;
    c.font = bandFont(px);
    const natural = c.measureText(text).width;
    if (natural > W * 0.96) px = Math.max(34, Math.floor((px * W * 0.96) / natural));

    c.save();
    c.translate(W, 0);
    c.scale(-1, 1);
    c.font = bandFont(px);
    c.textBaseline = 'middle';
    const textW = c.measureText(text).width;
    const x0 = (W - textW) / 2;
    c.shadowColor = 'rgba(30, 14, 70, 0.95)';
    c.shadowBlur = 14;
    c.fillStyle = '#f6f0ff';
    c.fillText(text, x0, BAND_H / 2);
    // A second pass without the blur keeps the letters crisp
    c.shadowBlur = 0;
    c.fillText(text, x0, BAND_H / 2);
    // A star in each of the gaps where the reply meets itself
    c.font = bandFont(Math.round(px * 0.6));
    c.textAlign = 'center';
    c.fillText('✦', x0 / 2, BAND_H / 2);
    c.fillText('✦', W - x0 / 2, BAND_H / 2);
    c.restore();
    this.bandTex.needsUpdate = true;
  }

  // ── Dioramas ───────────────────────────────────────────────────────────────────────────

  private addDiorama(vision: VisionId): void {
    const group = new THREE.Group();
    const diorama: Diorama = { group, facing: new THREE.Quaternion(), index: this.dioramas.length, age: 0, update: () => {} };

    const content = new THREE.Group();
    content.position.y = 0.46;
    // Big enough to read from where the player floats: the globe is a window, not a snow globe
    content.scale.setScalar(1.4);
    group.add(content);
    this.buildVision(vision, content, diorama);

    // Pedestal, crystal and a slow gold orbit
    group.add(mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.045, 48), solid(0x14161c, { metalness: 0.6, roughness: 0.3 }), 0, 0.022, 0));
    group.add(mesh(new THREE.TorusGeometry(0.35, 0.007, 8, 64), glow(1.6, 1.2, 0.5), 0, 0.047, 0).rotateX(Math.PI / 2));
    group.add(mesh(new THREE.SphereGeometry(0.7, 40, 28), glass(0x9fd8ff, 0.045), 0, 0.46, 0));
    group.add(mesh(new THREE.SphereGeometry(0.685, 40, 28), glow(0.25, 0.5, 0.9, 0.03), 0, 0.46, 0));
    const orbit = mesh(new THREE.TorusGeometry(0.8, 0.005, 8, 96), glow(1.8, 1.3, 0.5, 0.9), 0, 0.46, 0);
    orbit.rotation.x = Math.PI / 2 + 0.35;
    group.add(orbit);
    const innerUpdate = diorama.update;
    diorama.update = (dt, t) => {
      orbit.rotation.z += dt * 0.5;
      innerUpdate(dt, t);
    };

    // Dead ahead the first time, then spread left and right so each one keeps its own patch of sky
    const i = diorama.index;
    const angle = this.yaw + (i === 0 ? 0 : (i % 2 === 1 ? 1 : -1) * (0.62 + 0.5 * Math.floor(i / 2)));
    const distance = 3.3 + (i % 2) * 0.35;
    // Set low, like a globe on a table, leaving the air above it for the words
    const baseY = this.center.y - 1.15;
    group.position.set(this.center.x - Math.sin(angle) * distance, baseY, this.center.z - Math.cos(angle) * distance);
    group.lookAt(this.center.x, baseY, this.center.z);
    group.userData.baseY = baseY;
    diorama.facing.copy(group.quaternion);
    group.scale.setScalar(0.001);

    this.root.add(group);
    this.dioramas.push(diorama);
  }

  private buildVision(vision: VisionId, g: THREE.Group, d: Diorama): void {
    switch (vision) {
    }
  }

  private clearContent(): void {
    for (const list of [this.active, this.fading]) {
      for (const w of list) {
        this.words.remove(w.mesh);
        w.material.map?.dispose();
        w.material.dispose();
      }
    }
    this.active = [];
    this.fading = [];
    for (const d of this.dioramas) {
      this.root.remove(d.group);
      d.group.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.geometry && m.geometry !== PLANE) m.geometry.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => this.disposeMaterial(x));
        else if (mat) this.disposeMaterial(mat);
      });
    }
    this.dioramas = [];
  }

  private disposeMaterial(mat: THREE.Material): void {
    const map = (mat as THREE.MeshBasicMaterial).map;
    if (map) map.dispose();
    mat.dispose();
  }
}
