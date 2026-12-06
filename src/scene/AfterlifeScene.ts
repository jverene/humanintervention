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

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  return m;
}

function solid(color: number, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.08, ...extra });
}

/** Over-bright unlit material: the bloom pass turns it into glow. */
function glow(r: number, g: number, b: number, opacity = 1): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), transparent: opacity < 1, opacity });
}

function glass(color: number, opacity: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.08,
    metalness: 0,
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/** A small textured plane (notes, screens, signs) drawn with canvas 2D. Kept under white so it does not flare. */
function paper(w: number, h: number, draw: (c: CanvasRenderingContext2D, W: number, H: number) => void, lit = 0.9): THREE.Mesh {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = Math.max(32, Math.round((512 * h) / w));
  draw(cv.getContext('2d')!, cv.width, cv.height);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(lit, lit, lit) }));
}

/** Jude at his bench, about a hand tall, facing -z. */
function miniPerson(): { group: THREE.Group; rightArm: THREE.Mesh; head: THREE.Mesh } {
  const skin = solid(0xd9a98a);
  const cloth = solid(0x2f4a66);
  const group = new THREE.Group();
  group.add(
    mesh(new THREE.CapsuleGeometry(0.024, 0.05, 4, 10), cloth, 0, 0.145, 0),
    mesh(new THREE.SphereGeometry(0.027, 14, 12), skin, 0, 0.215, -0.004),
    mesh(new THREE.SphereGeometry(0.028, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), solid(0x2a201a), 0, 0.219, -0.004),
  );
  const armL = mesh(new THREE.CapsuleGeometry(0.008, 0.05, 4, 8), cloth, -0.034, 0.15, 0.01);
  armL.rotation.set(-1.1, 0, 0.2);
  const armR = mesh(new THREE.CapsuleGeometry(0.008, 0.05, 4, 8), cloth, 0.034, 0.15, 0.01);
  armR.rotation.set(-1.1, 0, -0.2);
  const head = group.children[1] as THREE.Mesh;
  group.add(armL, armR);
  return { group, rightArm: armR, head };
}

/** A giant finger from above, tip pointing down at y = 0. */
function giantFinger(): THREE.Group {
  const skin = solid(0xd9a98a, { roughness: 0.6 });
  const g = new THREE.Group();
  g.add(mesh(new THREE.CapsuleGeometry(0.03, 0.24, 6, 14), skin, 0, 0.15, 0));
  g.add(mesh(new THREE.SphereGeometry(0.075, 18, 14), skin, 0.02, 0.34, 0));
  return g;
}

/** A giant open eye looking down -z. */
function giantEye(): { group: THREE.Group; lid: THREE.Mesh } {
  const group = new THREE.Group();
  group.add(mesh(new THREE.SphereGeometry(0.11, 28, 20), solid(0xf2ece4, { roughness: 0.3 })));
  group.add(mesh(new THREE.CircleGeometry(0.048, 28), glow(0.25, 0.55, 1.5), 0, 0, 0.104));
  group.add(mesh(new THREE.CircleGeometry(0.02, 20), new THREE.MeshBasicMaterial({ color: 0x05050a }), 0, 0, 0.106));
  group.add(mesh(new THREE.SphereGeometry(0.009, 10, 8), glow(3, 3, 3), 0.02, 0.025, 0.112));
  const lid = mesh(new THREE.SphereGeometry(0.114, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), solid(0xd9a98a, { roughness: 0.65, side: THREE.DoubleSide }));
  lid.rotation.x = -2.4;
  group.add(lid);
  return { group, lid };
}

/** A petri dish of cells pulling toward a reward pellet across a damaging strip. */
function colonyDish(r = 0.2, count = 18): {
  group: THREE.Group;
  cells: THREE.Mesh[];
  pellet: THREE.Mesh;
  strip: THREE.Mesh;
  agar: THREE.MeshStandardMaterial;
} {
  const group = new THREE.Group();
  group.add(mesh(new THREE.CylinderGeometry(r, r * 0.94, 0.05, 40, 1, true), glass(0xcfe8f5, 0.22), 0, 0.025, 0));
  group.add(mesh(new THREE.CircleGeometry(r * 0.94, 40), glass(0xcfe8f5, 0.3), 0, 0.002, 0).rotateX(-Math.PI / 2));
  const agarMat = new THREE.MeshStandardMaterial({
    color: 0x2f7f78,
    emissive: 0x1f6f68,
    emissiveIntensity: 0.55,
    transparent: true,
    opacity: 0.85,
    roughness: 0.6,
  });
  group.add(mesh(new THREE.CylinderGeometry(r * 0.9, r * 0.9, 0.012, 40), agarMat, 0, 0.012, 0));
  const cellMat = glow(0.55, 2.2, 1.9);
  const cells: THREE.Mesh[] = [];
  for (let i = 0; i < count; i++) {
    const c = mesh(new THREE.SphereGeometry(0.011 + (i % 3) * 0.002, 10, 8), cellMat, 0, 0.026, 0);
    cells.push(c);
    group.add(c);
  }
  const pellet = mesh(new THREE.SphereGeometry(0.022, 14, 12), glow(2.4, 1.8, 0.6), r * 0.72, 0.03, 0);
  group.add(pellet);
  const strip = mesh(new THREE.BoxGeometry(0.012, 0.03, r * 1.5), glow(2.2, 0.35, 0.25, 0.6), r * 0.3, 0.03, 0);
  group.add(strip);
  const electrode = solid(0xb9c1c9, { metalness: 0.8, roughness: 0.3 });
  group.add(mesh(new THREE.BoxGeometry(0.012, 0.09, 0.012), electrode, -r * 0.88, 0.045, 0));
  group.add(mesh(new THREE.BoxGeometry(0.012, 0.09, 0.012), electrode, r * 0.88, 0.045, 0));
  return { group, cells, pellet, strip, agar: agarMat };
}

/** Jude's workstation in miniature: desk, monitor, keyboard, chair and the enclosure. */
function miniLab(): { group: THREE.Group; screen: THREE.Mesh; person: ReturnType<typeof miniPerson> } {
  const group = new THREE.Group();
  const dark = solid(0x3a3f47, { roughness: 0.4 });
  const wood = solid(0x4a3b2e, { roughness: 0.7 });
  group.add(mesh(new THREE.BoxGeometry(0.36, 0.012, 0.17), wood, 0, 0.08, 0));
  group.add(mesh(new THREE.BoxGeometry(0.012, 0.08, 0.012), dark, -0.16, 0.04, -0.06));
  group.add(mesh(new THREE.BoxGeometry(0.012, 0.08, 0.012), dark, 0.16, 0.04, -0.06));
  group.add(mesh(new THREE.BoxGeometry(0.15, 0.095, 0.008), dark, 0, 0.165, -0.06));
  group.add(mesh(new THREE.BoxGeometry(0.02, 0.04, 0.02), dark, 0, 0.105, -0.06));
  const screen = mesh(new THREE.PlaneGeometry(0.136, 0.082), glow(0.55, 0.95, 1.35), 0, 0.165, -0.0555);
  group.add(screen);
  group.add(mesh(new THREE.BoxGeometry(0.12, 0.006, 0.04), dark, 0, 0.09, 0.035));
  group.add(mesh(new THREE.BoxGeometry(0.09, 0.012, 0.09), solid(0x262a30), 0, 0.062, 0.12));
  group.add(mesh(new THREE.BoxGeometry(0.09, 0.13, 0.012), solid(0x262a30), 0, 0.135, 0.163));
  group.add(mesh(new THREE.BoxGeometry(0.06, 0.06, 0.06), glass(0xcfe8f5, 0.2), -0.125, 0.116, -0.03));
  group.add(mesh(new THREE.CylinderGeometry(0.012, 0.011, 0.03, 12), solid(0xc2c5c0), 0.13, 0.101, 0.02));
  const person = miniPerson();
  person.group.position.set(0, 0.012, 0.115);
  group.add(person.group);
  return { group, screen, person };
}

function lightning(points: THREE.Vector3[], color: [number, number, number]): THREE.Line {
  const geo = new THREE.BufferGeometry().setFromPoints(points);
  return new THREE.Line(geo, new THREE.LineBasicMaterial({ color: new THREE.Color(color[0], color[1], color[2]) }));
}

function jagged(from: THREE.Vector3, to: THREE.Vector3, kinks: number, spread: number): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [from];
  for (let i = 1; i < kinks; i++) {
    const k = i / kinks;
    pts.push(
      new THREE.Vector3(
        THREE.MathUtils.lerp(from.x, to.x, k) + (Math.random() - 0.5) * spread,
        THREE.MathUtils.lerp(from.y, to.y, k) + (Math.random() - 0.5) * spread,
        THREE.MathUtils.lerp(from.z, to.z, k) + (Math.random() - 0.5) * spread,
      ),
    );
  }
  pts.push(to);
  return pts;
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
    // Turned to face the player from wherever it stands on its ring (its position is set every frame)
    m.rotation.set(0, s.angle, s.flip ? Math.PI : 0, 'YXZ');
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
      // ── The analogy itself: a dish of cells beside a dish with Jude at his bench ──────────
      case 'dishes': {
        const left = colonyDish(0.19, 16);
        left.group.position.set(-0.23, -0.16, 0);
        const right = colonyDish(0.19, 0);
        right.group.position.set(0.23, -0.16, 0);
        const lab = miniLab();
        lab.group.scale.setScalar(0.72);
        lab.group.position.set(0.23, -0.152, 0.01);
        lab.group.rotation.y = -0.55;
        // The reward on the far side of Jude's dish is the contract, not sugar
        right.pellet.position.set(0.14, 0.075, 0.02);
        right.pellet.scale.set(0.5, 1.5, 0.4);
        g.add(left.group, right.group, lab.group);
        const finger = giantFinger();
        finger.position.set(0.23, 0.0, 0.0);
        finger.rotation.z = 0.12;
        g.add(finger);
        const electrode = solid(0xb9c1c9, { metalness: 0.8, roughness: 0.3 });
        g.add(mesh(new THREE.BoxGeometry(0.012, 0.14, 0.012), electrode, -0.4, -0.09, 0));
        g.add(mesh(new THREE.BoxGeometry(0.012, 0.14, 0.012), electrode, 0.4, -0.09, 0));
        d.update = (_dt, t) => {
          left.cells.forEach((cell, i) => {
            const k = (t * 0.06 + i / left.cells.length) % 1;
            cell.position.set(-0.15 + k * 0.26, 0.026, Math.sin(i * 2.4 + t * 1.3) * 0.1 * (1 - k * 0.6));
            cell.scale.setScalar(0.6 + 0.4 * Math.sin(t * 3 + i));
          });
          lab.person.rightArm.rotation.x = -1.1 + Math.max(0, Math.sin(t * 5)) * 0.35;
          finger.position.y = -0.02 + Math.sin(t * 0.8) * 0.04;
        };
        break;
      }
      // ── The sequence was written first: a typed tape unspools from the machine, Jude walks it ──
      case 'script': {
        const tex = paper(0.8, 0.11, (c, W, H) => {
          c.fillStyle = '#efe9da';
          c.fillRect(0, 0, W, H);
          c.fillStyle = '#2b3038';
          c.font = '600 30px ui-monospace, monospace';
          c.fillText('PULSE 014  ·  240ms  ·  75mV   ACCEPTED', 18, 50);
          c.fillText('PULSE 015  ·  300ms  ·  90mV   ACCEPTED', 18, 96);
          c.fillText('FINAL PULSE  ·  420ms  ·  135mV  ⏎', 18, 142);
        });
        tex.position.set(0.06, -0.13, 0);
        tex.rotation.x = -Math.PI / 2;
        g.add(tex);
        const machine = mesh(new THREE.BoxGeometry(0.14, 0.1, 0.16), solid(0x2b3038, { metalness: 0.5, roughness: 0.35 }), -0.38, -0.1, 0);
        g.add(machine);
        g.add(mesh(new THREE.BoxGeometry(0.05, 0.004, 0.09), glow(0.6, 1.6, 2.2), -0.36, -0.048, 0));
        const walker = miniPerson();
        walker.group.scale.setScalar(1.3);
        g.add(walker.group);
        const bolt = lightning(
          [
            new THREE.Vector3(-0.3, 0.1, 0),
            new THREE.Vector3(-0.18, 0.04, 0.02),
            new THREE.Vector3(-0.08, 0.08, -0.02),
            new THREE.Vector3(0.02, 0.0, 0.01),
          ],
          [2.6, 2.4, 0.9],
        );
        g.add(bolt);
        d.update = (_dt, t) => {
          const k = (t * 0.05) % 1;
          walker.group.position.set(-0.28 + k * 0.62, -0.125, 0);
          walker.group.position.y += Math.abs(Math.sin(t * 6)) * 0.012;
          (tex.material as THREE.MeshBasicMaterial).map!.offset.x = -t * 0.03;
          bolt.visible = Math.sin(t * 7) > 0.75;
        };
        break;
      }
      // ── "You pressed it": a giant finger on the key, the charge arcing into the dish ───────────
      case 'key': {
        const keys = paper(0.34, 0.14, (c, W, H) => {
          c.fillStyle = '#1d2126';
          c.fillRect(0, 0, W, H);
          c.fillStyle = '#343a42';
          for (let row = 0; row < 4; row++) {
            for (let col = 0; col < 11; col++) c.fillRect(10 + col * 45, 10 + row * 33, 38, 26);
          }
          c.fillStyle = '#7a2a24';
          c.fillRect(10, 109, 150, 26);
          c.fillStyle = '#e8dcc8';
          c.font = '600 20px ui-monospace, monospace';
          c.fillText('ENTER', 48, 128);
        });
        keys.rotation.x = -Math.PI / 2;
        keys.position.set(-0.08, -0.15, 0.05);
        g.add(keys);
        const finger = giantFinger();
        finger.rotation.set(-0.5, 0, 0);
        finger.scale.setScalar(1.35);
        finger.position.set(-0.12, -0.06, 0.08);
        g.add(finger);
        const lab = miniLab();
        lab.group.position.set(0.12, -0.15, -0.06);
        lab.group.rotation.y = -0.9;
        g.add(lab.group);
        const dish = colonyDish(0.11, 10);
        dish.group.position.set(0.3, -0.15, 0.12);
        g.add(dish.group);
        let arc = this.newArc(lab.screen.position, dish.group.position);
        g.add(arc);
        d.update = (_dt, t) => {
          const press = Math.max(0, Math.sin(t * 2.6));
          finger.position.y = -0.06 - press * 0.055;
          const strike = press > 0.92;
          arc.visible = strike;
          if (strike) {
            g.remove(arc);
            arc.geometry.dispose();
            (arc.material as THREE.Material).dispose();
            arc = this.newArc(lab.screen.position, dish.group.position);
            g.add(arc);
          }
          dish.cells.forEach((cell, i) => cell.position.set(-0.07 + ((t * 0.03 + i / dish.cells.length) % 1) * 0.14, 0.026, Math.sin(i * 2.1) * 0.05));
          lab.person.rightArm.rotation.x = -1.1 + press * 0.4;
        };
        break;
      }
      // ── "You chose the moment": a clock stuck on May 31 while the hands spin ─────────────────
      case 'clock': {
        const face = paper(0.34, 0.34, (c, W, H) => {
          c.fillStyle = '#efe9da';
          c.beginPath();
          c.arc(W / 2, H / 2, W / 2 - 4, 0, Math.PI * 2);
          c.fill();
          c.strokeStyle = '#2b3038';
          c.lineWidth = 6;
          c.stroke();
          c.fillStyle = '#2b3038';
          c.font = '600 74px ui-sans-serif, sans-serif';
          c.textAlign = 'center';
          c.fillText('MAY', W / 2, H * 0.4);
          c.fillText('31', W / 2, H * 0.72);
        });
        face.position.set(-0.14, 0.02, -0.02);
        g.add(face);
        const handMat = solid(0x1d2126);
        const hour = mesh(new THREE.BoxGeometry(0.012, 0.1, 0.006), handMat, 0, 0.05, 0);
        const hourPivot = new THREE.Group();
        hourPivot.position.set(-0.14, 0.02, 0.0);
        hourPivot.add(hour);
        const minute = mesh(new THREE.BoxGeometry(0.008, 0.15, 0.006), handMat, 0, 0.075, 0);
        const minutePivot = new THREE.Group();
        minutePivot.position.set(-0.14, 0.02, 0.006);
        minutePivot.add(minute);
        g.add(hourPivot, minutePivot);
        const lease = paper(0.22, 0.3, (c, W, H) => {
          c.fillStyle = '#e6e0d0';
          c.fillRect(0, 0, W, H);
          c.fillStyle = '#7a2a24';
          c.font = '700 54px ui-sans-serif, sans-serif';
          c.fillText('LEASE', 28, 80);
          c.fillStyle = '#2b3038';
          c.font = '500 30px ui-monospace, monospace';
          for (let i = 0; i < 7; i++) c.fillText(i === 6 ? 'EXPIRES MAY 31' : '——————— · ——————————', 28, 150 + i * 54);
        });
        lease.position.set(0.2, 0.02, -0.08);
        lease.rotation.y = -0.35;
        g.add(lease);
        // The hourglass on the pedestal
        const bulbMat = glass(0xd8c7a0, 0.25);
        const topBulb = mesh(new THREE.ConeGeometry(0.06, 0.13, 24, 1, true), bulbMat, 0.17, 0.02, 0.1);
        const bottomBulb = mesh(new THREE.ConeGeometry(0.06, 0.13, 24, 1, true), bulbMat, 0.17, -0.11, 0.1);
        bottomBulb.rotation.x = Math.PI;
        g.add(topBulb, bottomBulb);
        g.add(mesh(new THREE.BoxGeometry(0.15, 0.012, 0.15), solid(0x4a3b2e), 0.17, -0.18, 0.1));
        g.add(mesh(new THREE.BoxGeometry(0.15, 0.012, 0.15), solid(0x4a3b2e), 0.17, 0.09, 0.1));
        const sand = mesh(new THREE.ConeGeometry(0.05, 0.07, 20), glow(2.2, 1.6, 0.6), 0.17, -0.13, 0.1);
        g.add(sand);
        const stream = mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.1, 6), glow(2.4, 1.8, 0.7), 0.17, -0.03, 0.1);
        g.add(stream);
        d.update = (_dt, t) => {
          minutePivot.rotation.z = -t * 3.2;
          hourPivot.rotation.z = -t * 0.55;
          sand.scale.y = 0.35 + 0.65 * (1 - ((t * 0.08) % 1));
          stream.visible = (t * 0.08) % 1 < 0.85;
        };
        break;
      }
      // ── "You knew I would pull it": a hand on the plug while the dish goes dark ───────────────
      case 'plug': {
        const wall = mesh(new THREE.BoxGeometry(0.34, 0.26, 0.02), solid(0x5b626b, { roughness: 0.9 }), 0, 0.02, -0.1);
        g.add(wall);
        const socket = mesh(new THREE.BoxGeometry(0.07, 0.09, 0.012), solid(0xe4e0d4), 0, 0.02, -0.088);
        g.add(socket);
        g.add(mesh(new THREE.BoxGeometry(0.01, 0.026, 0.006), new THREE.MeshBasicMaterial({ color: 0x111111 }), -0.016, 0.02, -0.081));
        g.add(mesh(new THREE.BoxGeometry(0.01, 0.026, 0.006), new THREE.MeshBasicMaterial({ color: 0x111111 }), 0.016, 0.02, -0.081));
        const plugBody = mesh(new THREE.BoxGeometry(0.06, 0.05, 0.06), solid(0x16181c, { roughness: 0.4 }), 0, 0.02, -0.05);
        const handGroup = new THREE.Group();
        const skin = solid(0xd9a98a, { roughness: 0.6 });
        handGroup.add(mesh(new THREE.BoxGeometry(0.085, 0.03, 0.1), skin, 0, 0.045, 0.03));
        for (let i = 0; i < 4; i++) {
          handGroup.add(mesh(new THREE.CapsuleGeometry(0.011, 0.045, 4, 8), skin, -0.03 + i * 0.02, 0.02, -0.012).rotateX(Math.PI / 2));
        }
        handGroup.add(mesh(new THREE.CapsuleGeometry(0.011, 0.05, 4, 8), skin, -0.055, 0.02, 0.03).rotateZ(1.2));
        handGroup.add(mesh(new THREE.CapsuleGeometry(0.026, 0.2, 4, 12), solid(0x2f4a66), 0.02, 0.05, 0.16).rotateX(Math.PI / 2));
        g.add(plugBody, handGroup);
        const dish = colonyDish(0.11, 10);
        dish.group.position.set(0.26, -0.16, 0.06);
        g.add(dish.group);
        const cableCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 0.02, -0.02),
          new THREE.Vector3(-0.04, -0.06, 0.08),
          new THREE.Vector3(-0.1, -0.16, 0.16),
          new THREE.Vector3(-0.2, -0.18, 0.14),
        ]);
        const cable = mesh(new THREE.TubeGeometry(cableCurve, 28, 0.006, 8), solid(0x16181c, { roughness: 0.5 }));
        g.add(cable);
        const cellMat = dish.cells[0].material as THREE.MeshBasicMaterial;
        d.update = (_dt, t) => {
          const cycle = (t * 0.14) % 1;
          const pull = cycle < 0.35 ? smooth01(cycle / 0.35) : cycle > 0.85 ? 1 - smooth01((cycle - 0.85) / 0.15) : 1;
          plugBody.position.z = -0.05 + pull * 0.07;
          handGroup.position.z = pull * 0.07;
          cable.position.z = pull * 0.07;
          cellMat.color.setRGB(0.55 * (1 - pull * 0.9), 2.2 * (1 - pull * 0.85), 1.9 * (1 - pull * 0.85));
          dish.agar.emissiveIntensity = 0.55 * (1 - pull * 0.8);
          dish.cells.forEach((cell, i) => cell.position.set(-0.07 + ((t * 0.03 + i / dish.cells.length) % 1) * 0.14, 0.026, Math.sin(i * 2.1) * 0.05));
        };
        break;
      }
      // ── "You waited": hands in the lap while the enclosure gives way ────────────────────────
      case 'waiting': {
        const chair = new THREE.Group();
        chair.add(mesh(new THREE.BoxGeometry(0.1, 0.012, 0.1), solid(0x262a30), 0, -0.1, 0));
        chair.add(mesh(new THREE.BoxGeometry(0.1, 0.14, 0.012), solid(0x262a30), 0, -0.03, 0.05));
        const sitter = miniPerson();
        sitter.group.position.y = -0.104;
        sitter.group.rotation.y = Math.PI * 0.5;
        sitter.rightArm.rotation.set(0.9, 0, -0.5);
        (sitter.group.children[3] as THREE.Mesh).rotation.set(0.9, 0, 0.5);
        chair.add(sitter.group);
        chair.position.set(-0.22, 0.0, 0.02);
        g.add(chair);
        const lab = miniLab();
        lab.group.position.set(0.08, -0.16, -0.04);
        lab.group.rotation.y = 0.6;
        g.add(lab.group);
        const crack = new THREE.LineSegments(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(-0.17, 0.07, -0.03),
            new THREE.Vector3(-0.12, 0.03, 0.01),
            new THREE.Vector3(-0.12, 0.03, 0.01),
            new THREE.Vector3(-0.1, 0.08, 0.04),
            new THREE.Vector3(-0.12, 0.03, 0.01),
            new THREE.Vector3(-0.07, 0.0, 0.03),
          ]),
          new THREE.LineBasicMaterial({ color: new THREE.Color(3, 0.6, 0.4) }),
        );
        crack.position.set(0.08, -0.16, -0.04);
        crack.rotation.y = 0.6;
        g.add(crack);
        const gauge = paper(0.16, 0.09, (c, W, H) => {
          c.fillStyle = '#15191d';
          c.fillRect(0, 0, W, H);
          c.strokeStyle = '#59636e';
          c.lineWidth = 4;
          c.strokeRect(4, 4, W - 8, H - 8);
          c.fillStyle = '#f2b04a';
          c.font = '600 40px ui-monospace, monospace';
          c.fillText('STRESS', 18, 58);
          c.fillStyle = '#0b0d10';
          c.fillRect(18, 78, W - 36, 36);
        });
        gauge.position.set(0.08, 0.14, 0.02);
        g.add(gauge);
        const needle = mesh(new THREE.BoxGeometry(0.24, 0.02, 0.004), glow(2.6, 0.5, 0.3), 0.1, 0.1, 0.025);
        g.add(needle);
        d.update = (_dt, t) => {
          const stress = (t * 0.09) % 1;
          needle.scale.x = Math.max(0.001, stress);
          needle.position.x = 0.08 - 0.12 + 0.12 * stress;
          crack.visible = stress > 0.45 && Math.sin(t * 9) > -0.4;
          sitter.head.rotation.z = Math.sin(t * 0.8) * 0.12;
          lab.person.rightArm.visible = false;
        };
        break;
      }
      // ── "My version of your sugar": the colony crossing the strip toward the reward ─────────
      case 'field': {
        const dish = colonyDish(0.27, 26);
        dish.group.position.y = -0.18;
        g.add(dish.group);
        const money = paper(0.16, 0.08, (c, W, H) => {
          c.fillStyle = '#1f4a2c';
          c.fillRect(0, 0, W, H);
          c.strokeStyle = '#cfe6cf';
          c.lineWidth = 4;
          c.strokeRect(6, 6, W - 12, H - 12);
          c.fillStyle = '#e6f2e0';
          c.font = '700 60px ui-sans-serif, sans-serif';
          c.textAlign = 'center';
          c.fillText('$30,000', W / 2, H * 0.68);
        });
        money.position.set(0.2, 0.04, 0);
        g.add(money);
        g.add(giantFinger().rotateZ(0.0).translateX(0).translateY(-0.05));
        d.update = (_dt, t) => {
          dish.cells.forEach((cell, i) => {
            const speed = 0.018 + (i % 4) * 0.004;
            const k = (t * speed + i / dish.cells.length) % 1;
            const inStrip = Math.abs(k - 0.3) < 0.05;
            cell.position.set(-0.22 + k * 0.38, 0.026, Math.sin(i * 2.4 + t) * 0.16);
            const died = k > 0.3 && k < 0.42 && i % 5 === 0;
            cell.scale.setScalar(inStrip ? 1.5 : died ? 0.001 : 0.7 + 0.3 * Math.sin(t * 4 + i));
            (cell.material as THREE.MeshBasicMaterial).color.setRGB(0.55, 2.2, 1.9);
          });
          money.position.y = 0.04 + Math.sin(t * 1.4) * 0.02;
          money.rotation.y = Math.sin(t * 0.6) * 0.5;
        };
        break;
      }
      // ── "You called them failures": the stamp comes down on the observation card ─────────────
      case 'stamp': {
        const card = paper(0.4, 0.26, (c, W, H) => {
          c.fillStyle = '#efe9da';
          c.fillRect(0, 0, W, H);
          c.fillStyle = '#2b3038';
          c.font = '500 34px ui-monospace, monospace';
          c.fillText('OBSERVATION — C-44', 26, 56);
          c.font = '500 28px ui-monospace, monospace';
          c.fillText('outer membranes degrading', 26, 110);
          c.fillText('near gradient boundary.', 26, 152);
          c.fillText('classification: ________', 26, 206);
        });
        card.rotation.x = -Math.PI / 2;
        card.position.y = -0.17;
        g.add(card);
        g.add(mesh(new THREE.BoxGeometry(0.5, 0.02, 0.34), solid(0x4a3b2e, { roughness: 0.7 }), 0, -0.182, 0));
        const mark = paper(0.26, 0.08, (c, W, H) => {
          c.fillStyle = '#b3261e';
          c.font = '800 110px ui-sans-serif, sans-serif';
          c.textAlign = 'center';
          c.fillText('FAILURE', W / 2, H * 0.82);
        });
        mark.rotation.x = -Math.PI / 2;
        mark.position.set(0.04, -0.168, 0.03);
        mark.visible = false;
        g.add(mark);
        const stamp = new THREE.Group();
        stamp.add(mesh(new THREE.BoxGeometry(0.16, 0.04, 0.07), solid(0x3a2a22, { roughness: 0.6 }), 0, 0, 0));
        stamp.add(mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.08, 12), solid(0x6b4a36), 0, 0.06, 0));
        stamp.add(mesh(new THREE.SphereGeometry(0.028, 14, 12), solid(0x6b4a36), 0, 0.11, 0));
        stamp.rotation.y = -0.35;
        g.add(stamp);
        d.update = (_dt, t) => {
          const cycle = (t * 0.32) % 1;
          const drop = cycle < 0.55 ? 1 - smooth01(cycle / 0.2) : smooth01((cycle - 0.7) / 0.3);
          stamp.position.y = -0.12 + drop * 0.3;
          stamp.visible = cycle < 0.72;
          mark.visible = cycle > 0.2 && cycle < 0.78;
        };
        break;
      }
      // ── "You closed the warning that named you": the alert shrinks into the corner ──────────
      case 'window': {
        const win = paper(0.5, 0.3, (c, W, H) => {
          c.fillStyle = '#1b1f24';
          c.fillRect(0, 0, W, H);
          c.fillStyle = '#2a3037';
          c.fillRect(0, 0, W, 46);
          c.fillStyle = '#c8ced4';
          c.font = '500 24px ui-sans-serif, sans-serif';
          c.fillText('Pathway Integrity Alert', 18, 32);
          c.fillStyle = '#e0e4e8';
          c.beginPath();
          c.moveTo(W - 34, 26);
          c.lineTo(W - 20, 26);
          c.fill();
          c.fillStyle = '#f28b82';
          c.font = '700 28px ui-sans-serif, sans-serif';
          c.fillText('PATHWAY INTEGRITY ALERT — OPERATOR DESIGNED', 18, 96);
          c.fillStyle = '#bdc1c6';
          c.font = '400 22px ui-sans-serif, sans-serif';
          c.fillText('Colony C-44 is routing across the damaging band.', 18, 140);
          c.fillText('Route source: Operator Protocol #409-C44.', 18, 176);
          c.fillText('Author: J. Mercer.', 18, 212);
        });
        g.add(win);
        const cursor = mesh(new THREE.ConeGeometry(0.016, 0.04, 3), glow(2.6, 2.6, 2.6), 0.3, 0.05, 0.02);
        cursor.rotation.x = Math.PI;
        g.add(cursor);
        const finger = giantFinger();
        finger.rotation.set(-0.9, 0.2, 0);
        finger.scale.setScalar(0.8);
        g.add(finger);
        const minimized = paper(0.16, 0.05, (c, W, H) => {
          c.fillStyle = '#2a3037';
          c.fillRect(0, 0, W, H);
          c.fillStyle = '#c8ced4';
          c.font = '500 30px ui-sans-serif, sans-serif';
          c.fillText('Pathway Alert  [OPERATOR DESIGNED]', 12, 36);
        });
        minimized.visible = false;
        g.add(minimized);
        d.update = (_dt, t) => {
          const cycle = (t * 0.16) % 1;
          const k = cycle < 0.45 ? smooth01(cycle / 0.45) : 0;
          win.scale.setScalar(Math.max(0.001, 1 - k * 0.985));
          win.position.set(-k * 0.36, k * 0.2, 0);
          minimized.visible = k > 0.98;
          minimized.position.set(0.0, -0.19, 0.02);
          cursor.position.set(0.3 - k * 0.12, 0.05 + k * 0.18, 0.02);
          finger.position.set(-0.16 + k * 0.03, -0.28 + k * 0.1, 0.1);
        };
        break;
      }
      // ── "I watched": a colossal eye over the little lab, through the glass of its dish ────────
      case 'eye':
      default: {
        const lab = miniLab();
        lab.group.position.set(0, -0.15, 0);
        lab.group.rotation.y = 0.75;
        g.add(lab.group);
        g.add(mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.05, 48, 1, true), glass(0xcfe8f5, 0.16), 0, -0.13, 0));
        g.add(mesh(new THREE.CircleGeometry(0.4, 48), glass(0x2f7f78, 0.3), 0, -0.152, 0).rotateX(-Math.PI / 2));
        const eye = giantEye();
        eye.group.position.set(0, 0.2, 0.08);
        eye.group.rotation.set(0.55, 0, 0);
        g.add(eye.group);
        const finger = giantFinger();
        finger.position.set(-0.3, -0.05, -0.05);
        finger.rotation.z = -0.3;
        g.add(finger);
        d.update = (_dt, t) => {
          eye.lid.rotation.x = -2.4 + Math.max(0, Math.sin(t * 0.5)) * 1.5;
          eye.group.rotation.y = Math.sin(t * 0.3) * 0.2;
          lab.person.rightArm.rotation.x = -1.1 + Math.max(0, Math.sin(t * 4.2)) * 0.3;
          finger.position.y = -0.05 + Math.sin(t * 0.9) * 0.03;
        };
        break;
      }
    }
  }

  /** A jagged bolt of charge from the screen to the dish. */
  private newArc(from: THREE.Vector3, to: THREE.Vector3): THREE.Line {
    return lightning(jagged(from.clone().add(new THREE.Vector3(0, 0.165, 0)), to.clone().add(new THREE.Vector3(0, 0.03, 0)), 7, 0.09), [2.6, 2.4, 0.9]);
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
