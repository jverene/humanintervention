import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { VisionId } from '../narrative/AfterlifeDialogue';

type Tint = 'main' | 'cool' | 'warm';

const GOD_FONT = "600 68px 'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif";
const SERIF = "'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif";
const WRAP_CHARS = 18;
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

  private readonly rings: { mesh: THREE.Mesh; spin: [number, number]; mat: THREE.MeshBasicMaterial }[] = [];
  private readonly particles: THREE.Points;
  private readonly keyLight: THREE.PointLight;
  private readonly fillLight: THREE.AmbientLight;

  private time = 0;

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
}
