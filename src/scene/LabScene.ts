import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GameState } from '../state/GameState';
import { FocusMode } from '../types';
import { AfterlifeScene } from './AfterlifeScene';
import { VisionId } from '../narrative/AfterlifeDialogue';

export type InteractId =
  | 'monitor'
  | 'phone'
  | 'coffee'
  | 'enclosure'
  | 'power_supply'
  | 'warning_label'
  | 'manuscript'
  | 'badge'
  | 'desk_lamp'
  | 'centrifuge'
  | 'radio'
  | 'whiteboard'
  | 'hallway_door'
  | 'trash_bin';

export interface RaycastTarget {
  id: InteractId;
  mode: 'click' | 'hold_e';
  label: string;
  keyHint: string;
}

export interface ColonyCellView {
  x: number;
  y: number;
  r: number;
  outer: boolean;
  integrity: number;
  phase: number;
}

interface CellParticle extends ColonyCellView {
  vx: number;
  vy: number;
  offsetX: number;
  offsetY: number;
}

interface RainDrop {
  x: number;
  y: number;
  len: number;
  speed: number;
  alpha: number;
}

const BASE_POS = new THREE.Vector3(0, 1.32, 0.72);
const HAND_REST_LEFT = new THREE.Vector3(-0.14, 0.848, 0.05);
const HAND_REST_RIGHT = new THREE.Vector3(0.14, 0.848, 0.05);
const HAND_REST_PITCH = 0.05;
const HAND_PULLED_OFFSET = new THREE.Vector3(0, 0.192, 0.25);
const HAND_PULLED_PITCH = 0.38;
const HAND_REACH = new THREE.Vector3(0.98, 0.47, 0.17);
const REACH_CAM_POS = new THREE.Vector3(0.7, 0.86, 0.42);
const REACH_LOOK_AT = new THREE.Vector3(1.05, 0.455, 0.065);
const PSU_FORWARD = new THREE.Vector3(-0.731, 0, 0.682);
const PSU_POSITION = new THREE.Vector3(1.26, 0.5, -0.02);
const PSU_ROTATION_Y = -0.82;
const ENCLOSURE_POSITION = new THREE.Vector3(-0.66, 0.78, -0.14);
// Standing in the lab doorway, and the two lean-out positions either side of the frame
const PEEK_REST = new THREE.Vector3(-0.35, 1.58, 2.0);
const PEEK_LEFT = new THREE.Vector3(0.02, 1.55, 2.68);
const PEEK_RIGHT = new THREE.Vector3(-0.72, 1.55, 2.68);

const tmpVec = new THREE.Vector3();
const tmpEuler = new THREE.Euler();

function smooth01(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

/** Give every vertex of a geometry the same colour, for merged vertex-coloured meshes. */
function paint(g: THREE.BufferGeometry, color: THREE.Color): void {
  const n = g.attributes.position.count;
  const cols = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    cols[i * 3] = color.r;
    cols[i * 3 + 1] = color.g;
    cols[i * 3 + 2] = color.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
}

export class LabScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;

  private labRoot = new THREE.Group();
  private afterlifeRoot = new THREE.Group();
  private readonly afterlifeScene: AfterlifeScene;
  private interactMeshes: THREE.Object3D[] = [];
  private raycaster = new THREE.Raycaster();

  // Seated 360° camera with weighted human head inertia & neck-pivot parallax
  private camPos = BASE_POS.clone();
  private targetPos = BASE_POS.clone();
  yaw = 0;
  pitch = -0.16;
  private desiredYaw = 0;
  private desiredPitch = -0.16;
  private yawVel = 0;
  private headRoll = 0;
  private breathPhase = 0;
  private savedRoomYaw: number | null = null;
  private savedRoomPitch: number | null = null;
  private focusYaw: number | null = null;
  private focusPitch: number | null = null;
  /** -1..1 lean while peeking from the doorway (negative = to the right as you look out). */
  private peekLean = 0;

  // Dynamic lights & interactive 360° props
  private deskLampLight!: THREE.PointLight;
  private deskLampBulbMat!: THREE.MeshBasicMaterial;
  private hallwayLight!: THREE.PointLight;
  private hallwayTubeMat!: THREE.MeshBasicMaterial;
  private ceilingTrofferMat!: THREE.MeshBasicMaterial;
  private ceilingLight!: THREE.SpotLight;
  private flickerTimer = 4.2;
  private flickerBurst = 0;
  private onFlickerSound: (() => void) | null = null;

  private centrifugeRotor!: THREE.Group;
  private centrifugeLedMat!: THREE.MeshBasicMaterial;
  private radioDialMat!: THREE.MeshBasicMaterial;
  private rain3D!: THREE.LineSegments;
  private rain3DPos!: Float32Array;
  private spaceNeedleBeaconMat!: THREE.MeshBasicMaterial;

  // Animated 3D actors
  private leftHandGroup = new THREE.Group();
  private rightHandGroup = new THREE.Group();
  private afterlifeHands = new THREE.Group();
  private phoneGroup = new THREE.Group();
  private phoneBasePos = new THREE.Vector3(0.41, 0.79, 0.0);
  private mugGroup = new THREE.Group();
  private mugBasePos = new THREE.Vector3(0.44, 0.78, -0.26);
  private mugSipAnim = 0;
  private mugCoffeeSurface!: THREE.Mesh;

  // Power-supply disconnect handle
  private powerHandle = new THREE.Group();
  private powerHandleBaseZ = 0;

  // Enclosure & breakout elements
  private enclosureGroup = new THREE.Group();
  private enclosureLid!: THREE.Mesh;
  private colonySurgeGroup = new THREE.Group();
  private glassShards: THREE.Mesh[] = [];
  private crackOverlayMesh!: THREE.Mesh;
  private dishLight!: THREE.PointLight;

  // Dynamic CanvasTextures
  private monitorCanvas!: HTMLCanvasElement;
  private monitorCtx!: CanvasRenderingContext2D;
  private monitorTex!: THREE.CanvasTexture;

  private magCanvas!: HTMLCanvasElement;
  private magCtx!: CanvasRenderingContext2D;
  private magTex!: THREE.CanvasTexture;

  private dishCanvas!: HTMLCanvasElement;
  private dishCtx!: CanvasRenderingContext2D;
  private dishTex!: THREE.CanvasTexture;

  private phoneCanvas!: HTMLCanvasElement;
  private phoneCtx!: CanvasRenderingContext2D;
  private phoneTex!: THREE.CanvasTexture;

  private rainCanvas!: HTMLCanvasElement;
  private rainCtx!: CanvasRenderingContext2D;
  private rainTex!: THREE.CanvasTexture;
  private rainDrops: RainDrop[] = [];

  private clockCanvas!: HTMLCanvasElement;
  private clockCtx!: CanvasRenderingContext2D;
  private clockTex!: THREE.CanvasTexture;
  private lastClockStr = '';

  // Colony cellular simulation & interactive micro-probe state
  private cells: CellParticle[] = [];
  private activeProbe: { x: number; y: number; strength: number; age: number } | null = null;
  private glassRippleAge = 99;

  // Death sequence timers
  private deathAnimTime = 0;
  private deathPhaseActive: 'none' | 'unplug' | 'breakout' = 'none';
  private onDeathFlashCallback: (() => void) | null = null;
  private onDeathCompleteCallback: (() => void) | null = null;
  private deathFlashFired = false;
  private deathDoneFired = false;

  // Hold-E reach toward the power supply
  private reachActive = false;
  private reachProgress = 0;

  // Canvas redraw throttling
  private dynamicTexTimer = 1;
  private rainTimer = 1;
  private monitorDirtyKey = '';
  private phoneDirtyKey = '';
  private quality: 'high' | 'low' = 'high';

  constructor(canvas: HTMLCanvasElement, onFlickerSound?: () => void) {
    this.onFlickerSound = onFlickerSound ?? null;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x070a0f);
    this.scene.fog = new THREE.FogExp2(0x090d14, 0.042);

    this.camera = new THREE.PerspectiveCamera(54, window.innerWidth / window.innerHeight, 0.04, 55);
    this.camera.position.copy(BASE_POS);
    this.camera.rotation.order = 'YXZ';

    this.initColonyCells();
    this.initRainDrops();
    this.buildLighting();
    this.buildRoomAnd360Architecture();
    this.buildSeattleCityscapeOutsideWindow();
    this.buildBenchAndClutter();
    this.buildMonitorAndKeyboard();
    this.buildColonyEnclosureAndMagDisplay();
    this.buildPhone();
    this.buildPowerSupply();
    this.buildSeatedHands();
    this.buildAfterlifeVoid();

    this.scene.add(this.labRoot);
    this.scene.add(this.afterlifeRoot);
    this.afterlifeRoot.visible = false;

    this.afterlifeScene = new AfterlifeScene(this.scene, this.camera, this.renderer, BASE_POS);
  }

  setQuality(quality: 'high' | 'low'): void {
    this.quality = quality;
    const dpr = quality === 'low' ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
    this.renderer.setPixelRatio(dpr);
    this.renderer.shadowMap.enabled = quality === 'high';
    this.renderer.shadowMap.needsUpdate = true;
    this.afterlifeScene?.setBloom(quality === 'high');
    this.resize(window.innerWidth, window.innerHeight);
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.afterlifeScene?.resize(width, height);
  }

  // ── Interactive Colony Hooks (synced live with the 400x microscope overlay) ─────────

  getColonyCells(): readonly ColonyCellView[] {
    return this.cells;
  }

  getActiveProbe(): { x: number; y: number; age: number } | null {
    if (!this.activeProbe || this.activeProbe.age > 0.7) return null;
    return { x: this.activeProbe.x, y: this.activeProbe.y, age: this.activeProbe.age };
  }

  getGlassRippleAge(): number {
    return this.glassRippleAge;
  }

  triggerColonyProbe(nx: number, ny: number, repel = false): void {
    const x = Math.max(0.1, Math.min(0.9, nx));
    const y = Math.max(0.1, Math.min(0.9, ny));
    this.activeProbe = { x, y, strength: repel ? -0.95 : 0.9, age: 0 };
    for (const c of this.cells) {
      const dx = x - c.x;
      const dy = y - c.y;
      const dist = Math.hypot(dx, dy) + 0.02;
      if (dist < 0.38) {
        const force = (1 - dist / 0.38) * (repel ? -0.26 : 0.22);
        c.vx += (dx / dist) * force;
        c.vy += (dy / dist) * force;
      }
    }
  }

  tapColonyGlass(): void {
    this.glassRippleAge = 0;
    for (const c of this.cells) {
      const ang = Math.random() * Math.PI * 2;
      c.vx += Math.cos(ang) * 0.24;
      c.vy += Math.sin(ang) * 0.24;
    }
  }

  private initColonyCells(): void {
    this.cells = [];
    for (let i = 0; i < 95; i++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = Math.sqrt(Math.random()) * 0.27;
      const outer = dist > 0.16;
      const offsetX = Math.cos(angle) * dist * 0.85;
      const offsetY = Math.sin(angle) * dist * 1.1;
      this.cells.push({
        x: 0.36 + offsetX,
        y: 0.5 + offsetY,
        vx: (Math.random() - 0.5) * 0.015,
        vy: (Math.random() - 0.5) * 0.015,
        r: outer ? 4.2 + Math.random() * 4.2 : 5.2 + Math.random() * 5.2,
        outer,
        integrity: 1,
        phase: Math.random() * Math.PI * 2,
        offsetX,
        offsetY,
      });
    }
  }

  private initRainDrops(): void {
    this.rainDrops = [];
    for (let i = 0; i < 55; i++) {
      this.rainDrops.push({
        x: Math.random() * 256,
        y: Math.random() * 256,
        len: 8 + Math.random() * 18,
        speed: 35 + Math.random() * 72,
        alpha: 0.18 + Math.random() * 0.3,
      });
    }
  }

  private buildLighting(): void {
    const hemi = new THREE.HemisphereLight(0xc2d2e2, 0x242a34, 0.68);
    this.labRoot.add(hemi);

    // Dimmed overhead fluorescent troffer (cool institutional white)
    this.ceilingLight = new THREE.SpotLight(0xdce6f0, 3.3, 9.5, Math.PI * 0.6, 0.68, 1.2);
    this.ceilingLight.position.set(0.15, 2.58, -0.05);
    this.ceilingLight.target.position.set(0.1, 0.72, -0.2);
    this.ceilingLight.castShadow = true;
    this.ceilingLight.shadow.mapSize.set(512, 512);
    this.ceilingLight.shadow.bias = -0.0005;
    this.labRoot.add(this.ceilingLight);
    this.labRoot.add(this.ceilingLight.target);

    // Warm toggleable desk lamp pool (casts believable human warmth across left-center bench)
    this.deskLampLight = new THREE.PointLight(0xffddb0, 0.95, 2.6, 1.8);
    this.deskLampLight.position.set(-0.88, 1.18, -0.28);
    this.labRoot.add(this.deskLampLight);

    // Right-bay spill so power supply, cable coil & faded warning label are crisp
    const rightBayLight = new THREE.PointLight(0xb2c4d6, 1.25, 3.3, 1.5);
    rightBayLight.position.set(1.02, 0.92, 0.25);
    this.labRoot.add(rightBayLight);

    // Flickering hallway fluorescent spill visible through the ajar rear door
    this.hallwayLight = new THREE.PointLight(0xd2e6f2, 3.4, 7.5, 1.4);
    this.hallwayLight.position.set(-0.25, 2.38, 3.35);
    this.labRoot.add(this.hallwayLight);
  }

  private createTileFloorTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#21252b';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(12, 15, 19, 0.65)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 256; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 256);
      ctx.moveTo(0, i);
      ctx.lineTo(256, i);
      ctx.stroke();
    }
    // Subtle institutional linoleum speckle
    ctx.fillStyle = 'rgba(200, 212, 224, 0.03)';
    for (let i = 0; i < 180; i++) {
      ctx.fillRect((i * 73) % 256, (i * 137) % 256, 2, 2);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(6, 7);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildRoomAnd360Architecture(): void {
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x3b4149, roughness: 0.92, metalness: 0.02 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x1d2127, roughness: 0.65, metalness: 0.25 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x525962, roughness: 0.45, metalness: 0.55 });
    const floorMat = new THREE.MeshStandardMaterial({
      map: this.createTileFloorTexture(),
      roughness: 0.72,
      metalness: 0.08,
    });
    const ceilingMat = new THREE.MeshStandardMaterial({ color: 0x2c3138, roughness: 0.95 });

    // Lab floor + extending into the rear hallway
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 8.2), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, 1.8);
    floor.receiveShadow = true;
    this.labRoot.add(floor);

    // Acoustic ceiling + hallway ceiling
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 8.2), ceilingMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(0, 2.75, 1.8);
    this.labRoot.add(ceiling);

    // Subtle ceiling acoustic grid bars & HVAC vent grille
    for (const zBar of [-1.0, 0.2, 1.4]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.015, 0.025), trimMat);
      bar.position.set(0, 2.74, zBar);
      this.labRoot.add(bar);
    }
    const vent = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.02, 0.46), steelMat);
    vent.position.set(-0.95, 2.735, 0.6);
    this.labRoot.add(vent);

    // Overhead fluorescent troffer fixture
    const trofferFrame = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.04, 0.36), steelMat);
    trofferFrame.position.set(0.05, 2.73, -0.1);
    this.labRoot.add(trofferFrame);

    this.ceilingTrofferMat = new THREE.MeshBasicMaterial({ color: 0xcbd7e2 });
    const trofferPanel = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 0.28), this.ceilingTrofferMat);
    trofferPanel.rotation.x = Math.PI / 2;
    trofferPanel.position.set(0.05, 2.709, -0.1);
    this.labRoot.add(trofferPanel);

    // Front wall (behind workstation, z = -1.65)
    const frontWall = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 2.8), wallMat);
    frontWall.position.set(0, 1.4, -1.65);
    frontWall.receiveShadow = true;
    this.labRoot.add(frontWall);

    // Baseboard molding along walls
    const frontBase = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.1, 0.03), trimMat);
    frontBase.position.set(0, 0.05, -1.635);
    this.labRoot.add(frontBase);

    // Left wall (x = -1.95)
    const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 2.8), wallMat);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-1.95, 1.4, 0.4);
    leftWall.receiveShadow = true;
    this.labRoot.add(leftWall);

    // Conduit pipes running horizontally along left wall (less boxy, real lab feel)
    for (const py of [2.42, 2.52]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 4.1, 10), steelMat);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(-1.92, py, 0.4);
      this.labRoot.add(pipe);
    }

    // ── LEFT WALL: Lab Whiteboard (interactive) & Bio-Safety Fume Hood ────────────────
    this.buildWhiteboardAndFumeHood();

    // ── RIGHT WALL: Wide Seattle Panoramic Lab Window framing the 3D cityscape ────────
    const rightWallBottom = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.88, 4.6), wallMat);
    rightWallBottom.position.set(1.92, 0.44, 0.35);
    this.labRoot.add(rightWallBottom);

    const rightWallTop = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.4, 4.6), wallMat);
    rightWallTop.position.set(1.92, 2.55, 0.35);
    this.labRoot.add(rightWallTop);

    const rightWallBack = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.5, 0.85), wallMat);
    rightWallBack.position.set(1.92, 1.62, 2.15);
    this.labRoot.add(rightWallBack);

    // Translucent rainy window glass (lets the real 3D Seattle skyline shine through with depth parallax!)
    this.rainCanvas = document.createElement('canvas');
    this.rainCanvas.width = 256;
    this.rainCanvas.height = 256;
    this.rainCtx = this.rainCanvas.getContext('2d')!;
    this.rainTex = new THREE.CanvasTexture(this.rainCanvas);
    this.rainTex.colorSpace = THREE.SRGBColorSpace;
    this.redrawRainWindow(0.016);

    const windowGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(3.35, 1.5),
      new THREE.MeshBasicMaterial({
        map: this.rainTex,
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
      }),
    );
    windowGlass.rotation.y = -Math.PI / 2;
    windowGlass.position.set(1.86, 1.62, 0.04);
    this.labRoot.add(windowGlass);

    // Window aluminum mullions & deep sill
    for (const zOff of [-1.62, -0.52, 0.58, 1.7]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.54, 0.055), trimMat);
      post.position.set(1.85, 1.62, zOff);
      this.labRoot.add(post);
    }
    const sill = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.05, 3.45), trimMat);
    sill.position.set(1.83, 0.88, 0.04);
    this.labRoot.add(sill);

    // ── REAR WALL (z = 2.35): Ajar Lab Door opening into a dim flickering 3D Hallway ─
    const rearWallLeft = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.8, 0.14), wallMat);
    rearWallLeft.position.set(-1.38, 1.4, 2.35);
    this.labRoot.add(rearWallLeft);

    const rearWallRight = new THREE.Mesh(new THREE.BoxGeometry(1.88, 2.8, 0.14), wallMat);
    rearWallRight.position.set(1.04, 1.4, 2.35);
    this.labRoot.add(rearWallRight);

    const rearWallHeader = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.65, 0.14), wallMat);
    rearWallHeader.position.set(-0.35, 2.45, 2.35);
    this.labRoot.add(rearWallHeader);

    // Door frame
    const frameLeft = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.15, 0.18), trimMat);
    frameLeft.position.set(-0.82, 1.075, 2.35);
    this.labRoot.add(frameLeft);
    const frameRight = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.15, 0.18), trimMat);
    frameRight.position.set(0.12, 1.075, 2.35);
    this.labRoot.add(frameRight);
    const frameTop = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.06, 0.18), trimMat);
    frameTop.position.set(-0.35, 2.13, 2.35);
    this.labRoot.add(frameTop);

    // Heavy institutional door, hinged on the right as you look out and propped wide against the
    // inside wall so the doorway itself is clear
    const doorPivot = new THREE.Group();
    doorPivot.position.set(-0.79, 0, 2.35);
    doorPivot.rotation.y = 1.9;

    const doorPanel = new THREE.Mesh(
      new THREE.BoxGeometry(0.88, 2.1, 0.045),
      new THREE.MeshStandardMaterial({ color: 0x343c44, roughness: 0.72, metalness: 0.15 }),
    );
    doorPanel.position.set(0.44, 1.05, 0);
    this.registerInteractable(doorPanel, 'hallway_door', 'click', 'Lab Door — Peek Into the Hallway', 'Click');
    doorPivot.add(doorPanel);

    // Narrow frosted glass vision window inside door
    const doorWindow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.18, 0.62),
      new THREE.MeshBasicMaterial({ color: 0x6f8496, transparent: true, opacity: 0.45, side: THREE.DoubleSide }),
    );
    doorWindow.position.set(0.68, 1.46, -0.025);
    doorPivot.add(doorWindow);

    // Brushed chrome lever handle
    const handlePlate = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 0.06), steelMat);
    handlePlate.position.set(0.79, 0.98, 0);
    doorPivot.add(handlePlate);
    const lever = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.11, 10), steelMat);
    lever.rotation.z = Math.PI / 2;
    lever.position.set(0.75, 0.98, -0.045);
    doorPivot.add(lever);
    this.labRoot.add(doorPivot);

    // The open doorway itself is the thing you click to step up and peek out
    const doorwayHit = new THREE.Mesh(
      new THREE.PlaneGeometry(0.88, 2.06),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false, side: THREE.DoubleSide }),
    );
    doorwayHit.position.set(-0.35, 1.04, 2.35);
    this.registerInteractable(doorwayHit, 'hallway_door', 'click', 'Open Doorway — Peek Into the Hallway', 'Click');
    this.labRoot.add(doorwayHit);

    this.buildCorridor();

    // Rear wall placard next to the door ("DIR: J. GRAHAM-MAGILL")
    const doorSignCanvas = document.createElement('canvas');
    doorSignCanvas.width = 384;
    doorSignCanvas.height = 160;
    const dsCtx = doorSignCanvas.getContext('2d')!;
    dsCtx.fillStyle = '#242a31';
    dsCtx.fillRect(0, 0, 384, 160);
    dsCtx.strokeStyle = '#4e5964';
    dsCtx.lineWidth = 4;
    dsCtx.strokeRect(4, 4, 376, 152);
    dsCtx.fillStyle = '#d3dce4';
    dsCtx.font = '700 22px ui-sans-serif, sans-serif';
    dsCtx.fillText('LAB 4B · MICROBIAL AUTO.', 22, 48);
    dsCtx.fillStyle = '#9aa8b6';
    dsCtx.font = '500 16px ui-monospace, monospace';
    dsCtx.fillText('DIR: J. GRAHAM-MAGILL', 22, 88);
    dsCtx.fillStyle = '#7b8996';
    dsCtx.font = '500 13px ui-monospace, monospace';
    dsCtx.fillText('AUTHORIZED FELLOWS ONLY', 22, 126);
    const doorSignTex = new THREE.CanvasTexture(doorSignCanvas);
    doorSignTex.colorSpace = THREE.SRGBColorSpace;
    const doorSign = new THREE.Mesh(
      new THREE.PlaneGeometry(0.46, 0.19),
      new THREE.MeshStandardMaterial({ map: doorSignTex, roughness: 0.72 }),
    );
    doorSign.rotation.y = Math.PI;
    doorSign.position.set(0.55, 1.56, 2.275);
    this.labRoot.add(doorSign);

    // Trash bin on the right-rear floor (interactive — crumpled rejected drafts & empty coffee cups)
    const binGroup = new THREE.Group();
    binGroup.position.set(1.18, 0, 1.38);
    const binBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.125, 0.36, 20, 1, true),
      new THREE.MeshStandardMaterial({ color: 0x262c33, roughness: 0.65, metalness: 0.3, side: THREE.DoubleSide }),
    );
    binBody.position.y = 0.18;
    this.registerInteractable(binBody, 'trash_bin', 'click', 'Trash Bin — Inspect', 'Click');
    binGroup.add(binBody);
    const paperMat = new THREE.MeshStandardMaterial({ color: 0xc8c6be, roughness: 0.92 });
    for (let i = 0; i < 4; i++) {
      const crumple = new THREE.Mesh(new THREE.DodecahedronGeometry(0.042 + (i % 2) * 0.012, 0), paperMat);
      crumple.position.set((i - 1.5) * 0.032, 0.22 + (i % 2) * 0.05, ((i * 3) % 3 - 1) * 0.03);
      binGroup.add(crumple);
    }
    this.labRoot.add(binGroup);

    // Overhead steel reagent shelf on front wall (z = -1.46)
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.035, 0.32), steelMat);
    shelf.position.set(-0.25, 1.62, -1.46);
    shelf.castShadow = true;
    shelf.receiveShadow = true;
    this.labRoot.add(shelf);

    // Rounded glass reagent bottles & Erlenmeyer flasks on shelf
    const glassBottleMat = new THREE.MeshStandardMaterial({
      color: 0x354848,
      roughness: 0.18,
      metalness: 0.1,
      transparent: true,
      opacity: 0.85,
    });
    const amberGlassMat = new THREE.MeshStandardMaterial({
      color: 0x5c3e26,
      roughness: 0.2,
      transparent: true,
      opacity: 0.88,
    });
    const capMat = new THREE.MeshStandardMaterial({ color: 0x1d2228, roughness: 0.6 });
    const bottleXs = [-1.15, -1.03, -0.92, -0.78, 0.36, 0.48];
    bottleXs.forEach((bx, idx) => {
      const h = 0.16 + ((Math.abs(bx * 17) % 5) * 0.015);
      const bottle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.031, 0.034, h, 14),
        idx % 2 === 0 ? glassBottleMat : amberGlassMat,
      );
      bottle.position.set(bx, 1.64 + h / 2, -1.44);
      this.labRoot.add(bottle);

      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.025, 0.03, 12), idx % 2 === 0 ? glassBottleMat : amberGlassMat);
      neck.position.set(bx, 1.64 + h + 0.014, -1.44);
      this.labRoot.add(neck);

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.022, 12), capMat);
      cap.position.set(bx, 1.64 + h + 0.036, -1.44);
      this.labRoot.add(cap);
    });

    // Lab binders on right of shelf
    [0x333b44, 0x3f464d, 0x2c333b].forEach((col, i) => {
      const binder = new THREE.Mesh(
        new THREE.BoxGeometry(0.055, 0.26, 0.22),
        new THREE.MeshStandardMaterial({ color: col, roughness: 0.78 }),
      );
      binder.position.set(0.62 + i * 0.064, 1.77, -1.44);
      this.labRoot.add(binder);
    });

    // Institutional wall placard
    const placardCanvas = document.createElement('canvas');
    placardCanvas.width = 512;
    placardCanvas.height = 128;
    const pctx = placardCanvas.getContext('2d')!;
    pctx.fillStyle = '#2a3037';
    pctx.fillRect(0, 0, 512, 128);
    pctx.strokeStyle = '#535d67';
    pctx.lineWidth = 4;
    pctx.strokeRect(4, 4, 504, 120);
    pctx.fillStyle = '#aeb8c2';
    pctx.font = '600 18px ui-sans-serif, system-ui, sans-serif';
    pctx.fillText('VERIDIAN BIO-AUTOMATION  ·  LAB 4B', 28, 48);
    pctx.fillStyle = '#7e8994';
    pctx.font = '400 15px ui-monospace, SFMono-Regular, monospace';
    pctx.fillText('OBJECTIVE SYSTEMS. FAIRER OUTCOMES.', 28, 84);
    const placardTex = new THREE.CanvasTexture(placardCanvas);
    placardTex.colorSpace = THREE.SRGBColorSpace;
    const placard = new THREE.Mesh(
      new THREE.PlaneGeometry(0.72, 0.18),
      new THREE.MeshStandardMaterial({ map: placardTex, roughness: 0.75 }),
    );
    placard.position.set(0.42, 2.12, -1.64);
    this.labRoot.add(placard);

    // Wall digital clock showing 03:12 (updates live)
    this.clockCanvas = document.createElement('canvas');
    this.clockCanvas.width = 256;
    this.clockCanvas.height = 96;
    this.clockCtx = this.clockCanvas.getContext('2d')!;
    this.clockTex = new THREE.CanvasTexture(this.clockCanvas);
    this.clockTex.colorSpace = THREE.SRGBColorSpace;
    this.updateWallClock('03:12');

    const clockBody = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.11, 0.03),
      new THREE.MeshStandardMaterial({ color: 0x1a1e22, roughness: 0.6 }),
    );
    clockBody.position.set(-0.46, 2.14, -1.63);
    this.labRoot.add(clockBody);

    const clockFace = new THREE.Mesh(
      new THREE.PlaneGeometry(0.24, 0.085),
      new THREE.MeshBasicMaterial({ map: this.clockTex }),
    );
    clockFace.position.set(-0.46, 2.14, -1.612);
    this.labRoot.add(clockFace);
  }

  /**
   * The corridor outside Lab 4B. It runs along the back wall so that from the doorway you can look
   * left to the lift lobby and the windows and right to the dark stairwell end. Only the stretch
   * near the door gets real light; the rest is unlit geometry with the ceiling tubes baked into its
   * colours, merged into one mesh. It stops short of the city outside the lab window.
   * Looking out from the lab: +x is to the left, -x to the right, the far wall is at Z_OUT.
   */
  private buildCorridor(): void {
    const Z_IN = 2.42;
    const Z_OUT = 4.5;
    const LEFT_END = 11.6;
    const RIGHT_END = -17.6;
    const CEIL = 2.75;
    const SPACING = 3.2;
    const deadTubes = new Set([-2, 1]);

    // Brightness from the nearest working ceiling tube
    const lum = (x: number): number => {
      let best = Infinity;
      for (let k = -6; k <= 3; k++) {
        if (!deadTubes.has(k)) best = Math.min(best, Math.abs(x - k * SPACING));
      }
      const f = Math.min(1, best / (SPACING / 2));
      return 0.34 + 0.66 * (1 - f * f);
    };
    const shade = (hex: number, x: number) => new THREE.Color(hex).multiplyScalar(lum(x));

    const parts: THREE.BufferGeometry[] = [];
    const box = (
      x0: number,
      x1: number,
      y0: number,
      y1: number,
      z0: number,
      z1: number,
      color: THREE.Color,
      rot?: [number, number, number],
    ) => {
      const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
      if (rot) {
        g.rotateX(rot[0]);
        g.rotateY(rot[1]);
        g.rotateZ(rot[2]);
      }
      g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      paint(g, color);
      parts.push(g);
    };

    // Wall bays between the tubes; the lab's own back wall fills the stretch around the door
    const bays: [number, number][] = [];
    for (let x = RIGHT_END; x < LEFT_END - 0.01; x += 1.6) {
      if (x + 1.6 > -1.955 && x < 1.98) continue;
      bays.push([x, Math.min(x + 1.6, LEFT_END)]);
    }
    bays.push([-3.2, -1.955], [1.98, 3.2]);

    for (const [a, b] of bays) {
      const cx = (a + b) / 2;
      box(a, b, 0, CEIL, Z_IN - 0.1, Z_IN, shade(0x626a74, cx));
      box(a, b, 0, CEIL, Z_OUT, Z_OUT + 0.1, shade(0x5d656f, cx));
      box(a, b, CEIL - 0.03, CEIL + 0.1, Z_IN, Z_OUT, shade(0x3a4048, cx));
      // Baseboards and the institutional teal line
      box(a, b, 0, 0.1, Z_IN, Z_IN + 0.014, shade(0x1a1e23, cx));
      box(a, b, 0, 0.1, Z_OUT - 0.014, Z_OUT, shade(0x1a1e23, cx));
      box(a, b, 1.02, 1.08, Z_IN, Z_IN + 0.012, shade(0x6fb3a8, cx));
      box(a, b, 1.02, 1.08, Z_OUT - 0.012, Z_OUT, shade(0x6fb3a8, cx));
      // Overhead duct and sprinkler pipe
      box(a, b, CEIL - 0.25, CEIL - 0.07, 4.2, 4.44, shade(0x70777f, cx));
      box(a, b, CEIL - 0.19, CEIL - 0.16, 2.8, 2.83, shade(0x8a4c3d, cx));
      if (cx < 0) {
        // Conduit runs along the windowless stretch
        box(a, b, 2.4, 2.43, Z_OUT - 0.07, Z_OUT - 0.04, shade(0x8a8f96, cx));
        box(a, b, 2.33, 2.36, Z_OUT - 0.07, Z_OUT - 0.04, shade(0x707780, cx));
      }
    }
    // The wall directly opposite the door
    box(-1.955, 1.98, 0, CEIL, Z_OUT, Z_OUT + 0.1, shade(0x5d656f, 0));
    box(-1.955, 1.98, 0, 0.1, Z_OUT - 0.014, Z_OUT, shade(0x1a1e23, 0));
    box(-1.955, 1.98, 1.02, 1.08, Z_OUT - 0.012, Z_OUT, shade(0x6fb3a8, 0));
    box(-1.955, 1.98, CEIL - 0.03, CEIL + 0.1, Z_IN, Z_OUT, shade(0x3a4048, 0));
    box(-1.955, -0.8, 1.02, 1.08, Z_IN, Z_IN + 0.012, shade(0x6fb3a8, -1.4));
    box(0.1, 1.98, 1.02, 1.08, Z_IN, Z_IN + 0.012, shade(0x6fb3a8, 1.0));
    box(-1.955, -0.8, 0, 0.1, Z_IN, Z_IN + 0.014, shade(0x1a1e23, -1.4));
    box(0.1, 1.98, 0, 0.1, Z_IN, Z_IN + 0.014, shade(0x1a1e23, 1.0));

    // Wall panel seams give the corridor its scale
    for (let x = RIGHT_END; x <= LEFT_END + 0.01; x += 1.6) {
      if (x > -1.96 && x < 1.99) continue;
      box(x - 0.007, x + 0.007, 0.1, CEIL, Z_IN, Z_IN + 0.012, shade(0x1b1f24, x));
      box(x - 0.007, x + 0.007, 0.1, CEIL, Z_OUT - 0.012, Z_OUT, shade(0x1b1f24, x));
    }
    // End walls
    box(RIGHT_END - 0.1, RIGHT_END, 0, CEIL + 0.1, Z_IN, Z_OUT, new THREE.Color(0x14181d));
    box(LEFT_END, LEFT_END + 0.1, 0, CEIL + 0.1, Z_IN, Z_OUT, new THREE.Color(0x14181d));

    // Fluorescent tubes; the one over the doorway flickers (own material, animated)
    this.hallwayTubeMat = new THREE.MeshBasicMaterial({ color: 0xd3e6f2 });
    for (let k = -5; k <= 3; k++) {
      const x = k * SPACING;
      box(x - 0.64, x + 0.64, CEIL - 0.06, CEIL - 0.02, 3.4, 3.62, new THREE.Color(0x1e2329));
      if (k === 0) {
        const hallTube = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.04, 0.13), this.hallwayTubeMat);
        hallTube.position.set(x, CEIL - 0.1, 3.51);
        this.labRoot.add(hallTube);
      } else {
        box(x - 0.55, x + 0.55, CEIL - 0.125, CEIL - 0.08, 3.445, 3.575, new THREE.Color(deadTubes.has(k) ? 0x2b3239 : 0xf4f8fb));
      }
    }

    // ── Left of the door (+x): neighbouring labs, lift lobby, windows ──────────────────────
    const corridorDoor = (cx: number, width: number, hex: number) => {
      const x0 = cx - width / 2;
      const x1 = cx + width / 2;
      box(x0 - 0.05, x1 + 0.05, 0, 2.2, Z_IN, Z_IN + 0.03, new THREE.Color(0x1b1f25));
      box(x0, x1, 0, 2.12, Z_IN + 0.03, Z_IN + 0.07, shade(hex, cx));
      box(cx - 0.13, cx + 0.13, 1.36, 1.86, Z_IN + 0.07, Z_IN + 0.075, shade(0x7d93a4, cx));
      box(x0 + 0.08, x0 + 0.2, 0.96, 1.0, Z_IN + 0.07, Z_IN + 0.12, new THREE.Color(0xb9c1c9));
    };
    corridorDoor(4.6, 0.95, 0x4a525b);
    corridorDoor(9.0, 0.95, 0x4a525b);
    box(9.85, 10.15, 0.9, 1.4, Z_IN, Z_IN + 0.14, shade(0x2f7f4a, 10.0));
    box(10.5, 10.62, 1.15, 1.42, Z_IN, Z_IN + 0.1, shade(0xd8dde0, 10.56));

    // Bench against the far wall, then the lift
    box(3.4, 4.6, 0.42, 0.47, Z_OUT - 0.46, Z_OUT - 0.04, shade(0x6b5540, 4.0));
    for (const lx of [3.52, 4.48]) {
      box(lx - 0.02, lx + 0.02, 0, 0.42, Z_OUT - 0.4, Z_OUT - 0.36, new THREE.Color(0x22262b));
      box(lx - 0.02, lx + 0.02, 0, 0.42, Z_OUT - 0.14, Z_OUT - 0.1, new THREE.Color(0x22262b));
    }
    box(5.78, 7.42, 0, 2.32, Z_OUT - 0.06, Z_OUT, new THREE.Color(0x15191e));
    box(5.87, 6.585, 0, 2.22, Z_OUT - 0.09, Z_OUT - 0.06, shade(0x707884, 6.2));
    box(6.615, 7.33, 0, 2.22, Z_OUT - 0.09, Z_OUT - 0.06, shade(0x707884, 7.0));
    box(5.5, 5.62, 0.95, 1.3, Z_OUT - 0.035, Z_OUT, new THREE.Color(0x2a3037));
    box(5.53, 5.59, 1.12, 1.18, Z_OUT - 0.045, Z_OUT - 0.035, new THREE.Color(0xffd79a));

    // Window band with the city and the rain behind it
    box(7.7, 11.5, 0.88, 0.96, Z_OUT - 0.12, Z_OUT, shade(0x5a6169, 9.6));
    box(7.8, 11.4, 0.96, 2.3, Z_OUT - 0.02, Z_OUT - 0.01, new THREE.Color(0x081320));
    for (let x = 7.8; x <= 11.5; x += 1.2) {
      box(x - 0.03, x + 0.03, 0.96, 2.3, Z_OUT - 0.05, Z_OUT, shade(0x232930, x));
    }
    box(7.8, 11.4, 1.6, 1.64, Z_OUT - 0.05, Z_OUT, shade(0x232930, 9.6));
    const bokehN = 80;
    const bokehPos = new Float32Array(bokehN * 3);
    const bokehCol = new Float32Array(bokehN * 3);
    const bokehPalette = [0xffc98a, 0x9fc6ff, 0xfff3d6, 0x7fd8c8];
    for (let i = 0; i < bokehN; i++) {
      bokehPos[i * 3] = 7.9 + Math.random() * 3.4;
      bokehPos[i * 3 + 1] = 1.0 + Math.random() * 1.25;
      bokehPos[i * 3 + 2] = Z_OUT - 0.04;
      const c = new THREE.Color(bokehPalette[i % bokehPalette.length]).multiplyScalar(0.35 + Math.random() * 0.65);
      bokehCol[i * 3] = c.r;
      bokehCol[i * 3 + 1] = c.g;
      bokehCol[i * 3 + 2] = c.b;
    }
    const bokehGeo = new THREE.BufferGeometry();
    bokehGeo.setAttribute('position', new THREE.BufferAttribute(bokehPos, 3));
    bokehGeo.setAttribute('color', new THREE.BufferAttribute(bokehCol, 3));
    this.labRoot.add(
      new THREE.Points(
        bokehGeo,
        new THREE.PointsMaterial({ size: 0.085, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      ),
    );
    const rainN = 64;
    const rainPos = new Float32Array(rainN * 6);
    for (let i = 0; i < rainN; i++) {
      const x = 7.85 + Math.random() * 3.5;
      const y = 0.98 + Math.random() * 1.2;
      rainPos.set([x, y, Z_OUT - 0.045, x + 0.012, y + 0.12 + Math.random() * 0.1, Z_OUT - 0.045], i * 6);
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
    this.labRoot.add(
      new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0xb9d2e4, transparent: true, opacity: 0.32 })),
    );

    // ── Right of the door (-x): fire point, notice board, a dead light, the stairwell ──────
    box(-2.74, -2.26, 0.72, 1.48, Z_IN, Z_IN + 0.2, shade(0x7a1f1a, -2.5));
    box(-2.7, -2.3, 0.78, 1.42, Z_IN + 0.2, Z_IN + 0.206, shade(0xb4372c, -2.5));
    box(-2.9, -2.1, 1.55, 1.75, Z_IN, Z_IN + 0.012, shade(0xd9d2c2, -2.5));

    box(-8.6, -6.9, 0.95, 1.95, Z_IN, Z_IN + 0.03, shade(0x7a5c3c, -7.7));
    for (let i = 0; i < 7; i++) {
      const px = -8.45 + (i % 4) * 0.4 + (i > 3 ? 0.14 : 0);
      const py = 1.08 + (i > 3 ? 0.5 : 0) + (i % 2) * 0.06;
      box(px, px + 0.26, py, py + 0.34, Z_IN + 0.03, Z_IN + 0.034, shade(0xd9d4c6, px));
    }

    box(-9.46, -9.14, 0, 0.95, Z_IN, Z_IN + 0.32, shade(0xd8dde0, -9.3));
    box(-9.4, -9.2, 0.95, 1.36, Z_IN + 0.04, Z_IN + 0.28, shade(0x86b7d6, -9.3));

    // Drinking fountain and a second bench on the windowless stretch
    box(-3.52, -3.08, 0.72, 0.82, Z_OUT - 0.26, Z_OUT, shade(0xc9ced3, -3.3));
    box(-3.46, -3.14, 0.82, 0.9, Z_OUT - 0.12, Z_OUT, shade(0xb4bac1, -3.3));
    box(-6.6, -5.4, 0.42, 0.47, Z_OUT - 0.46, Z_OUT - 0.04, shade(0x6b5540, -6.0));
    for (const lx of [-6.48, -5.52]) {
      box(lx - 0.02, lx + 0.02, 0, 0.42, Z_OUT - 0.4, Z_OUT - 0.36, new THREE.Color(0x22262b));
      box(lx - 0.02, lx + 0.02, 0, 0.42, Z_OUT - 0.14, Z_OUT - 0.1, new THREE.Color(0x22262b));
    }

    // Mop bucket and mop left in the dark under the dead tube, with its wet-floor sign
    box(-12.5, -11.98, 0, 0.56, 3.0, 3.5, shade(0xc9a227, -12.2));
    box(-12.3, -12.27, 0.2, 1.5, 3.2, 3.23, shade(0x8a6a44, -12.2), [0, 0, 0.16]);
    box(-11.78, -11.46, 0, 0.52, 3.66, 3.68, shade(0xe0b425, -11.6), [0.26, 0, 0]);
    box(-11.78, -11.46, 0, 0.52, 3.74, 3.76, shade(0xe0b425, -11.6), [-0.26, 0, 0]);

    corridorDoor(-14.6, 1.0, 0x3a4149);
    // EXIT sign hanging from the ceiling, face on to anyone looking right from the lab door
    box(-13.46, -13.34, 2.34, 2.58, 3.02, 3.58, new THREE.Color(0x0f1a14));

    // Security camera tucked over the lab door, red eye on the doorway
    box(-1.34, -1.26, 2.58, CEIL, Z_IN, Z_IN + 0.06, new THREE.Color(0x22272d));
    box(-1.44, -1.18, 2.46, 2.6, Z_IN + 0.08, Z_IN + 0.34, new THREE.Color(0x2c3239), [0, -0.7, 0]);
    box(-1.2, -1.14, 2.5, 2.54, Z_IN + 0.3, Z_IN + 0.36, new THREE.Color(0xff2a1a), [0, -0.7, 0]);

    // Metal threshold under the lab door
    box(-0.8, 0.1, 0, 0.012, Z_IN - 0.14, Z_IN + 0.02, new THREE.Color(0x2a2f36));

    const merged = mergeGeometries(parts, false);
    if (merged) {
      this.labRoot.add(new THREE.Mesh(merged, new THREE.MeshBasicMaterial({ vertexColors: true })));
    }

    // Tile floor for the whole corridor: unlit, with the pools under the tubes painted in
    const tileCanvas = document.createElement('canvas');
    tileCanvas.width = 128;
    tileCanvas.height = 128;
    const tctx = tileCanvas.getContext('2d')!;
    tctx.fillStyle = '#6a7078';
    tctx.fillRect(0, 0, 128, 128);
    tctx.fillStyle = 'rgba(40, 46, 52, 0.5)';
    for (let i = 0; i < 40; i++) tctx.fillRect((i * 37) % 124, (i * 61) % 124, 3, 2);
    tctx.strokeStyle = 'rgba(34, 38, 44, 0.85)';
    tctx.lineWidth = 3;
    tctx.strokeRect(0, 0, 128, 128);
    const tileTex = new THREE.CanvasTexture(tileCanvas);
    tileTex.colorSpace = THREE.SRGBColorSpace;
    tileTex.wrapS = THREE.RepeatWrapping;
    tileTex.wrapT = THREE.RepeatWrapping;
    const floorParts: THREE.BufferGeometry[] = [];
    for (const [fx0, fx1] of [[RIGHT_END, LEFT_END]] as const) {
      const tiles = Math.round((fx1 - fx0) / 0.6);
      const slab = new THREE.PlaneGeometry(fx1 - fx0, Z_OUT - Z_IN, tiles, 3);
      slab.rotateX(-Math.PI / 2);
      slab.translate((fx0 + fx1) / 2, 0.006, (Z_IN + Z_OUT) / 2);
      // Brightest under each working tube, darker between and under the dead one
      const posAttr = slab.attributes.position;
      const cols = new Float32Array(posAttr.count * 3);
      const uv = slab.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < posAttr.count; i++) {
        const l = lum(posAttr.getX(i));
        cols[i * 3] = l;
        cols[i * 3 + 1] = l;
        cols[i * 3 + 2] = l;
        uv.setXY(i, uv.getX(i) * ((fx1 - fx0) / 0.6), uv.getY(i) * 3);
      }
      slab.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      floorParts.push(slab);
    }
    const floorGeo = mergeGeometries(floorParts, false);
    if (floorGeo) {
      this.labRoot.add(
        new THREE.Mesh(floorGeo, new THREE.MeshBasicMaterial({ map: tileTex, vertexColors: true, color: 0xb8bec6 })),
      );
    }

    // ── Signs (textured planes) ──────────────────────────────────────────────────────────
    type Facing = '+z' | '-z' | '+x' | '-x';
    const sign = (
      w: number,
      h: number,
      px: number,
      py: number,
      pz: number,
      facing: Facing,
      draw: (c: CanvasRenderingContext2D, W: number, H: number) => void,
      lit = 1,
    ) => {
      const cv = document.createElement('canvas');
      cv.width = 512;
      cv.height = Math.max(32, Math.round((512 * h) / w));
      draw(cv.getContext('2d')!, cv.width, cv.height);
      const tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(lit, lit, lit) }),
      );
      m.position.set(px, py, pz);
      m.rotation.y = facing === '+z' ? 0 : facing === '-z' ? Math.PI : facing === '+x' ? Math.PI / 2 : -Math.PI / 2;
      this.labRoot.add(m);
      return m;
    };
    const placard = (title: string, sub: string) => (c: CanvasRenderingContext2D, W: number, H: number) => {
      c.fillStyle = '#242a31';
      c.fillRect(0, 0, W, H);
      c.strokeStyle = '#4e5964';
      c.lineWidth = 4;
      c.strokeRect(3, 3, W - 6, H - 6);
      c.fillStyle = '#d3dce4';
      c.font = `700 ${Math.round(H * 0.36)}px ui-sans-serif, sans-serif`;
      c.fillText(title, W * 0.06, H * 0.52);
      c.fillStyle = '#9aa8b6';
      c.font = `500 ${Math.round(H * 0.2)}px ui-monospace, monospace`;
      c.fillText(sub, W * 0.06, H * 0.84);
    };

    sign(0.46, 0.2, 0.46, 1.74, Z_IN + 0.012, '+z', (c, W, H) => {
      c.fillStyle = '#1f252b';
      c.fillRect(0, 0, W, H);
      c.fillStyle = '#cfd8e0';
      c.font = `700 ${Math.round(H * 0.62)}px ui-sans-serif, sans-serif`;
      c.fillText('4B', W * 0.1, H * 0.7);
      c.fillStyle = '#7f8c99';
      c.font = `500 ${Math.round(H * 0.17)}px ui-monospace, monospace`;
      c.fillText('MICROBIAL AUTO.', W * 0.46, H * 0.62);
    }, lum(0.46));
    sign(0.4, 0.16, 4.6, 1.98, Z_IN + 0.035, '+z', placard('LAB 4C', 'MOLECULAR FX'), lum(4.6));
    sign(0.4, 0.16, 9.0, 1.98, Z_IN + 0.035, '+z', placard('LAB 4D', 'FLOW CYTOMETRY'), lum(9.0));
    sign(0.4, 0.16, -14.6, 1.98, Z_IN + 0.035, '+z', placard('STAIRS', 'FLOORS 2–6'), lum(-14.6));

    const exitFace = (c: CanvasRenderingContext2D, W: number, H: number) => {
      c.fillStyle = '#0b2416';
      c.fillRect(0, 0, W, H);
      c.fillStyle = '#7dffa8';
      c.font = `700 ${Math.round(H * 0.62)}px ui-sans-serif, sans-serif`;
      c.textAlign = 'center';
      c.fillText('EXIT', W / 2, H * 0.7);
    };
    sign(0.5, 0.18, -13.33, 2.46, 3.3, '+x', exitFace, 1);
    sign(0.5, 0.18, -13.47, 2.46, 3.3, '-x', exitFace, 0.8);

    sign(0.4, 0.18, 6.6, 2.44, Z_OUT - 0.068, '-z', (c, W, H) => {
      c.fillStyle = '#0d0f12';
      c.fillRect(0, 0, W, H);
      c.fillStyle = '#ffc46b';
      c.font = `700 ${Math.round(H * 0.7)}px ui-monospace, monospace`;
      c.textAlign = 'center';
      c.fillText('4 ▲', W / 2, H * 0.76);
    });

    // The company line on the wall straight ahead of anyone standing in the doorway
    sign(2.6, 0.5, -0.6, 1.82, Z_OUT - 0.012, '-z', (c, W, H) => {
      c.fillStyle = '#1b2026';
      c.fillRect(0, 0, W, H);
      c.fillStyle = '#6fb3a8';
      c.fillRect(W * 0.06, H * 0.2, W * 0.88, 3);
      c.fillStyle = '#aab6c2';
      c.font = `600 ${Math.round(H * 0.27)}px ui-sans-serif, sans-serif`;
      c.fillText('OBJECTIVE SYSTEMS.', W * 0.06, H * 0.58);
      c.fillText('FAIRER OUTCOMES.', W * 0.06, H * 0.9);
    }, lum(0));

    // Company posters on the windowless wall
    const poster = (title: string[], lines: string[], accent: string) => (c: CanvasRenderingContext2D, W: number, H: number) => {
      c.fillStyle = '#171c21';
      c.fillRect(0, 0, W, H);
      c.fillStyle = accent;
      c.fillRect(0, 0, W, H * 0.05);
      c.fillStyle = '#e6ebef';
      c.font = `800 ${Math.round(H * 0.12)}px ui-sans-serif, sans-serif`;
      title.forEach((row, i) => c.fillText(row, W * 0.07, H * (0.26 + i * 0.15)));
      c.fillStyle = accent;
      c.font = `500 ${Math.round(H * 0.06)}px ui-sans-serif, sans-serif`;
      lines.forEach((row, i) => c.fillText(row, W * 0.07, H * (0.78 + i * 0.09)));
    };
    sign(
      0.72,
      0.52,
      -4.7,
      1.62,
      Z_OUT - 0.012,
      '-z',
      poster(['CERTIFICATION', 'COMPLIANCE', 'MONTH'], ['ZERO MANUAL OVERRIDES.', 'OBJECTIVE SYSTEMS. FAIRER OUTCOMES.'], '#6fb3a8'),
      lum(-4.7),
    );
    sign(
      0.62,
      0.84,
      -9.7,
      1.5,
      Z_OUT - 0.012,
      '-z',
      poster(['AUTONOMOUS', 'TRIALS', 'RUN', 'CLEANLY'], ['SECTION 4.2: PAUSING VOIDS', 'CERTIFICATION ELIGIBILITY.'], '#d9a441'),
      lum(-9.7),
    );
  }

  private buildWhiteboardAndFumeHood(): void {
    // Interactive Lab Whiteboard mounted on left wall (x = -1.93, z = 0.15).
    // It is drawn sharp enough to read close up: clicking the board leans the camera in, no panel.
    const wbCanvas = document.createElement('canvas');
    wbCanvas.width = 1280;
    wbCanvas.height = 800;
    const wctx = wbCanvas.getContext('2d')!;
    wctx.fillStyle = '#d3d8dc';
    wctx.fillRect(0, 0, 1280, 800);
    // Faint dry-erase ghosting from last week's schedule
    wctx.fillStyle = 'rgba(90, 105, 120, 0.09)';
    wctx.fillRect(40, 150, 520, 14);
    wctx.fillRect(640, 250, 420, 12);
    wctx.fillRect(60, 560, 300, 12);
    wctx.save();
    wctx.scale(2.5, 2.5);
    wctx.fillStyle = '#242b33';
    wctx.font = '700 22px ui-sans-serif, sans-serif';
    wctx.fillText('C-44 CERTIFICATION SCHEDULE', 26, 44);
    wctx.fillStyle = '#384654';
    wctx.font = '500 16px ui-monospace, monospace';
    wctx.fillText('DEADLINE: 06:00 AM (HARD CUTOFF)', 26, 80);
    wctx.fillText('REVIEW: DR. J. GRAHAM-MAGILL', 26, 108);
    wctx.fillText('CONTRACT EXP: MAY 31 · +$30,000', 26, 136);
    // Hand-drawn gradient curve sketch
    wctx.strokeStyle = '#2f5270';
    wctx.lineWidth = 3;
    wctx.lineCap = 'round';
    wctx.beginPath();
    wctx.moveTo(36, 268);
    wctx.lineTo(36, 178);
    wctx.moveTo(36, 268);
    wctx.lineTo(280, 268);
    wctx.stroke();
    wctx.strokeStyle = '#8d362d';
    wctx.beginPath();
    wctx.moveTo(42, 258);
    wctx.quadraticCurveTo(140, 245, 255, 186);
    wctx.stroke();
    wctx.fillStyle = '#8d362d';
    wctx.font = 'italic 14px Georgia, serif';
    wctx.fillText('92% reward threshold -> check outer lysis?', 48, 294);
    // Smudged reply underneath, wiped with the side of a sleeve
    wctx.globalAlpha = 0.5;
    wctx.filter = 'blur(0.7px)';
    wctx.fillStyle = '#3d4a57';
    wctx.font = 'italic 15px Georgia, serif';
    wctx.fillText('not if it voids cert.', 246, 314);
    wctx.restore();
    // Yellow sticky note on corner
    wctx.fillStyle = '#d6c67e';
    wctx.fillRect(870, 445, 330, 280);
    wctx.fillStyle = '#26241c';
    wctx.font = '600 33px ui-monospace, monospace';
    wctx.fillText('DO NOT PAUSE', 900, 525);
    wctx.fillText('AFTER 90%', 900, 580);
    wctx.fillText('VOIDS CERT.', 900, 645);

    const wbTex = new THREE.CanvasTexture(wbCanvas);
    wbTex.colorSpace = THREE.SRGBColorSpace;
    wbTex.anisotropy = 4;
    const wbFrame = new THREE.Mesh(
      new THREE.BoxGeometry(0.03, 0.88, 1.38),
      new THREE.MeshStandardMaterial({ color: 0x3f464e, roughness: 0.45, metalness: 0.5 }),
    );
    wbFrame.position.set(-1.93, 1.56, 0.15);
    this.labRoot.add(wbFrame);

    // A little self-illumination keeps the marker legible in the dim corner without glowing
    const wbFace = new THREE.Mesh(
      new THREE.PlaneGeometry(1.32, 0.82),
      new THREE.MeshStandardMaterial({
        map: wbTex,
        roughness: 0.35,
        emissive: 0xffffff,
        emissiveMap: wbTex,
        emissiveIntensity: 0.42,
      }),
    );
    wbFace.rotation.y = Math.PI / 2;
    wbFace.position.set(-1.912, 1.56, 0.15);
    this.registerInteractable(wbFace, 'whiteboard', 'click', 'Lab Whiteboard — Lean In and Read', 'Click');
    this.labRoot.add(wbFace);

    // Aluminium marker tray with two dry-erase markers resting on it
    const trayMat = new THREE.MeshStandardMaterial({ color: 0x9aa3ab, roughness: 0.35, metalness: 0.7 });
    const tray = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.018, 1.1), trayMat);
    tray.position.set(-1.9, 1.1, 0.15);
    this.labRoot.add(tray);
    for (const [mz, col] of [
      [-0.12, 0x8d362d],
      [0.16, 0x2f5270],
    ] as const) {
      const marker = new THREE.Mesh(
        new THREE.CylinderGeometry(0.009, 0.009, 0.12, 10),
        new THREE.MeshStandardMaterial({ color: col, roughness: 0.5 }),
      );
      marker.rotation.x = Math.PI / 2;
      marker.rotation.z = 0.12;
      marker.position.set(-1.895, 1.128, 0.15 + mz);
      this.labRoot.add(marker);
    }

    // Rear-left stainless Bio-Safety Cabinet / Fume Hood (adds realistic 360° depth)
    const hoodMat = new THREE.MeshStandardMaterial({ color: 0x454d56, roughness: 0.48, metalness: 0.45 });
    const hoodBase = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.85, 1.15), hoodMat);
    hoodBase.position.set(-1.58, 0.425, 1.52);
    this.labRoot.add(hoodBase);

    const hoodTop = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.42, 1.15), hoodMat);
    hoodTop.position.set(-1.58, 2.02, 1.52);
    this.labRoot.add(hoodTop);

    const hoodBack = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.96, 1.15),
      new THREE.MeshStandardMaterial({ color: 0x2d333a, roughness: 0.6 }),
    );
    hoodBack.position.set(-1.91, 1.33, 1.52);
    this.labRoot.add(hoodBack);

    const hoodGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(1.08, 0.56),
      new THREE.MeshBasicMaterial({ color: 0x9ab0c4, transparent: true, opacity: 0.18, side: THREE.DoubleSide }),
    );
    hoodGlass.rotation.y = Math.PI / 2;
    hoodGlass.position.set(-1.23, 1.5, 1.52);
    this.labRoot.add(hoodGlass);

    // Conical Erlenmeyer flasks inside the fume hood
    const flaskMat = new THREE.MeshStandardMaterial({
      color: 0x99b8c4,
      transparent: true,
      opacity: 0.55,
      roughness: 0.15,
    });
    for (const fz of [1.22, 1.48, 1.72]) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.13, 14), flaskMat);
      cone.position.set(-1.52, 0.915, fz);
      this.labRoot.add(cone);
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.06, 12), flaskMat);
      neck.position.set(-1.52, 0.99, fz);
      this.labRoot.add(neck);
    }
  }

  /**
   * Real 3D Seattle skyline outside the right window (x = 10 .. 34) with high-density lit office windows,
   * distant waterfront night haze, Space Needle framed between towers, and 3D rain streaks for true depth parallax.
   */
  private buildSeattleCityscapeOutsideWindow(): void {
    const cityGroup = new THREE.Group();

    // High-density realistic office skyscraper night facade (crisp small lit windows & horizontal floor bands)
    const makeBuildingTex = (seed: number, warmBias: number) => {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 512;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#0a0f16';
      ctx.fillRect(0, 0, 256, 512);
      // Subtle architectural concrete/glass mullions
      ctx.fillStyle = '#0e141d';
      for (let x = 0; x < 256; x += 16) ctx.fillRect(x, 0, 2, 512);
      for (let row = 8; row < 504; row += 10) {
        // Occasional dark mechanical floor
        const floorHash = Math.sin(row * 19.3 + seed * 11.7) * 43758.5453;
        if (floorHash - Math.floor(floorHash) < 0.16) continue;
        for (let col = 4; col < 250; col += 8) {
          const h = Math.sin(row * 12.9898 + col * 78.233 + seed * 37.7) * 43758.5453;
          const rnd = h - Math.floor(h);
          if (rnd > 0.72) {
            const bright = 0.24 + (rnd - 0.72) * 2.4;
            const isWarm = rnd > warmBias;
            ctx.fillStyle = isWarm
              ? `rgba(218, 192, 146, ${Math.min(0.85, bright)})`
              : `rgba(166, 196, 222, ${Math.min(0.85, bright)})`;
            ctx.fillRect(col, row, 5, 4);
          }
        }
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    };

    const texA = makeBuildingTex(1, 0.84);
    const texB = makeBuildingTex(2, 0.76);
    const texC = makeBuildingTex(3, 0.88);
    const roofMat = new THREE.MeshBasicMaterial({ color: 0x0b1017 });

    // Layered 3D Seattle skyline towers framing a clear gap for the Space Needle near z = -0.3
    const towers: [number, number, number, number, number, number, THREE.CanvasTexture][] = [
      // x, yBase, z, width(X), height(Y), depth(Z), texture
      [12.5, -9.0, -7.8, 3.2, 14.2, 4.2, texA],
      [13.8, -9.0, -3.6, 3.0, 12.4, 3.4, texB],
      [14.2, -9.0, 3.4, 3.4, 15.6, 3.8, texC],
      [13.0, -9.0, 7.6, 3.2, 13.0, 4.0, texA],
      [20.5, -10.0, -10.5, 4.4, 21.5, 5.0, texB],
      [22.0, -10.0, -5.2, 4.2, 19.2, 4.4, texC],
      [21.5, -10.0, 5.2, 4.6, 22.8, 4.8, texA],
      [23.0, -10.0, 10.6, 4.8, 18.5, 5.0, texB],
      [29.0, -11.0, -2.8, 5.0, 23.0, 5.2, texA],
      [30.0, -11.0, 2.6, 5.2, 20.5, 5.0, texC],
    ];

    for (const [bx, by, bz, bw, bh, bd, tex] of towers) {
      const sideMat = new THREE.MeshBasicMaterial({ map: tex });
      const b = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), [
        sideMat, sideMat, roofMat, roofMat, sideMat, sideMat,
      ]);
      b.position.set(bx, by + bh / 2, bz);
      cityGroup.add(b);
    }

    // Iconic Seattle Space Needle framed cleanly in the skyline gap (x = 18.8, z = -0.2)
    const needle = new THREE.Group();
    needle.position.set(18.8, -8.2, -0.2);
    const needleMat = new THREE.MeshBasicMaterial({ color: 0x16202c });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.62, 11.4, 12), needleMat);
    shaft.position.y = 5.7;
    needle.add(shaft);
    const saucer = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.05, 0.34, 20), needleMat);
    saucer.position.y = 11.25;
    needle.add(saucer);
    const saucerLights = new THREE.Mesh(
      new THREE.CylinderGeometry(1.44, 1.44, 0.11, 20),
      new THREE.MeshBasicMaterial({ color: 0xd0e2f2 }),
    );
    saucerLights.position.y = 11.28;
    needle.add(saucerLights);
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.1, 2.2, 8), needleMat);
    spire.position.y = 12.45;
    needle.add(spire);
    this.spaceNeedleBeaconMat = new THREE.MeshBasicMaterial({ color: 0xd94e45 });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), this.spaceNeedleBeaconMat);
    beacon.position.y = 13.55;
    needle.add(beacon);
    cityGroup.add(needle);

    // Distant Seattle overcast night sky & subtle Elliott Bay horizon glow backdrop
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 256;
    skyCanvas.height = 256;
    const sctx = skyCanvas.getContext('2d')!;
    const sg = sctx.createLinearGradient(0, 0, 0, 256);
    sg.addColorStop(0, '#05080d');
    sg.addColorStop(0.55, '#0b121c');
    sg.addColorStop(0.82, '#162130');
    sg.addColorStop(1, '#090e15');
    sctx.fillStyle = sg;
    sctx.fillRect(0, 0, 256, 256);
    const skyTex = new THREE.CanvasTexture(skyCanvas);
    skyTex.colorSpace = THREE.SRGBColorSpace;
    const skyBackdrop = new THREE.Mesh(
      new THREE.PlaneGeometry(52, 34),
      new THREE.MeshBasicMaterial({ map: skyTex }),
    );
    skyBackdrop.rotation.y = -Math.PI / 2;
    skyBackdrop.position.set(36, 4.5, 0);
    cityGroup.add(skyBackdrop);

    // 3D falling rain streaks right outside the window (x = 2.15 .. 4.6)
    const dropCount = 110;
    this.rain3DPos = new Float32Array(dropCount * 6);
    for (let i = 0; i < dropCount; i++) {
      const rx = 2.15 + Math.random() * 2.5;
      const ry = -0.2 + Math.random() * 3.4;
      const rz = -2.2 + Math.random() * 4.4;
      const len = 0.14 + Math.random() * 0.18;
      this.rain3DPos[i * 6 + 0] = rx;
      this.rain3DPos[i * 6 + 1] = ry;
      this.rain3DPos[i * 6 + 2] = rz;
      this.rain3DPos[i * 6 + 3] = rx;
      this.rain3DPos[i * 6 + 4] = ry - len;
      this.rain3DPos[i * 6 + 5] = rz - 0.03;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rain3DPos, 3));
    this.rain3D = new THREE.LineSegments(
      rainGeo,
      new THREE.LineBasicMaterial({ color: 0x8ea8c2, transparent: true, opacity: 0.34 }),
    );
    cityGroup.add(this.rain3D);

    this.labRoot.add(cityGroup);
  }

  private buildBenchAndClutter(): void {
    const benchTopMat = new THREE.MeshStandardMaterial({ color: 0x202429, roughness: 0.62, metalness: 0.08 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x3b4047, roughness: 0.5, metalness: 0.6 });

    // Chemical-resistant epoxy bench top with access notch revealing the power supply beneath the far bench
    const benchTop = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.05, 1.15), benchTopMat);
    benchTop.position.set(-0.51, 0.755, -0.22);
    benchTop.receiveShadow = true;
    benchTop.castShadow = true;
    this.labRoot.add(benchTop);

    const benchTopRear = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.05, 0.675), benchTopMat);
    benchTopRear.position.set(0.73, 0.755, -0.4575);
    benchTopRear.receiveShadow = true;
    benchTopRear.castShadow = true;
    this.labRoot.add(benchTopRear);

    const farBenchTop = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.05, 0.44), benchTopMat);
    farBenchTop.position.set(1.38, 0.755, -0.58);
    farBenchTop.receiveShadow = true;
    farBenchTop.castShadow = true;
    this.labRoot.add(farBenchTop);

    const edgeMat = new THREE.MeshStandardMaterial({ color: 0x16191d, roughness: 0.7 });
    const notchEdgeX = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.054, 0.675), edgeMat);
    notchEdgeX.position.set(0.5, 0.755, -0.12 + 0.3375);
    this.labRoot.add(notchEdgeX);
    const notchEdgeZ = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.054, 0.012), edgeMat);
    notchEdgeZ.position.set(0.73, 0.755, -0.12);
    this.labRoot.add(notchEdgeZ);

    const legCoords: [number, number][] = [
      [-1.48, -0.74],
      [-1.48, 0.3],
      [0.46, 0.3],
      [0.92, -0.74],
      [1.76, -0.74],
      [1.76, 0.42],
    ];
    for (const [lx, lz] of legCoords) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.74, 0.05), steelMat);
      leg.position.set(lx, 0.37, lz);
      this.labRoot.add(leg);
    }

    // Left under-bench cabinet
    const cabinet = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.66, 0.72),
      new THREE.MeshStandardMaterial({ color: 0x2c3138, roughness: 0.65, metalness: 0.25 }),
    );
    cabinet.position.set(-1.08, 0.36, -0.24);
    this.labRoot.add(cabinet);

    // Lower equipment shelf beneath far bench
    const lowerShelf = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.03, 0.96), steelMat);
    lowerShelf.position.set(1.36, 0.36, -0.02);
    lowerShelf.receiveShadow = true;
    this.labRoot.add(lowerShelf);

    // ── Articulated Desk Lamp (left-rear bench, Click to toggle warm task light) ────
    const lampGroup = new THREE.Group();
    lampGroup.position.set(-1.26, 0.78, -0.58);
    const lampMat = new THREE.MeshStandardMaterial({ color: 0x252b32, roughness: 0.45, metalness: 0.55 });
    const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.022, 18), lampMat);
    lampBase.position.y = 0.011;
    lampGroup.add(lampBase);
    const arm1 = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.32, 10), lampMat);
    arm1.position.set(0.05, 0.16, 0.03);
    arm1.rotation.z = -0.32;
    lampGroup.add(arm1);
    const arm2 = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.28, 10), lampMat);
    arm2.position.set(0.2, 0.36, 0.14);
    arm2.rotation.z = -1.1;
    arm2.rotation.x = 0.45;
    lampGroup.add(arm2);
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.11, 18, 1, true), lampMat);
    shade.position.set(0.32, 0.41, 0.24);
    shade.rotation.z = 0.35;
    shade.rotation.x = 0.22;
    this.registerInteractable(shade, 'desk_lamp', 'click', 'Desk Lamp — Toggle Light', 'Click');
    lampGroup.add(shade);
    this.deskLampBulbMat = new THREE.MeshBasicMaterial({ color: 0xffe6bd });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 10), this.deskLampBulbMat);
    bulb.position.set(0.31, 0.38, 0.24);
    lampGroup.add(bulb);
    this.labRoot.add(lampGroup);

    // ── Mini Bench Centrifuge (rounded dome lid, Click to spin up/down) ─────────────
    const cfGroup = new THREE.Group();
    cfGroup.position.set(-1.18, 0.78, 0.06);
    const cfBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.105, 0.115, 0.11, 22),
      new THREE.MeshStandardMaterial({ color: 0xbfc6cc, roughness: 0.42, metalness: 0.15 }),
    );
    cfBody.position.y = 0.055;
    this.registerInteractable(cfBody, 'centrifuge', 'click', 'Mini Centrifuge — Toggle Rotor', 'Click');
    cfGroup.add(cfBody);
    const cfLid = new THREE.Mesh(
      new THREE.SphereGeometry(0.102, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.46),
      new THREE.MeshStandardMaterial({ color: 0x3b4956, transparent: true, opacity: 0.62, roughness: 0.18 }),
    );
    cfLid.position.y = 0.108;
    cfGroup.add(cfLid);
    this.centrifugeRotor = new THREE.Group();
    this.centrifugeRotor.position.y = 0.118;
    const rotorHub = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.018, 14), steelMat);
    this.centrifugeRotor.add(rotorHub);
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const tube = new THREE.Mesh(
        new THREE.CylinderGeometry(0.008, 0.006, 0.03, 8),
        new THREE.MeshStandardMaterial({ color: 0xdce5ec, roughness: 0.3 }),
      );
      tube.position.set(Math.cos(ang) * 0.044, 0.014, Math.sin(ang) * 0.044);
      this.centrifugeRotor.add(tube);
    }
    cfGroup.add(this.centrifugeRotor);
    this.centrifugeLedMat = new THREE.MeshBasicMaterial({ color: 0x45505a });
    const cfLed = new THREE.Mesh(new THREE.CircleGeometry(0.008, 10), this.centrifugeLedMat);
    cfLed.position.set(0.06, 0.06, 0.098);
    cfLed.rotation.y = 0.55;
    cfGroup.add(cfLed);
    this.labRoot.add(cfGroup);

    // ── Compact Late-Night Seattle Weather Radio (Click to toggle quiet static) ─────
    const radioGroup = new THREE.Group();
    radioGroup.position.set(-1.12, 0.78, -0.32);
    radioGroup.rotation.y = 0.42;
    const radioBody = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.11, 0.09),
      new THREE.MeshStandardMaterial({ color: 0x252a30, roughness: 0.62, metalness: 0.2 }),
    );
    radioBody.position.y = 0.055;
    this.registerInteractable(radioBody, 'radio', 'click', 'NOAA Weather Radio — Toggle', 'Click');
    radioGroup.add(radioBody);
    this.radioDialMat = new THREE.MeshBasicMaterial({ color: 0x2c2924 });
    const dial = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.032), this.radioDialMat);
    dial.position.set(-0.025, 0.075, 0.046);
    radioGroup.add(dial);
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.002, 0.003, 0.24, 6), steelMat);
    antenna.position.set(0.065, 0.2, -0.02);
    antenna.rotation.z = -0.18;
    radioGroup.add(antenna);
    this.labRoot.add(radioGroup);

    // ── Curved Optical Microscope beside the colony enclosure (less boxy!) ──────────
    const scopeGroup = new THREE.Group();
    scopeGroup.position.set(-0.96, 0.78, -0.14);
    scopeGroup.rotation.y = 0.45;
    const scopeMat = new THREE.MeshStandardMaterial({ color: 0xced4da, roughness: 0.45, metalness: 0.2 });
    const scopeBase = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.025, 0.18), scopeMat);
    scopeBase.position.y = 0.0125;
    scopeGroup.add(scopeBase);
    const scopeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.025, -0.06),
      new THREE.Vector3(0, 0.14, -0.09),
      new THREE.Vector3(0, 0.24, -0.02),
    ]);
    const scopeArm = new THREE.Mesh(new THREE.TubeGeometry(scopeCurve, 16, 0.016, 10, false), scopeMat);
    scopeGroup.add(scopeArm);
    const eyepiece = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.015, 0.09, 12), edgeMat);
    eyepiece.position.set(0, 0.28, 0.02);
    eyepiece.rotation.x = 0.55;
    scopeGroup.add(eyepiece);
    const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.02, 12), edgeMat);
    turret.position.set(0, 0.18, 0.01);
    scopeGroup.add(turret);
    this.labRoot.add(scopeGroup);

    // Cold coffee mug (Hold E to drink — also clears fatigue!)
    const ceramicMat = new THREE.MeshStandardMaterial({ color: 0xc2c5c0, roughness: 0.35 });
    const mugBody = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.038, 0.095, 20), ceramicMat);
    mugBody.position.y = 0.048;
    mugBody.castShadow = true;
    this.mugGroup.add(mugBody);

    const mugHandle = new THREE.Mesh(new THREE.TorusGeometry(0.025, 0.006, 8, 16, Math.PI), ceramicMat);
    mugHandle.rotation.z = -Math.PI / 2;
    mugHandle.position.set(0.042, 0.052, 0);
    this.mugGroup.add(mugHandle);

    const coffeeSurface = new THREE.Mesh(
      new THREE.CircleGeometry(0.037, 18),
      new THREE.MeshStandardMaterial({ color: 0x1a110b, roughness: 0.15, metalness: 0.1 }),
    );
    coffeeSurface.rotation.x = -Math.PI / 2;
    coffeeSurface.position.y = 0.084;
    this.mugCoffeeSurface = coffeeSurface;
    this.mugGroup.add(coffeeSurface);

    const coaster = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 0.004, 18),
      new THREE.MeshStandardMaterial({ color: 0x8e887e, roughness: 0.9 }),
    );
    coaster.position.y = 0.002;
    this.mugGroup.add(coaster);

    this.mugGroup.position.copy(this.mugBasePos);
    this.registerInteractable(mugBody, 'coffee', 'hold_e', 'Cold Coffee — Drink (Stay Awake)', 'Hold E');
    this.labRoot.add(this.mugGroup);

    // Returned manuscript draft (Click to inspect)
    const msCanvas = document.createElement('canvas');
    msCanvas.width = 512;
    msCanvas.height = 640;
    const mctx = msCanvas.getContext('2d')!;
    mctx.fillStyle = '#e5e4df';
    mctx.fillRect(0, 0, 512, 640);
    mctx.fillStyle = '#1e2228';
    mctx.font = '700 22px Georgia, serif';
    mctx.fillText('JOURNAL OF BIO-AUTOMATION', 42, 66);
    mctx.font = '600 17px Georgia, serif';
    mctx.fillText('MANUSCRIPT DECISION: RETURNED', 42, 102);
    mctx.fillStyle = '#3c424b';
    mctx.font = '400 14px Georgia, serif';
    mctx.fillText('Title: Adaptive Potential Fields in Microbial C-44', 42, 146);
    mctx.fillText('Author: J. Mercer (Postdoctoral Fellow, Lab 4B)', 42, 170);
    mctx.fillRect(42, 192, 428, 2);
    for (let i = 0; i < 11; i++) {
      mctx.fillStyle = '#6c727a';
      mctx.fillRect(42, 222 + i * 26, 360 + ((i * 53) % 65), 6);
    }
    mctx.save();
    mctx.translate(295, 130);
    mctx.rotate(-0.14);
    mctx.strokeStyle = '#9e2e2b';
    mctx.lineWidth = 4;
    mctx.strokeRect(-86, -24, 188, 46);
    mctx.fillStyle = '#9e2e2b';
    mctx.font = '700 22px ui-monospace, monospace';
    mctx.fillText('MAJOR REVISION', -74, 7);
    mctx.restore();
    mctx.fillStyle = '#9e2e2b';
    mctx.font = 'italic 16px Georgia, serif';
    mctx.fillText('Reviewer 2: Unclear whether convergence reflects', 42, 535);
    mctx.fillText('organism adaptation or operator field bias.', 42, 558);

    const msTex = new THREE.CanvasTexture(msCanvas);
    msTex.colorSpace = THREE.SRGBColorSpace;
    const paperMat = new THREE.MeshStandardMaterial({ color: 0xd0cfc8, roughness: 0.9 });
    const paperStack = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.014, 0.28),
      [paperMat, paperMat, new THREE.MeshStandardMaterial({ map: msTex, roughness: 0.88 }), paperMat, paperMat, paperMat],
    );
    paperStack.position.set(0.76, 0.788, -0.42);
    paperStack.rotation.y = -0.18;
    paperStack.receiveShadow = true;
    paperStack.castShadow = true;
    this.registerInteractable(paperStack, 'manuscript', 'click', 'Returned Manuscript Draft — Read', 'Click');
    this.labRoot.add(paperStack);

    // Jude's access badge on lanyard
    const badgeCanvas = document.createElement('canvas');
    badgeCanvas.width = 256;
    badgeCanvas.height = 384;
    const bctx = badgeCanvas.getContext('2d')!;
    bctx.fillStyle = '#e7eaee';
    bctx.fillRect(0, 0, 256, 384);
    bctx.fillStyle = '#1f2833';
    bctx.fillRect(0, 0, 256, 76);
    bctx.fillStyle = '#dce3ea';
    bctx.font = '700 16px ui-sans-serif, sans-serif';
    bctx.fillText('VERIDIAN BIO', 22, 42);
    bctx.fillStyle = '#8b99a8';
    bctx.font = '500 11px ui-monospace, monospace';
    bctx.fillText('SEATTLE FACILITY · 4B', 22, 62);
    bctx.fillStyle = '#c4ccd4';
    bctx.fillRect(68, 98, 120, 124);
    bctx.fillStyle = '#6f7985';
    bctx.beginPath();
    bctx.arc(128, 144, 24, 0, Math.PI * 2);
    bctx.fill();
    bctx.fillRect(92, 174, 72, 48);
    bctx.fillStyle = '#181e24';
    bctx.font = '700 20px ui-sans-serif, sans-serif';
    bctx.fillText('J. MERCER', 24, 260);
    bctx.fillStyle = '#47515c';
    bctx.font = '500 13px ui-monospace, monospace';
    bctx.fillText('POSTDOC FELLOW #409', 24, 286);
    bctx.fillStyle = '#8f2e2b';
    bctx.font = '700 13px ui-monospace, monospace';
    bctx.fillText('CONTRACT EXP: 05/31', 24, 326);
    bctx.fillStyle = '#222';
    for (let i = 0; i < 24; i++) bctx.fillRect(24 + i * 8, 344, i % 3 === 0 ? 4 : 2, 22);

    const badgeTex = new THREE.CanvasTexture(badgeCanvas);
    badgeTex.colorSpace = THREE.SRGBColorSpace;
    const badgeMat = new THREE.MeshStandardMaterial({ color: 0xdde0e4 });
    const badgeMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.068, 0.004, 0.102),
      [badgeMat, badgeMat, new THREE.MeshStandardMaterial({ map: badgeTex, roughness: 0.45 }), badgeMat, badgeMat, badgeMat],
    );
    badgeMesh.position.set(0.6, 0.784, -0.68);
    badgeMesh.rotation.y = 0.28;
    this.registerInteractable(badgeMesh, 'badge', 'click', 'Jude’s Access Badge — Inspect', 'Click');
    this.labRoot.add(badgeMesh);

    const lanyardCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.59, 0.785, -0.735),
      new THREE.Vector3(0.65, 0.784, -0.775),
      new THREE.Vector3(0.72, 0.784, -0.72),
      new THREE.Vector3(0.71, 0.784, -0.63),
      new THREE.Vector3(0.64, 0.784, -0.6),
    ]);
    const lanyard = new THREE.Mesh(
      new THREE.TubeGeometry(lanyardCurve, 32, 0.0045, 6, false),
      new THREE.MeshStandardMaterial({ color: 0x1c2530, roughness: 0.88 }),
    );
    this.labRoot.add(lanyard);
  }

  private buildMonitorAndKeyboard(): void {
    const bezelMat = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.48, metalness: 0.2 });

    const standBase = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.014, 0.18), bezelMat);
    standBase.position.set(0, 0.787, -0.36);
    this.labRoot.add(standBase);

    const standStem = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.28, 0.045), bezelMat);
    standStem.position.set(0, 0.93, -0.39);
    this.labRoot.add(standStem);

    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.43, 0.032), bezelMat);
    housing.position.set(0, 1.12, -0.34);
    housing.castShadow = true;
    this.labRoot.add(housing);

    this.monitorCanvas = document.createElement('canvas');
    this.monitorCanvas.width = 640;
    this.monitorCanvas.height = 360;
    this.monitorCtx = this.monitorCanvas.getContext('2d')!;
    this.monitorTex = new THREE.CanvasTexture(this.monitorCanvas);
    this.monitorTex.colorSpace = THREE.SRGBColorSpace;

    const screenMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.68, 0.39),
      new THREE.MeshBasicMaterial({ map: this.monitorTex }),
    );
    screenMesh.position.set(0, 1.12, -0.322);
    this.registerInteractable(screenMesh, 'monitor', 'click', 'Workstation Monitor — Operate', 'Click');
    this.labRoot.add(screenMesh);

    const kbBody = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.022, 0.14),
      new THREE.MeshStandardMaterial({ color: 0x191d22, roughness: 0.65 }),
    );
    kbBody.position.set(-0.12, 0.792, 0.02);
    kbBody.rotation.x = 0.06;
    kbBody.castShadow = true;
    this.labRoot.add(kbBody);

    const keyPlate = new THREE.Mesh(
      new THREE.BoxGeometry(0.39, 0.008, 0.115),
      new THREE.MeshStandardMaterial({ color: 0x2a3038, roughness: 0.55 }),
    );
    keyPlate.position.set(-0.12, 0.806, 0.02);
    keyPlate.rotation.x = 0.06;
    this.labRoot.add(keyPlate);

    const keyCapGeo = new THREE.BoxGeometry(0.0235, 0.006, 0.019);
    const keyCapMat = new THREE.MeshStandardMaterial({ color: 0x343b44, roughness: 0.5 });
    const keyCapInst = new THREE.InstancedMesh(keyCapGeo, keyCapMat, 14 * 5);
    const keyMatrix = new THREE.Matrix4();
    let keyIdx = 0;
    const kbQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.06, 0, 0));
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 14; col++) {
        if (row === 4 && col >= 4 && col <= 9) continue;
        const zRaw = 0.069 - row * 0.0235;
        const dz = zRaw - 0.02;
        tmpVec.set(-0.12 - 0.187 + col * 0.0288, 0.811 + dz * Math.sin(0.06), 0.02 + dz * Math.cos(0.06));
        keyMatrix.compose(tmpVec, kbQuat, new THREE.Vector3(1, 1, 1));
        keyCapInst.setMatrixAt(keyIdx++, keyMatrix);
      }
    }
    keyCapInst.count = keyIdx;
    this.labRoot.add(keyCapInst);

    const spacebar = new THREE.Mesh(new THREE.BoxGeometry(0.165, 0.007, 0.019), keyCapMat);
    spacebar.position.set(-0.12, 0.811 + (-0.0485 - 0.02) * Math.sin(0.06), 0.02 + (-0.0485 - 0.02) * Math.cos(0.06));
    spacebar.rotation.x = 0.06;
    this.labRoot.add(spacebar);

    const enterKey = new THREE.Mesh(
      new THREE.BoxGeometry(0.036, 0.011, 0.024),
      new THREE.MeshStandardMaterial({ color: 0x4a5562, roughness: 0.45 }),
    );
    enterKey.position.set(0.01, 0.812 + (0.0455 - 0.02) * Math.sin(0.06), 0.02 + (0.0455 - 0.02) * Math.cos(0.06));
    enterKey.rotation.x = 0.06;
    this.labRoot.add(enterKey);

    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.003, 0.21),
      new THREE.MeshStandardMaterial({ color: 0x14171b, roughness: 0.92 }),
    );
    pad.position.set(0.21, 0.782, 0.02);
    this.labRoot.add(pad);

    const mouse = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.028, 0.045, 6, 14),
      new THREE.MeshStandardMaterial({ color: 0x22272e, roughness: 0.45 }),
    );
    mouse.scale.set(1, 0.45, 1);
    mouse.rotation.x = Math.PI / 2;
    mouse.position.set(0.21, 0.795, 0.02);
    this.labRoot.add(mouse);
  }

  private buildColonyEnclosureAndMagDisplay(): void {
    this.enclosureGroup.position.copy(ENCLOSURE_POSITION);

    const base = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.04, 0.3),
      new THREE.MeshStandardMaterial({ color: 0x3f464e, roughness: 0.42, metalness: 0.65 }),
    );
    base.position.y = 0.02;
    base.castShadow = true;
    base.receiveShadow = true;
    this.enclosureGroup.add(base);

    this.dishCanvas = document.createElement('canvas');
    this.dishCanvas.width = 256;
    this.dishCanvas.height = 256;
    this.dishCtx = this.dishCanvas.getContext('2d')!;
    this.dishTex = new THREE.CanvasTexture(this.dishCanvas);
    this.dishTex.colorSpace = THREE.SRGBColorSpace;

    const dishSurface = new THREE.Mesh(
      new THREE.CircleGeometry(0.105, 32),
      new THREE.MeshStandardMaterial({
        map: this.dishTex,
        emissiveMap: this.dishTex,
        emissive: new THREE.Color(0xc8d2d9),
        emissiveIntensity: 0.42,
        roughness: 0.25,
      }),
    );
    dishSurface.rotation.x = -Math.PI / 2;
    dishSurface.position.y = 0.046;
    this.enclosureGroup.add(dishSurface);

    const dishRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.106, 0.005, 10, 32),
      new THREE.MeshStandardMaterial({ color: 0x9aa6b0, roughness: 0.2, metalness: 0.4 }),
    );
    dishRim.rotation.x = Math.PI / 2;
    dishRim.position.y = 0.052;
    this.enclosureGroup.add(dishRim);

    const electrodeMat = new THREE.MeshStandardMaterial({ color: 0xb7c2cc, roughness: 0.25, metalness: 0.85 });
    for (const a of [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.002, 0.08, 8), electrodeMat);
      rod.position.set(Math.cos(a) * 0.09, 0.075, Math.sin(a) * 0.09);
      rod.rotation.z = Math.cos(a) * 0.45;
      rod.rotation.x = -Math.sin(a) * 0.45;
      this.enclosureGroup.add(rod);
    }

    // Organic multi-lobe colony surge mass + fractured glass shards (hidden until breakout)
    const surgeMat = new THREE.MeshStandardMaterial({ color: 0x6f685d, roughness: 0.42, metalness: 0.08 });
    const tendrilMat = new THREE.MeshStandardMaterial({ color: 0x8e8374, roughness: 0.35, metalness: 0.05 });
    this.colonySurgeGroup = new THREE.Group();
    this.colonySurgeGroup.position.set(0, 0.06, 0);
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 2;
      const rad = i < 5 ? 0.022 : 0.048;
      const lobe = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.024 + (i % 4) * 0.009, 1),
        i % 2 === 0 ? surgeMat : tendrilMat,
      );
      lobe.position.set(Math.cos(ang) * rad, (i % 3) * 0.018, Math.sin(ang) * rad);
      lobe.scale.set(1.2, 0.75 + (i % 3) * 0.35, 1.4);
      this.colonySurgeGroup.add(lobe);
    }
    this.colonySurgeGroup.visible = false;
    this.enclosureGroup.add(this.colonySurgeGroup);

    const shardMat = new THREE.MeshStandardMaterial({
      color: 0xdbe6ef,
      transparent: true,
      opacity: 0.65,
      roughness: 0.1,
      metalness: 0.25,
    });
    this.glassShards = [];
    for (let i = 0; i < 8; i++) {
      const shard = new THREE.Mesh(new THREE.TetrahedronGeometry(0.028 + (i % 3) * 0.012, 0), shardMat);
      shard.position.set((i - 3.5) * 0.032, 0.14 + (i % 2) * 0.03, 0.13);
      shard.visible = false;
      this.enclosureGroup.add(shard);
      this.glassShards.push(shard);
    }

    const glassMat = new THREE.MeshStandardMaterial({
      color: 0xdbe6ef,
      transparent: true,
      opacity: 0.2,
      roughness: 0.14,
      metalness: 0.15,
      depthWrite: false,
    });
    const enclosureBox = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.2, 0.26), glassMat);
    enclosureBox.position.y = 0.14;
    this.registerInteractable(enclosureBox, 'enclosure', 'hold_e', 'Colony Enclosure — Live Microscope', 'Hold E');
    this.enclosureGroup.add(enclosureBox);

    const frameMat = new THREE.MeshStandardMaterial({ color: 0x2a3037, roughness: 0.5, metalness: 0.6 });
    for (const [fx, fz] of [
      [0.16, 0.13],
      [-0.16, 0.13],
      [0.16, -0.13],
      [-0.16, -0.13],
    ]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.2, 0.012), frameMat);
      post.position.set(fx, 0.14, fz);
      this.enclosureGroup.add(post);
    }

    this.enclosureLid = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.012, 0.27), frameMat);
    this.enclosureLid.position.y = 0.245;
    this.enclosureGroup.add(this.enclosureLid);

    const crackCanvas = document.createElement('canvas');
    crackCanvas.width = 256;
    crackCanvas.height = 256;
    const cctx = crackCanvas.getContext('2d')!;
    cctx.strokeStyle = 'rgba(235, 245, 255, 0.92)';
    cctx.lineWidth = 2.2;
    for (let i = 0; i < 9; i++) {
      const ang = (i / 9) * Math.PI * 2 + 0.2;
      cctx.beginPath();
      cctx.moveTo(128, 128);
      cctx.lineTo(128 + Math.cos(ang) * 58, 128 + Math.sin(ang) * 58);
      cctx.lineTo(128 + Math.cos(ang + 0.18) * 118, 128 + Math.sin(ang + 0.18) * 118);
      cctx.stroke();
    }
    const crackTex = new THREE.CanvasTexture(crackCanvas);
    this.crackOverlayMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.3, 0.19),
      new THREE.MeshBasicMaterial({ map: crackTex, transparent: true, opacity: 0.95 }),
    );
    this.crackOverlayMesh.position.set(0, 0.14, 0.132);
    this.crackOverlayMesh.visible = false;
    this.enclosureGroup.add(this.crackOverlayMesh);

    this.dishLight = new THREE.PointLight(0xd4e2ec, 0.42, 0.75, 2.0);
    this.dishLight.position.set(0, 0.18, 0);
    this.enclosureGroup.add(this.dishLight);
    this.labRoot.add(this.enclosureGroup);

    // Magnified display
    this.magCanvas = document.createElement('canvas');
    this.magCanvas.width = 320;
    this.magCanvas.height = 240;
    this.magCtx = this.magCanvas.getContext('2d')!;
    this.magTex = new THREE.CanvasTexture(this.magCanvas);
    this.magTex.colorSpace = THREE.SRGBColorSpace;

    const magGroup = new THREE.Group();
    magGroup.position.set(-0.74, 1.07, -0.46);
    magGroup.rotation.y = 0.36;

    const magFrame = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, 0.29, 0.03),
      new THREE.MeshStandardMaterial({ color: 0x1b1f24, roughness: 0.55 }),
    );
    magGroup.add(magFrame);

    const magScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.35, 0.26),
      new THREE.MeshBasicMaterial({ map: this.magTex }),
    );
    magScreen.position.z = 0.017;
    this.registerInteractable(magScreen, 'enclosure', 'hold_e', 'Magnified Colony Feed — Interact', 'Hold E');
    magGroup.add(magScreen);

    const magStand = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.22, 0.04),
      new THREE.MeshStandardMaterial({ color: 0x20252b, roughness: 0.6 }),
    );
    magStand.position.set(0, -0.18, -0.02);
    magGroup.add(magStand);
    this.labRoot.add(magGroup);
  }

  private buildPhone(): void {
    this.phoneCanvas = document.createElement('canvas');
    this.phoneCanvas.width = 256;
    this.phoneCanvas.height = 512;
    this.phoneCtx = this.phoneCanvas.getContext('2d')!;
    this.phoneTex = new THREE.CanvasTexture(this.phoneCanvas);
    this.phoneTex.colorSpace = THREE.SRGBColorSpace;

    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.076, 0.009, 0.156),
      new THREE.MeshStandardMaterial({ color: 0x14171c, roughness: 0.35, metalness: 0.4 }),
    );
    body.castShadow = true;
    this.phoneGroup.add(body);

    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.068, 0.144),
      new THREE.MeshBasicMaterial({ map: this.phoneTex }),
    );
    screen.rotation.x = -Math.PI / 2;
    screen.position.y = 0.0052;
    this.registerInteractable(screen, 'phone', 'hold_e', 'Phone — Messages & Feed', 'Hold E');
    this.phoneGroup.add(screen);

    this.phoneGroup.position.copy(this.phoneBasePos);
    this.phoneGroup.rotation.y = -0.14;
    this.labRoot.add(this.phoneGroup);
  }

  private buildPowerSupply(): void {
    const psuGroup = new THREE.Group();
    psuGroup.position.copy(PSU_POSITION);
    psuGroup.rotation.y = PSU_ROTATION_Y;

    const chassis = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.24, 0.34),
      new THREE.MeshStandardMaterial({ color: 0x454c54, roughness: 0.58, metalness: 0.38 }),
    );
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    psuGroup.add(chassis);

    const ventMat = new THREE.MeshStandardMaterial({ color: 0x262b31, roughness: 0.7 });
    for (let i = 0; i < 6; i++) {
      const vent = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.004, 0.012), ventMat);
      vent.position.set(0.02, 0.121, -0.1 + i * 0.028);
      psuGroup.add(vent);
    }

    const facePlate = new THREE.Mesh(
      new THREE.BoxGeometry(0.39, 0.21, 0.015),
      new THREE.MeshStandardMaterial({ color: 0x262b31, roughness: 0.52, metalness: 0.35 }),
    );
    facePlate.position.set(0, 0, 0.172);
    psuGroup.add(facePlate);

    const ledGreen = new THREE.Mesh(new THREE.CircleGeometry(0.007, 12), new THREE.MeshBasicMaterial({ color: 0x6ea87d }));
    ledGreen.position.set(-0.14, 0.065, 0.181);
    psuGroup.add(ledGreen);

    const ledAmber = new THREE.Mesh(new THREE.CircleGeometry(0.007, 12), new THREE.MeshBasicMaterial({ color: 0xc29248 }));
    ledAmber.position.set(-0.115, 0.065, 0.181);
    psuGroup.add(ledAmber);

    const warnCanvas = document.createElement('canvas');
    warnCanvas.width = 512;
    warnCanvas.height = 192;
    const wctx = warnCanvas.getContext('2d')!;
    wctx.fillStyle = '#b4aa82';
    wctx.fillRect(0, 0, 512, 192);
    wctx.fillStyle = 'rgba(130, 128, 118, 0.38)';
    wctx.fillRect(0, 0, 512, 54);
    wctx.fillRect(280, 110, 232, 82);
    wctx.strokeStyle = '#2d2b24';
    wctx.lineWidth = 8;
    wctx.strokeRect(10, 10, 492, 172);
    wctx.fillStyle = '#22201b';
    wctx.font = '700 26px ui-sans-serif, system-ui, sans-serif';
    wctx.fillText('CAUTION · HIGH CAPACITANCE', 34, 62);
    wctx.font = '700 30px ui-monospace, monospace';
    wctx.fillText('DISCHARGE UNIT', 34, 112);
    wctx.fillText('BEFORE SERVICING', 34, 150);

    const warnTex = new THREE.CanvasTexture(warnCanvas);
    warnTex.colorSpace = THREE.SRGBColorSpace;
    const warnSticker = new THREE.Mesh(
      new THREE.PlaneGeometry(0.22, 0.082),
      new THREE.MeshStandardMaterial({ map: warnTex, roughness: 0.88 }),
    );
    warnSticker.position.set(0.06, 0.045, 0.182);
    warnSticker.rotation.z = -0.025;
    this.registerInteractable(warnSticker, 'warning_label', 'click', 'Faded Warning Label — Read', 'Click');
    psuGroup.add(warnSticker);

    const socket = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.075, 0.025),
      new THREE.MeshStandardMaterial({ color: 0x16191d, roughness: 0.7 }),
    );
    socket.position.set(-0.08, -0.045, 0.18);
    psuGroup.add(socket);

    this.powerHandleBaseZ = 0.21;
    this.powerHandle.position.set(-0.08, -0.045, this.powerHandleBaseZ);

    const handleBlock = new THREE.Mesh(
      new THREE.BoxGeometry(0.088, 0.056, 0.055),
      new THREE.MeshStandardMaterial({ color: 0x1c2026, roughness: 0.55, metalness: 0.2 }),
    );
    this.powerHandle.add(handleBlock);

    const gripBar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.011, 0.011, 0.11, 12),
      new THREE.MeshStandardMaterial({ color: 0x3b434d, roughness: 0.6 }),
    );
    gripBar.rotation.z = Math.PI / 2;
    gripBar.position.set(0, 0, 0.042);
    this.powerHandle.add(gripBar);

    const powerHitbox = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.11, 0.17),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    powerHitbox.position.set(0, 0, 0.03);
    this.registerInteractable(powerHitbox, 'power_supply', 'hold_e', 'Power-Supply Handle — Unplug Unit', 'Hold E');
    this.powerHandle.add(powerHitbox);
    psuGroup.add(this.powerHandle);

    const cableMat = new THREE.MeshStandardMaterial({ color: 0x181c21, roughness: 0.68 });
    for (let i = 0; i < 3; i++) {
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.085 + i * 0.008, 0.009, 8, 28), cableMat);
      coil.rotation.x = Math.PI / 2 + (i - 1) * 0.06;
      coil.position.set(1.18 + i * 0.01, 0.39 + i * 0.014, 0.28 + i * 0.012);
      this.labRoot.add(coil);
    }

    const leadCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(1.12, 0.45, 0.14),
      new THREE.Vector3(1.12, 0.41, 0.22),
      new THREE.Vector3(1.18, 0.39, 0.28),
    ]);
    const leadTube = new THREE.Mesh(new THREE.TubeGeometry(leadCurve, 18, 0.0085, 8, false), cableMat);
    this.labRoot.add(leadTube);
    this.labRoot.add(psuGroup);
  }

  private createHandMesh(skinColor: number, sleeveColor: number, isRight: boolean): THREE.Group {
    const g = new THREE.Group();
    const skinMat = new THREE.MeshStandardMaterial({ color: skinColor, roughness: 0.62 });
    const sleeveMat = new THREE.MeshStandardMaterial({ color: sleeveColor, roughness: 0.92 });
    const outward = isRight ? 1 : -1;

    const elbowDir = new THREE.Vector3(outward * 0.17, -0.07, 1).normalize();
    const forearmLen = 0.58;
    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.05, forearmLen, 14), sleeveMat);
    forearm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), elbowDir.clone().negate());
    forearm.position.copy(elbowDir).multiplyScalar(forearmLen / 2 - 0.03);
    g.add(forearm);

    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.04, 0.03, 14), sleeveMat);
    cuff.quaternion.copy(forearm.quaternion);
    cuff.position.copy(elbowDir).multiplyScalar(0.02);
    g.add(cuff);

    const palm = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.03, 6, 14), skinMat);
    palm.scale.set(1.05, 0.3, 1.0);
    palm.position.set(0, 0, 0.015);
    g.add(palm);

    const lens = [0.04, 0.046, 0.043, 0.034];
    for (let i = 0; i < 4; i++) {
      const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.0078, lens[i], 4, 10), skinMat);
      finger.rotation.x = Math.PI / 2 - 0.14;
      finger.rotation.z = (i - 1.5) * 0.04;
      finger.position.set(-0.027 + i * 0.018, -0.004, -0.036 - lens[i] / 2);
      g.add(finger);
    }

    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.0092, 0.032, 4, 10), skinMat);
    thumb.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(-outward * 0.6, -0.1, -0.8).normalize(),
    );
    thumb.position.set(-outward * 0.04, -0.004, -0.01);
    g.add(thumb);

    return g;
  }

  private buildSeatedHands(): void {
    this.leftHandGroup = this.createHandMesh(0xbd9d88, 0x3b424b, false);
    this.rightHandGroup = this.createHandMesh(0xbd9d88, 0x3b424b, true);

    this.leftHandGroup.position.copy(HAND_REST_LEFT);
    this.rightHandGroup.position.copy(HAND_REST_RIGHT);
    this.leftHandGroup.rotation.x = HAND_REST_PITCH;
    this.rightHandGroup.rotation.x = HAND_REST_PITCH;

    this.labRoot.add(this.leftHandGroup);
    this.labRoot.add(this.rightHandGroup);
  }

  private buildAfterlifeVoid(): void {
    const faintKey = new THREE.DirectionalLight(0xc2ccd6, 0.42);
    faintKey.position.set(0, 1.5, 0.8);
    this.afterlifeRoot.add(faintKey);

    const faintFill = new THREE.AmbientLight(0x404852, 0.22);
    this.afterlifeRoot.add(faintFill);

    const lHand = this.createHandMesh(0x8c7b70, 0x16181c, false);
    const rHand = this.createHandMesh(0x8c7b70, 0x16181c, true);
    lHand.position.set(-0.11, 0.94, 0.34);
    lHand.rotation.set(0.28, 0.18, 2.85);
    rHand.position.set(0.11, 0.94, 0.34);
    rHand.rotation.set(0.28, -0.18, -2.85);

    this.afterlifeHands.add(lHand);
    this.afterlifeHands.add(rHand);
    this.afterlifeRoot.add(this.afterlifeHands);
  }

  private registerInteractable(
    obj: THREE.Object3D,
    id: InteractId,
    mode: 'click' | 'hold_e',
    label: string,
    keyHint: string,
  ): void {
    obj.userData.interact = { id, mode, label, keyHint } satisfies RaycastTarget;
    this.interactMeshes.push(obj);
  }

  aimAt(yaw: number, pitch: number): void {
    this.desiredYaw = yaw;
    this.desiredPitch = Math.max(-1.05, Math.min(0.68, pitch));
    this.focusYaw = null;
    this.focusPitch = null;
  }

  /**
   * 360° unclamped yaw with smooth human head inertia & parallax!
   * Updates desired target orientation; actual camera smoothly catches up with weighted damping & subtle turn roll.
   */
  applyLookDelta(dx: number, dy: number, sensitivity: number): void {
    if (this.deathPhaseActive !== 'none' || this.reachActive) return;
    const scale = 0.0023 * sensitivity;
    this.desiredYaw -= dx * scale; // Full 360° swivel — completely unclamped!
    // In the void there is as much overhead as there is below the chair
    const maxPitch = this.afterlifeRoot.visible ? 1.25 : 0.68;
    this.desiredPitch = Math.max(-1.05, Math.min(maxPitch, this.desiredPitch - dy * scale));
    this.focusYaw = null;
    this.focusPitch = null;
  }

  setFocusTarget(focus: FocusMode): void {
    if (this.deathPhaseActive !== 'none' || this.reachActive) return;
    if (focus !== 'room' && this.savedRoomYaw === null) {
      this.savedRoomYaw = this.desiredYaw;
      this.savedRoomPitch = this.desiredPitch;
    }

    // Shortest-angle turn helper when snapping to a desk object from anywhere in 360°
    const nearestAngle = (target: number) => {
      const diff = Math.atan2(Math.sin(target - this.yaw), Math.cos(target - this.yaw));
      return this.yaw + diff;
    };

    if (focus === 'monitor') {
      this.targetPos.set(0, 1.15, 0.25);
      this.focusYaw = nearestAngle(0);
      this.focusPitch = -0.04;
    } else if (focus === 'phone') {
      this.targetPos.set(0.28, 1.12, 0.36);
      this.focusYaw = nearestAngle(-0.3);
      this.focusPitch = -0.74;
    } else if (focus === 'inspect_enclosure') {
      this.targetPos.set(-0.4, 1.14, 0.26);
      this.focusYaw = nearestAngle(0.55);
      this.focusPitch = -0.46;
    } else if (focus === 'inspect_manuscript') {
      this.targetPos.set(0.5, 1.16, 0.24);
      this.focusYaw = nearestAngle(-0.5);
      this.focusPitch = -0.6;
    } else if (focus === 'inspect_badge') {
      this.targetPos.set(0.4, 1.14, 0.26);
      this.focusYaw = nearestAngle(-0.4);
      this.focusPitch = -0.62;
    } else if (focus === 'inspect_warning') {
      this.targetPos.copy(REACH_CAM_POS);
      this.focusYaw = nearestAngle(-1.045);
      this.focusPitch = -0.527;
    } else if (focus === 'inspect_whiteboard') {
      // Lean out of the chair until the board fills the view; the head is then free to read around
      this.targetPos.set(-0.9, 1.54, 0.15);
      this.focusYaw = nearestAngle(Math.PI * 0.5);
      this.focusPitch = 0.0;
      this.peekLean = 0;
    } else if (focus === 'inspect_door') {
      // Stand up into the doorway; looking left or right then leans the camera out past the frame
      this.targetPos.copy(PEEK_REST);
      this.focusYaw = nearestAngle(Math.PI);
      this.focusPitch = -0.03;
      this.peekLean = 0;
    } else if (focus === 'inspect_trash') {
      this.targetPos.set(0.32, 1.18, 0.85);
      this.focusYaw = nearestAngle(-2.25);
      this.focusPitch = -0.68;
    } else {
      this.targetPos.copy(BASE_POS);
      if (this.savedRoomYaw !== null) {
        this.desiredYaw = this.savedRoomYaw;
        this.desiredPitch = this.savedRoomPitch ?? -0.16;
      }
      this.focusYaw = null;
      this.focusPitch = null;
      this.savedRoomYaw = null;
      this.savedRoomPitch = null;
      this.peekLean = 0;
    }
  }

  raycastFromNdc(ndcX = 0, ndcY = 0): RaycastTarget | null {
    if (this.afterlifeRoot.visible || this.deathPhaseActive !== 'none' || this.reachActive) return null;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const hits = this.raycaster.intersectObjects(this.interactMeshes, false);
    if (hits.length === 0) return null;
    if (hits[0].distance > 4.2) return null;
    return (hits[0].object.userData.interact as RaycastTarget | undefined) ?? null;
  }

  isLookingNearPowerSupply(): boolean {
    const normYaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));
    return normYaw < -0.5 && normYaw > -1.8 && this.pitch < -0.22;
  }

  triggerCoffeeSipAnim(): void {
    this.mugSipAnim = 1.0;
  }

  setCoffeeEmpty(empty: boolean): void {
    this.mugCoffeeSurface.visible = !empty;
  }

  // ── Hold-E reach toward power supply ───────────────────────────────────────────────

  beginReach(): void {
    if (this.deathPhaseActive !== 'none' || this.reachActive) return;
    this.reachActive = true;
    this.reachProgress = 0;
  }

  setReachProgress(p: number): void {
    if (!this.reachActive) return;
    this.reachProgress = Math.max(0, Math.min(1, p));
    const e = this.reachProgress * this.reachProgress * (3 - 2 * this.reachProgress);
    this.camera.position.lerpVectors(BASE_POS, REACH_CAM_POS, e);
    this.camera.lookAt(REACH_LOOK_AT);
    this.rightHandGroup.position.lerpVectors(HAND_REST_RIGHT, HAND_REACH, e);
    this.rightHandGroup.rotation.set(-0.2 * e, -0.9 * e, 0);
  }

  endReach(): void {
    if (!this.reachActive) return;
    this.reachActive = false;
    if (this.deathPhaseActive === 'none') {
      tmpEuler.setFromQuaternion(this.camera.quaternion, 'YXZ');
      this.yaw = tmpEuler.y;
      this.pitch = tmpEuler.x;
      this.desiredYaw = this.yaw;
      this.desiredPitch = this.pitch;
      this.camPos.copy(this.camera.position);
      this.targetPos.copy(BASE_POS);
      this.focusYaw = null;
      this.focusPitch = null;
    }
  }

  startUnplugPull(onFlash: () => void, onComplete: () => void): void {
    this.reachActive = false;
    this.deathPhaseActive = 'unplug';
    this.deathAnimTime = 0;
    this.deathFlashFired = false;
    this.deathDoneFired = false;
    this.onDeathFlashCallback = onFlash;
    this.onDeathCompleteCallback = onComplete;
  }

  startBreakoutDeathSequence(onImpact: () => void, onComplete: () => void): void {
    this.deathPhaseActive = 'breakout';
    this.deathAnimTime = 0;
    this.deathFlashFired = false;
    this.deathDoneFired = false;
    this.onDeathFlashCallback = onImpact;
    this.onDeathCompleteCallback = onComplete;
    this.colonySurgeGroup.visible = true;
    this.crackOverlayMesh.visible = true;
    for (const s of this.glassShards) s.visible = true;
  }

  enterAfterlife(): void {
    this.deathPhaseActive = 'none';
    this.reachActive = false;
    this.labRoot.visible = false;
    this.afterlifeRoot.visible = true;
    this.scene.background = new THREE.Color(0x000000);
    this.scene.fog = null;

    this.camPos.copy(BASE_POS);
    this.targetPos.copy(BASE_POS);
    this.camera.position.copy(this.camPos);
    // Eyes level: the answer will come from every side, so the player starts facing forward
    this.yaw = 0;
    this.pitch = -0.04;
    this.desiredYaw = 0;
    this.desiredPitch = -0.04;
    this.yawVel = 0;
    this.headRoll = 0;
    this.focusYaw = null;
    this.focusPitch = null;
    this.afterlifeScene.enter();
  }

  /** God answers: the reply set all around the player, with a diorama of the analogy it makes. */
  showGodResponse(sentences: string[], vision: VisionId | null): void {
    this.afterlifeScene.setFacing(this.yaw);
    this.afterlifeScene.showResponse(sentences, vision);
  }

  /** God says nothing. `final`: the last exchange, and the void thins out for good. */
  showGodSilence(final: boolean): void {
    this.afterlifeScene.setFacing(this.yaw);
    if (final) this.afterlifeScene.showEnding();
    else this.afterlifeScene.showSilence();
  }

  resetForRestart(): void {
    this.afterlifeScene.exit();
    this.deathPhaseActive = 'none';
    this.reachActive = false;
    this.reachProgress = 0;
    this.deathAnimTime = 0;
    this.deathFlashFired = false;
    this.deathDoneFired = false;
    this.onDeathFlashCallback = null;
    this.onDeathCompleteCallback = null;

    this.labRoot.visible = true;
    this.afterlifeRoot.visible = false;
    this.scene.background = new THREE.Color(0x070a0f);
    this.scene.fog = new THREE.FogExp2(0x090d14, 0.042);

    this.camPos.copy(BASE_POS);
    this.targetPos.copy(BASE_POS);
    this.camera.position.copy(this.camPos);
    this.yaw = 0;
    this.pitch = -0.16;
    this.desiredYaw = 0;
    this.desiredPitch = -0.16;
    this.yawVel = 0;
    this.headRoll = 0;
    this.savedRoomYaw = null;
    this.savedRoomPitch = null;
    this.focusYaw = null;
    this.focusPitch = null;
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');

    this.powerHandle.position.set(-0.08, -0.045, this.powerHandleBaseZ);
    this.enclosureGroup.position.copy(ENCLOSURE_POSITION);
    this.enclosureLid.position.set(0, 0.245, 0);
    this.enclosureLid.rotation.set(0, 0, 0);
    this.colonySurgeGroup.visible = false;
    this.colonySurgeGroup.position.set(0, 0.06, 0);
    this.colonySurgeGroup.scale.set(1, 0.5, 1);
    this.colonySurgeGroup.rotation.set(0, 0, 0);
    this.glassShards.forEach((s, i) => {
      s.visible = false;
      s.position.set((i - 3.5) * 0.032, 0.14 + (i % 2) * 0.03, 0.13);
      s.rotation.set(0, 0, 0);
    });
    this.crackOverlayMesh.visible = false;
    this.mugSipAnim = 0;
    this.mugGroup.position.copy(this.mugBasePos);
    this.mugGroup.rotation.x = 0;
    this.mugCoffeeSurface.visible = true;
    this.phoneGroup.position.copy(this.phoneBasePos);
    this.leftHandGroup.position.copy(HAND_REST_LEFT);
    this.rightHandGroup.position.copy(HAND_REST_RIGHT);
    this.leftHandGroup.rotation.set(HAND_REST_PITCH, 0, 0);
    this.rightHandGroup.rotation.set(HAND_REST_PITCH, 0, 0);

    this.activeProbe = null;
    this.glassRippleAge = 99;
    this.initColonyCells();
    this.monitorDirtyKey = '';
    this.phoneDirtyKey = '';
  }

  update(dt: number, state: GameState): void {
    const safeDt = Math.min(0.05, dt);
    this.breathPhase += safeDt;

    if (this.afterlifeRoot.visible) {
      // Weighted subtle head motion in the pitch-black afterlife
      const damp = 1 - Math.exp(-8.5 * safeDt);
      this.yaw += (this.desiredYaw - this.yaw) * damp;
      this.pitch += (this.desiredPitch - this.pitch) * damp;
      // The whole body drifts a little, as if the floor were no longer quite there
      this.camera.position.set(
        this.camPos.x + Math.sin(this.breathPhase * 0.31) * 0.02,
        this.camPos.y + Math.sin(this.breathPhase * 0.57) * 0.014,
        this.camPos.z,
      );
      this.camera.rotation.set(this.pitch, this.yaw, Math.sin(this.breathPhase * 0.23) * 0.012, 'YXZ');
      this.afterlifeHands.position.y = Math.sin(this.breathPhase * 0.9) * 0.004;
      this.afterlifeScene.update(safeDt, this.yaw);
      return;
    }

    if (this.deathPhaseActive === 'unplug') {
      this.updateUnplugPullAnim(safeDt);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    if (this.deathPhaseActive === 'breakout') {
      this.updateBreakoutDeathAnim(safeDt);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    const pulseAge = state.sessionElapsedSec - state.lastPulseVisualAt;
    const pulseFlash = pulseAge >= 0 && pulseAge < 0.65 ? Math.sin((1 - pulseAge / 0.65) * Math.PI) : 0;

    if (this.reachActive) {
      this.updateAmbientActors(safeDt, state, pulseFlash);
      this.updateDynamicTextures(safeDt, state, pulseFlash);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    // ── Human Head Inertia & Neck-Pivot Parallax ─────────────────────────────────────
    const prevYaw = this.yaw;
    const targetY = this.focusYaw ?? this.desiredYaw;
    const targetP = this.focusPitch ?? this.desiredPitch;

    // Exponentially damped head turn (gives realistic human mass instead of snapping 1:1 to mouse)
    const headDamp = this.focusYaw !== null ? 1 - Math.exp(-7.5 * safeDt) : 1 - Math.exp(-10.5 * safeDt);
    this.yaw += (targetY - this.yaw) * headDamp;
    this.pitch += (targetP - this.pitch) * headDamp;

    // Peeking from the doorway: turning toward either stretch of corridor leans the body out past the frame
    let peekRoll = 0;
    if (state.focus === 'inspect_door' && this.focusYaw === null) {
      const off = Math.atan2(Math.sin(this.yaw - Math.PI), Math.cos(this.yaw - Math.PI)); // > 0 = turned left
      const a = Math.abs(off);
      const amt = smooth01((a - 0.2) / 0.8) * (1 - smooth01((a - 1.9) / 0.7));
      this.peekLean += ((off >= 0 ? amt : -amt) - this.peekLean) * (1 - Math.exp(-5 * safeDt));
      this.targetPos.copy(PEEK_REST).lerp(this.peekLean >= 0 ? PEEK_LEFT : PEEK_RIGHT, Math.abs(this.peekLean));
      peekRoll = this.peekLean * 0.17;
    }

    // Subtle organic roll tilt when turning the head quickly
    this.yawVel = (this.yaw - prevYaw) / Math.max(0.001, safeDt);
    const targetRoll = Math.max(-0.042, Math.min(0.042, -this.yawVel * 0.014));
    this.headRoll += (targetRoll - this.headRoll) * (1 - Math.exp(-9.0 * safeDt));

    // Neck-pivot parallax: eyes sit slightly forward of the chair swivel spine + subtle tired breathing sway
    this.camPos.lerp(this.targetPos, 1 - Math.exp(-6.5 * safeDt));
    const neckRadius = state.focus === 'room' ? 0.095 : 0.015;
    const breathY = Math.sin(this.breathPhase * 1.15) * (0.0045 + state.fatigueLevel * 0.004);
    const breathX = Math.cos(this.breathPhase * 0.55) * 0.003;
    const fatigueDrop = state.focus === 'room' ? -state.fatigueLevel * 0.018 : 0;

    this.camera.position.set(
      this.camPos.x - Math.sin(this.yaw) * neckRadius + breathX,
      this.camPos.y + Math.sin(this.pitch) * (neckRadius * 0.55) + breathY + fatigueDrop,
      this.camPos.z - Math.cos(this.yaw) * neckRadius + neckRadius,
    );
    this.camera.rotation.set(this.pitch, this.yaw, this.headRoll + peekRoll, 'YXZ');

    // Jude's hands stay with the chair while he is standing in the doorway
    const seated = state.focus !== 'inspect_door';
    this.leftHandGroup.visible = seated;
    this.rightHandGroup.visible = seated;

    const pull = state.handsPulledBack ? 1 : 0;
    const k = Math.min(1, safeDt * 5);
    this.poseHand(this.leftHandGroup, HAND_REST_LEFT, pull, k);
    this.poseHand(this.rightHandGroup, HAND_REST_RIGHT, pull, k);

    this.updateAmbientActors(safeDt, state, pulseFlash);
    this.updateDynamicTextures(safeDt, state, pulseFlash);

    this.renderer.render(this.scene, this.camera);
  }

  private poseHand(hand: THREE.Group, rest: THREE.Vector3, pull: number, k: number): void {
    tmpVec.copy(rest);
    if (pull) tmpVec.add(HAND_PULLED_OFFSET);
    hand.position.lerp(tmpVec, k);
    hand.rotation.x += ((pull ? HAND_PULLED_PITCH : HAND_REST_PITCH) - hand.rotation.x) * k;
    hand.rotation.y += (0 - hand.rotation.y) * k;
  }

  private updateAmbientActors(dt: number, state: GameState, pulseFlash: number): void {
    // Desk lamp lighting
    this.deskLampLight.intensity = state.deskLampOn ? 0.95 : 0;
    this.deskLampBulbMat.color.setHex(state.deskLampOn ? 0xffe6bd : 0x2d3238);

    // Centrifuge rotor spin
    if (state.centrifugeSpinning) {
      this.centrifugeRotor.rotation.y += dt * 22;
      this.centrifugeLedMat.color.setHex(0x6ec488);
    } else {
      this.centrifugeLedMat.color.setHex(0x45505a);
    }

    // Weather radio amber dial glow
    this.radioDialMat.color.setHex(state.radioOn ? 0xd8a65a : 0x2c2924);

    // Subtle Space Needle red aviation beacon pulse
    const beaconPulse = Math.sin(this.breathPhase * 2.1) > 0.25 ? 0xd94e45 : 0x451b18;
    this.spaceNeedleBeaconMat.color.setHex(beaconPulse);

    // 3D falling Seattle rain outside window
    const arr = this.rain3DPos;
    for (let i = 0; i < arr.length; i += 6) {
      const fall = 3.2 * dt;
      arr[i + 1] -= fall;
      arr[i + 4] -= fall;
      if (arr[i + 1] < -0.3) {
        const ny = 3.1 + Math.random() * 0.6;
        const len = 0.14 + Math.random() * 0.18;
        arr[i + 1] = ny;
        arr[i + 4] = ny - len;
      }
    }
    this.rain3D.geometry.attributes.position.needsUpdate = true;

    // Realistic intermittent fluorescent ballast flicker (hallway + rare brief lab dip)
    this.flickerTimer -= dt;
    if (this.flickerTimer <= 0) {
      this.flickerBurst = 0.35 + Math.random() * 0.45;
      this.flickerTimer = 6.5 + Math.random() * 9.5;
      if (state.phase !== 'title' && !state.paused) {
        this.onFlickerSound?.();
      }
    }
    if (this.flickerBurst > 0) {
      this.flickerBurst = Math.max(0, this.flickerBurst - dt);
      const sputter = Math.sin(this.flickerBurst * 85) > 0 ? 0.28 : 1.0;
      this.hallwayLight.intensity = 3.4 * sputter;
      this.hallwayTubeMat.color.setHex(sputter < 0.5 ? 0x526370 : 0xd3e6f2);
      const labDip = this.flickerBurst > 0.28 && sputter < 0.5 ? 0.86 : 1.0;
      this.ceilingLight.intensity = 3.3 * labDip;
      this.ceilingTrofferMat.color.setHex(labDip < 0.95 ? 0xa3b3c2 : 0xcbd7e2);
    } else {
      this.hallwayLight.intensity = 3.4;
      this.hallwayTubeMat.color.setHex(0xd3e6f2);
      this.ceilingLight.intensity = 3.3;
      this.ceilingTrofferMat.color.setHex(0xcbd7e2);
    }

    // Phone vibration jitter
    if (state.sessionElapsedSec < state.phoneVibrateUntil) {
      const jitter = Math.sin(state.sessionElapsedSec * 90) * 0.003;
      this.phoneGroup.position.set(this.phoneBasePos.x + jitter, this.phoneBasePos.y, this.phoneBasePos.z + jitter * 0.6);
      this.phoneGroup.rotation.z = jitter * 0.8;
    } else {
      this.phoneGroup.position.copy(this.phoneBasePos);
      this.phoneGroup.rotation.z = 0;
    }

    // Cold coffee sip animation
    if (this.mugSipAnim > 0) {
      this.mugSipAnim = Math.max(0, this.mugSipAnim - dt * 0.85);
      const lift = Math.sin(this.mugSipAnim * Math.PI);
      this.mugGroup.position.set(
        this.mugBasePos.x - lift * 0.2,
        this.mugBasePos.y + lift * 0.3,
        this.mugBasePos.z + lift * 0.38,
      );
      this.mugGroup.rotation.x = lift * 0.42;
    } else {
      this.mugGroup.position.copy(this.mugBasePos);
      this.mugGroup.rotation.x = 0;
    }

    this.dishLight.intensity = 0.42 + pulseFlash * 1.15;
    this.updateColonySimulation(dt, state, pulseFlash);
  }

  private updateDynamicTextures(dt: number, state: GameState, pulseFlash: number): void {
    this.dynamicTexTimer += dt;
    const redrawInterval = this.quality === 'low' ? 0.24 : 0.13;
    if (this.dynamicTexTimer >= redrawInterval) {
      this.dynamicTexTimer = 0;
      this.redrawDishTexture(state, pulseFlash);
      this.redrawMagnifiedTexture(state, pulseFlash);

      const clockStr = state.getLabClockString();
      const monKey = [
        state.phase, state.activeTab, state.openTabs.join(','), state.certificationPct.toFixed(1),
        state.colonyComplianceScore.toFixed(1), Math.round(state.colonyIntegrity),
        state.currentParams.durationMs, state.currentParams.intervalSec, state.currentParams.intensityMv,
        state.rewardSignalActive, state.operatorWarningVisible, state.operatorWarningMinimized,
        state.inactivityDisplayVisible, state.predictedPulse?.visible ?? false, clockStr,
        state.calibrationPulsesDone, state.pulseOnCooldown, state.finalPulseArmed, Math.round(state.finalPulseCharge * 20),
      ].join('|');
      if (monKey !== this.monitorDirtyKey) {
        this.monitorDirtyKey = monKey;
        this.redrawMonitorTexture(state);
      }

      const phoneKey = `${clockStr}|${state.phoneMessages.length}|${state.phoneUnreadCount}`;
      if (phoneKey !== this.phoneDirtyKey) {
        this.phoneDirtyKey = phoneKey;
        this.redrawPhoneTexture(state);
      }

      if (clockStr !== this.lastClockStr) {
        this.lastClockStr = clockStr;
        this.updateWallClock(clockStr);
      }
    }

    this.rainTimer += dt;
    if (this.rainTimer >= (this.quality === 'low' ? 0.18 : 0.09)) {
      this.redrawRainWindow(this.rainTimer);
      this.rainTimer = 0;
    }
  }

  private updateUnplugPullAnim(dt: number): void {
    this.deathAnimTime += dt;
    const t = this.deathAnimTime;

    this.camera.position.copy(REACH_CAM_POS);
    this.camera.lookAt(REACH_LOOK_AT);
    const pull = Math.min(1, t / 0.38);
    const ease = pull * pull * (3 - 2 * pull);
    this.powerHandle.position.z = this.powerHandleBaseZ + ease * 0.085;
    this.rightHandGroup.position.copy(HAND_REACH).addScaledVector(PSU_FORWARD, ease * 0.085);
    this.rightHandGroup.rotation.set(-0.2, -0.9, 0);

    if (t >= 0.44 && !this.deathFlashFired) {
      this.deathFlashFired = true;
      this.onDeathFlashCallback?.();
    }
    if (t >= 0.64 && !this.deathDoneFired) {
      this.deathDoneFired = true;
      this.onDeathCompleteCallback?.();
    }
  }

  private updateBreakoutDeathAnim(dt: number): void {
    this.deathAnimTime += dt;
    const t = this.deathAnimTime;

    const pSnap = Math.min(1, t / 0.35);
    const e = pSnap * pSnap * (3 - 2 * pSnap);
    this.camera.position.lerpVectors(this.camPos, new THREE.Vector3(-0.3, 1.2, 0.36), e);
    this.camera.lookAt(ENCLOSURE_POSITION.clone().add(new THREE.Vector3(0, 0.14, 0)));

    if (t < 0.45) {
      this.enclosureGroup.position.x = ENCLOSURE_POSITION.x + Math.sin(t * 90) * 0.009;
      this.enclosureGroup.position.y = ENCLOSURE_POSITION.y + Math.sin(t * 130) * 0.004;
      this.colonySurgeGroup.scale.set(1.05, 0.5 + t * 2.1, 1.05);
      this.colonySurgeGroup.rotation.y = t * 1.4;
    } else {
      this.enclosureGroup.position.copy(ENCLOSURE_POSITION);
      const pSurge = Math.min(1, (t - 0.45) / 0.36);
      this.enclosureLid.position.y = 0.245 + pSurge * 0.72;
      this.enclosureLid.rotation.z = pSurge * 1.25;
      this.enclosureLid.rotation.x = -pSurge * 0.85;

      this.glassShards.forEach((s, i) => {
        s.position.z = 0.13 + pSurge * (0.35 + (i % 3) * 0.15);
        s.position.y = 0.14 + (i % 2 === 0 ? 1 : -0.6) * pSurge * 0.22;
        s.position.x = (i - 3.5) * (0.032 + pSurge * 0.05);
        s.rotation.x = pSurge * 5.2;
        s.rotation.y = pSurge * 3.8;
      });

      const start = ENCLOSURE_POSITION.clone().add(new THREE.Vector3(0, 0.14, 0));
      const target = this.camera.position.clone().add(new THREE.Vector3(0, -0.02, -0.14));
      const world = start.lerp(target, pSurge * pSurge);
      this.colonySurgeGroup.position.copy(world.sub(this.enclosureGroup.position));
      this.colonySurgeGroup.scale.set(1.0 + pSurge * 0.85, 1.2 + pSurge * 0.7, 1.4 + pSurge * 1.4);
      this.colonySurgeGroup.rotation.z = pSurge * 0.7;

      if (t >= 0.76) {
        const jolt = Math.min(1, (t - 0.76) / 0.08);
        this.camera.rotation.z = 0.34 * jolt;
        this.camera.rotation.x += 0.28 * jolt;
      }
    }

    if (t >= 0.84 && !this.deathFlashFired) {
      this.deathFlashFired = true;
      this.onDeathFlashCallback?.();
    }
    if (t >= 0.98 && !this.deathDoneFired) {
      this.deathDoneFired = true;
      this.onDeathCompleteCallback?.();
    }
  }

  private updateColonySimulation(dt: number, state: GameState, pulseFlash: number): void {
    if (this.activeProbe) {
      this.activeProbe.age += dt;
      if (this.activeProbe.age > 0.75) this.activeProbe = null;
    }
    this.glassRippleAge = Math.min(99, this.glassRippleAge + dt);

    const centerX = state.rewardSignalActive ? 0.65 : state.phase === 'autonomous_trial' ? 0.48 : 0.38;
    const centerY = 0.5;
    const pullStrength = state.rewardSignalActive ? 1.6 : pulseFlash > 0.1 ? 1.2 : 0.7;

    for (const c of this.cells) {
      c.phase += dt * 1.9;
      const spreadScale = state.rewardSignalActive ? 0.78 : 1.0;
      const tx = centerX + c.offsetX * spreadScale + Math.cos(c.phase) * 0.025;
      const ty = centerY + c.offsetY * spreadScale + Math.sin(c.phase * 1.1) * 0.025;

      c.vx += (tx - c.x) * pullStrength * dt + (Math.random() - 0.5) * 0.045 * dt;
      c.vy += (ty - c.y) * pullStrength * dt + (Math.random() - 0.5) * 0.045 * dt;

      if (this.activeProbe) {
        const dx = this.activeProbe.x - c.x;
        const dy = this.activeProbe.y - c.y;
        const dist = Math.hypot(dx, dy) + 0.02;
        if (dist < 0.32) {
          c.vx += (dx / dist) * this.activeProbe.strength * dt * 1.2;
          c.vy += (dy / dist) * this.activeProbe.strength * dt * 1.2;
        }
      }

      c.vx *= 0.92;
      c.vy *= 0.92;
      c.x += c.vx * dt * 2.4;
      c.y += c.vy * dt * 2.4;

      const cx = c.x - 0.5;
      const cy = c.y - 0.5;
      const rFromCenter = Math.hypot(cx, cy);
      if (rFromCenter > 0.42) {
        c.x = 0.5 + (cx / rFromCenter) * 0.42;
        c.y = 0.5 + (cy / rFromCenter) * 0.42;
        c.vx *= -0.4;
        c.vy *= -0.4;
      }

      if (state.rewardSignalActive && c.x > 0.51 && c.x < 0.76 && (c.outer || c.x > 0.58)) {
        c.integrity = Math.max(0.14, c.integrity - dt * 0.18);
      } else if (!state.rewardSignalActive) {
        c.integrity = Math.min(1, c.integrity + dt * 0.1);
      }
    }
  }

  private redrawDishTexture(state: GameState, pulseFlash: number): void {
    const ctx = this.dishCtx;
    const w = 256;
    const h = 256;

    ctx.fillStyle = '#181e24';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(130, 150, 168, 0.16)';
    ctx.lineWidth = 1;
    for (const r of [38, 72, 105]) {
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (state.phase === 'autonomous_trial' || state.phase === 'crisis') {
      const grad = ctx.createLinearGradient(w * 0.53, 0, w * 0.73, 0);
      grad.addColorStop(0, 'rgba(176, 82, 58, 0.0)');
      grad.addColorStop(0.5, state.rewardSignalActive ? 'rgba(196, 86, 62, 0.4)' : 'rgba(155, 108, 72, 0.14)');
      grad.addColorStop(1, 'rgba(176, 82, 58, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(w * 0.52, 20, w * 0.22, h - 40);
    }

    if (state.rewardSignalActive) {
      const rg = ctx.createRadialGradient(w * 0.76, h * 0.5, 2, w * 0.76, h * 0.5, 30);
      rg.addColorStop(0, 'rgba(210, 228, 212, 0.7)');
      rg.addColorStop(1, 'rgba(140, 185, 165, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(w * 0.76, h * 0.5, 30, 0, Math.PI * 2);
      ctx.fill();
    }

    if (pulseFlash > 0.05) {
      ctx.strokeStyle = `rgba(182, 214, 236, ${pulseFlash * 0.58})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, 110 * (1 - pulseFlash * 0.55), 0, Math.PI * 2);
      ctx.stroke();
    }

    for (const c of this.cells) {
      const px = c.x * w;
      const py = c.y * h;
      const rr = c.r * 0.52;
      const alpha = 0.28 + c.integrity * 0.56;
      if (c.integrity < 0.55) {
        ctx.fillStyle = `rgba(190, 142, 128, ${alpha * 0.8})`;
        for (let k = 0; k < 3; k++) {
          ctx.beginPath();
          ctx.arc(
            px + Math.cos(c.phase + k * 2.1) * (rr * 0.9),
            py + Math.sin(c.phase + k * 2.1) * (rr * 0.9),
            rr * 0.45,
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
      } else {
        ctx.fillStyle = `rgba(202, 194, 168, ${alpha})`;
        ctx.beginPath();
        ctx.arc(px, py, rr, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    this.dishTex.needsUpdate = true;
  }

  private redrawMagnifiedTexture(state: GameState, pulseFlash: number): void {
    const ctx = this.magCtx;
    const w = 320;
    const h = 240;

    ctx.fillStyle = '#111519';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(130, 152, 170, 0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(w / 2, 20);
    ctx.lineTo(w / 2, h - 24);
    ctx.moveTo(16, h / 2);
    ctx.lineTo(w - 16, h / 2);
    ctx.stroke();

    if (state.rewardSignalActive) {
      ctx.fillStyle = 'rgba(176, 74, 58, 0.24)';
      ctx.fillRect(w * 0.52, 20, w * 0.22, h - 44);
      ctx.strokeStyle = 'rgba(205, 98, 76, 0.65)';
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(w * 0.52, 20, w * 0.22, h - 44);
      ctx.setLineDash([]);
    }

    for (let i = 0; i < this.cells.length; i += 2) {
      const c = this.cells[i];
      const px = (c.x - 0.12) * w * 1.15;
      const py = (c.y - 0.1) * h * 1.15;
      if (px < 8 || px > w - 8 || py < 20 || py > h - 24) continue;

      if (c.integrity < 0.58) {
        ctx.strokeStyle = 'rgba(214, 132, 114, 0.8)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(px, py, c.r * 1.15, c.phase, c.phase + 2.2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(196, 134, 120, 0.6)';
        ctx.fillRect(px + 3, py - 2, 2.2, 2.2);
        ctx.fillRect(px - 4, py + 3, 1.8, 1.8);
      } else {
        ctx.strokeStyle = pulseFlash > 0.1 ? 'rgba(185, 222, 240, 0.75)' : 'rgba(188, 182, 158, 0.7)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(px, py, c.r * 1.1, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(196, 190, 166, 0.24)';
        ctx.fill();
      }
    }

    ctx.fillStyle = '#0d1115';
    ctx.fillRect(0, 0, w, 20);
    ctx.fillRect(0, h - 24, w, 24);
    ctx.fillStyle = '#9aa8b6';
    ctx.font = '600 9px ui-monospace, monospace';
    ctx.fillText('OPTICAL MAG 400x · SPECIMEN C-44', 8, 13);
    ctx.fillStyle = state.colonyIntegrity < 75 ? '#e08a74' : '#8aa29a';
    ctx.fillText(`MEMBRANE: ${Math.round(state.colonyIntegrity)}%`, w - 88, 13);
    ctx.fillStyle = state.rewardSignalActive ? '#e59680' : '#7f8c98';
    ctx.fillText(
      state.rewardSignalActive ? 'REWARD: ACTIVE | OUTER CELL LYSIS DETECTED' : 'REWARD: PENDING | FIELD NOMINAL',
      8,
      h - 8,
    );
    this.magTex.needsUpdate = true;
  }

  private redrawMonitorTexture(state: GameState): void {
    const ctx = this.monitorCtx;
    const UI = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    const MONO = 'ui-monospace, Menlo, monospace';
    const roundRect = (x: number, y: number, w: number, h: number, r: number, fill: string, topOnly = false) => {
      const rr = Math.max(0, Math.min(r, w / 2, h / 2));
      ctx.beginPath();
      ctx.moveTo(x + rr, y);
      ctx.lineTo(x + w - rr, y);
      ctx.arcTo(x + w, y, x + w, y + rr, rr);
      if (topOnly) {
        ctx.lineTo(x + w, y + h);
        ctx.lineTo(x, y + h);
      } else {
        ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
        ctx.lineTo(x + rr, y + h);
        ctx.arcTo(x, y + h, x, y + h - rr, rr);
      }
      ctx.lineTo(x, y + rr);
      ctx.arcTo(x, y, x + rr, y, rr);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    };

    ctx.save();
    ctx.scale(640 / 1024, 360 / 576);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    // Desktop menu bar with the live lab clock
    ctx.fillStyle = '#232427';
    ctx.fillRect(0, 0, 1024, 30);
    ctx.fillStyle = '#ea4335';
    ctx.beginPath();
    ctx.arc(24, 15, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1a73e8';
    ctx.beginPath();
    ctx.arc(24, 15, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e8eaed';
    ctx.font = `700 15px ${UI}`;
    ctx.fillText('Google Chrome', 42, 20);
    ctx.fillStyle = '#c9ccd0';
    ctx.font = `400 15px ${UI}`;
    ctx.fillText('File   Edit   View   History   Bookmarks   Window   Help', 186, 20);
    ctx.textAlign = 'right';
    ctx.fillText(`${state.getLabClockString()} AM`, 1006, 20);
    ctx.textAlign = 'left';

    // Tab strip: traffic lights, one tab per open site, new-tab button
    ctx.fillStyle = '#1b1c1e';
    ctx.fillRect(0, 30, 1024, 48);
    const lights: [string, number][] = [['#ff5f57', 26], ['#febc2e', 46], ['#28c840', 66]];
    for (const [color, lx] of lights) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(lx, 54, 6.5, 0, Math.PI * 2);
      ctx.fill();
    }
    const tabMeta: Record<string, [string, string]> = {
      trial: ['Trial Control', '#1a73e8'],
      promotion: ['Promotion', '#d93025'],
      notes: ['Notes', '#f9ab00'],
      log: ['System Log', '#5f6368'],
      feed: ['Hub', '#0b9d8a'],
      safety: ['Safety', '#f9ab00'],
    };
    const openTabs = state.openTabs.length > 0 ? state.openTabs : (['trial'] as string[]);
    const tabW = Math.min(196, (1024 - 104 - 48) / Math.max(1, openTabs.length));
    openTabs.forEach((tab, i) => {
      const active = tab === state.activeTab;
      const tx = 96 + i * tabW;
      if (active) roundRect(tx, 36, tabW - 4, 42, 9, '#2e2f32', true);
      const meta = tabMeta[tab] ?? [String(tab), '#5f6368'];
      roundRect(tx + 12, 48, 16, 16, 4, meta[1]);
      ctx.fillStyle = active ? '#e8eaed' : '#b4b8bd';
      ctx.font = `400 13.5px ${UI}`;
      ctx.fillText(meta[0], tx + 36, 61, tabW - 62);
    });
    ctx.fillStyle = '#b4b8bd';
    ctx.font = `400 24px ${UI}`;
    ctx.fillText('+', 96 + openTabs.length * tabW + 8, 63);

    // Toolbar: back / forward / reload and the address bar
    ctx.fillStyle = '#2e2f32';
    ctx.fillRect(0, 78, 1024, 48);
    ctx.fillStyle = '#c4c7c5';
    ctx.font = `400 22px ${UI}`;
    ctx.fillText('←', 22, 111);
    ctx.fillText('→', 56, 111);
    ctx.fillText('↻', 90, 111);
    roundRect(128, 87, 806, 30, 15, '#1f2022');
    ctx.fillStyle = '#9aa0a6';
    ctx.font = `400 14px ${UI}`;
    ctx.fillText('🔒', 146, 107);
    ctx.fillStyle = '#e8eaed';
    ctx.fillText('trial.veridian.local/c-44', 172, 107);
    ctx.fillStyle = '#4a6b8a';
    ctx.beginPath();
    ctx.arc(984, 102, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = `600 11px ${UI}`;
    ctx.textAlign = 'center';
    ctx.fillText('JM', 984, 106);
    ctx.textAlign = 'left';

    // Page: Trial Suite dashboard
    ctx.fillStyle = '#202124';
    ctx.fillRect(0, 126, 1024, 450);
    roundRect(24, 142, 22, 22, 5, '#1a73e8');
    ctx.fillStyle = '#e8eaed';
    ctx.font = `600 16px ${UI}`;
    ctx.fillText('Veridian Trial Suite', 56, 159);
    ctx.fillStyle = '#9aa0a6';
    ctx.font = `400 13px ${UI}`;
    ctx.fillText('Specimen C-44 · Lab 4B', 206, 158);
    const stepNames = ['Calibration', 'Prediction', 'Autonomous trial', 'Final pulse'];
    const stepIndex =
      state.phase === 'calibration' ? 0 : state.phase === 'prediction' ? 1 : state.phase === 'autonomous_trial' ? 2 : 3;
    let sx = 560;
    stepNames.forEach((name, i) => {
      const w = 62 + name.length * 7;
      if (i === stepIndex) roundRect(sx, 138, w, 30, 15, 'rgba(138,180,248,0.16)');
      ctx.fillStyle = i === stepIndex ? '#8ab4f8' : '#9aa0a6';
      ctx.font = `500 13px ${UI}`;
      ctx.fillText(name, sx + 12, 158);
      sx += w + 10;
    });

    const alert =
      state.operatorWarningVisible && !state.operatorWarningMinimized
        ? ['PATHWAY INTEGRITY ALERT — OPERATOR DESIGNED', '#f28b82', 'rgba(242,139,130,0.14)']
        : state.phase === 'crisis'
          ? ['FINAL CERTIFICATION PULSE READY — 98.0% → 100.0%', '#f28b82', 'rgba(242,139,130,0.14)']
          : state.predictedPulse?.visible
            ? ['PREDICTIVE ASSIST · SEQUENCE PRE-STAGED', '#8ab4f8', 'rgba(138,180,248,0.12)']
            : state.inactivityDisplayVisible
              ? ['OPERATOR INACTIVITY: 02:16', '#fdd663', 'rgba(253,214,99,0.12)']
              : null;
    let bodyTop = 184;
    if (alert) {
      roundRect(24, bodyTop, 976, 46, 8, alert[2]);
      ctx.fillStyle = alert[1];
      ctx.fillRect(24, bodyTop, 5, 46);
      ctx.font = `700 14px ${UI}`;
      ctx.fillText(alert[0], 46, bodyTop + 28);
      bodyTop += 62;
    }

    // Left card: pulse parameters
    roundRect(24, bodyTop, 600, 556 - bodyTop, 10, '#2d2f32');
    ctx.fillStyle = '#e8eaed';
    ctx.font = `600 15px ${UI}`;
    ctx.fillText('Electrical Pulse Parameters', 46, bodyTop + 30);
    const params: [string, string, number][] = [
      ['Pulse Duration', `${state.currentParams.durationMs} ms`, (state.currentParams.durationMs - 120) / 480],
      ['Pulse Interval', `${state.currentParams.intervalSec.toFixed(1)} s`, (state.currentParams.intervalSec - 1) / 4],
      ['Field Intensity', `${state.currentParams.intensityMv} mV`, (state.currentParams.intensityMv - 40) / 100],
    ];
    params.forEach(([label, value, t], i) => {
      const py = bodyTop + 62 + i * 58;
      ctx.fillStyle = '#bdc1c6';
      ctx.font = `400 14px ${UI}`;
      ctx.fillText(label, 46, py);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#8ab4f8';
      ctx.font = `600 15px ${MONO}`;
      ctx.fillText(value, 602, py);
      ctx.textAlign = 'left';
      roundRect(46, py + 14, 556, 6, 3, '#35373a');
      roundRect(46, py + 14, Math.max(6, 556 * Math.max(0, Math.min(1, t))), 6, 3, '#8ab4f8');
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(46 + 556 * Math.max(0, Math.min(1, t)), py + 17, 9, 0, Math.PI * 2);
      ctx.fill();
    });
    const actionBg = state.pulseOnCooldown ? '#5f6368' : state.phase === 'crisis' ? '#f28b82' : '#8ab4f8';
    roundRect(46, 490, 556, 44, 8, actionBg);
    ctx.fillStyle = state.phase === 'crisis' && !state.pulseOnCooldown ? '#4c1d1a' : '#062e6f';
    ctx.font = `600 15px ${UI}`;
    const actionLabel = state.pulseOnCooldown
      ? 'Recharging…'
      : state.phase === 'crisis'
        ? state.finalPulseArmed
          ? state.finalPulseCharge < 1
            ? `Charging Final Pulse (${Math.round(state.finalPulseCharge * 100)}%)`
            : 'Transmit Final Pulse'
          : 'Arm Final Pulse'
        : state.phase === 'calibration'
          ? `Send Calibration Pulse (${state.calibrationPulsesDone}/${state.calibrationTarget})`
          : state.phase === 'prediction'
            ? 'Accept Predicted Pulse'
            : 'Send Next Pulse';
    ctx.fillText(actionLabel, 66, 518);

    // Right card: certification and colony metrics
    roundRect(644, bodyTop, 356, 556 - bodyTop, 10, '#2d2f32');
    ctx.fillStyle = '#e8eaed';
    ctx.font = `600 15px ${UI}`;
    ctx.fillText('Certification & Colony Metrics', 666, bodyTop + 30);
    ctx.fillStyle = '#e8eaed';
    ctx.font = `600 42px ${UI}`;
    ctx.fillText(state.certificationPct.toFixed(1), 666, bodyTop + 84);
    roundRect(666, bodyTop + 102, 312, 12, 6, '#35373a');
    roundRect(666, bodyTop + 102, Math.max(12, 312 * (state.certificationPct / 100)), 12, 6, state.rewardSignalActive ? '#f28b82' : '#8ab4f8');
    const metrics: [string, string, string][] = [
      ['Promotion', 'PENDING', '#bdc1c6'],
      ['Reward Signal', state.rewardSignalActive ? 'ACTIVE' : 'PENDING', state.rewardSignalActive ? '#f6aea9' : '#bdc1c6'],
      ['Compliance', state.colonyComplianceScore.toFixed(1), '#e8eaed'],
      ['Membrane Integrity', `${Math.round(state.colonyIntegrity)}%`, state.colonyIntegrity < 75 ? '#f6aea9' : '#e8eaed'],
    ];
    metrics.forEach(([label, value, color], i) => {
      const my = bodyTop + 152 + i * 36;
      ctx.fillStyle = '#9aa0a6';
      ctx.font = `400 13.5px ${UI}`;
      ctx.fillText(label, 666, my);
      ctx.textAlign = 'right';
      ctx.fillStyle = color;
      ctx.font = `600 14px ${MONO}`;
      ctx.fillText(value, 978, my);
      ctx.textAlign = 'left';
    });
    ctx.fillStyle = '#9aa0a6';
    ctx.font = `500 12px ${UI}`;
    ctx.fillText('MANUAL INTERVENTION VOIDS CERTIFICATION · DEADLINE 06:00 AM', 666, bodyTop + 304);

    ctx.restore();
    this.monitorTex.needsUpdate = true;
  }

  private redrawPhoneTexture(state: GameState): void {
    const ctx = this.phoneCtx;
    const w = 256;
    const h = 512;

    ctx.fillStyle = '#0e1116';
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = '#cfd7df';
    ctx.font = '300 44px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(state.getLabClock12h().replace(' AM', ''), 54, 118);

    ctx.fillStyle = '#7e8995';
    ctx.font = '500 14px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('SEATTLE · RAIN 44°F', 58, 148);

    const latest = state.phoneMessages[state.phoneMessages.length - 1];
    if (latest) {
      const unread = state.phoneUnreadCount > 0;
      ctx.fillStyle = unread ? '#1f2833' : '#171c22';
      ctx.fillRect(18, 198, 220, 124);
      ctx.strokeStyle = unread ? '#5c7891' : '#2a313a';
      ctx.lineWidth = 2;
      ctx.strokeRect(18, 198, 220, 124);

      ctx.fillStyle = '#d4dde6';
      ctx.font = '600 16px ui-sans-serif, sans-serif';
      ctx.fillText(latest.sender, 32, 228);

      ctx.fillStyle = '#9aa7b4';
      ctx.font = '400 14px ui-sans-serif, sans-serif';
      const snippet = latest.text.length > 56 ? `${latest.text.slice(0, 56)}...` : latest.text;
      ctx.fillText(snippet.slice(0, 28), 32, 258);
      ctx.fillText(snippet.slice(28, 58), 32, 280);
    }

    this.phoneTex.needsUpdate = true;
  }

  private redrawRainWindow(dt: number): void {
    const ctx = this.rainCtx;
    const w = 256;
    const h = 256;

    // Clear transparent glass with very faint interior reflection + sliding rain streaks
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(14, 20, 28, 0.25)';
    ctx.fillRect(0, 0, w, h);

    // Subtle interior reflection on wet glass
    ctx.fillStyle = 'rgba(180, 198, 214, 0.08)';
    ctx.fillRect(55, 28, 130, 8);

    ctx.lineCap = 'round';
    for (const d of this.rainDrops) {
      d.y += d.speed * dt;
      d.x -= d.speed * 0.05 * dt;
      if (d.y > h + 15) {
        d.y = -12;
        d.x = Math.random() * w;
      }
      ctx.strokeStyle = `rgba(195, 214, 232, ${d.alpha})`;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(d.x - 1, d.y + d.len);
      ctx.stroke();
    }

    this.rainTex.needsUpdate = true;
  }

  private updateWallClock(timeStr: string): void {
    const ctx = this.clockCtx;
    ctx.fillStyle = '#0d1014';
    ctx.fillRect(0, 0, 256, 96);
    ctx.fillStyle = '#9db4c4';
    ctx.font = '600 54px ui-monospace, monospace';
    ctx.fillText(timeStr, 46, 66);
    this.clockTex.needsUpdate = true;
  }
}
