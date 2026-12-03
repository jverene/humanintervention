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

interface RainDrop {
  x: number;
  y: number;
  len: number;
  speed: number;
  alpha: number;
}

const BASE_POS = new THREE.Vector3(0, 1.32, 0.72);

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
  private interactMeshes: THREE.Object3D[] = [];
  private raycaster = new THREE.Raycaster();

  // Seated 360° camera with weighted human head inertia & neck-pivot parallax
  private camPos = BASE_POS.clone();
  private targetPos = BASE_POS.clone();
  yaw = 0;
  pitch = -0.16;
  private desiredYaw = 0;
  private desiredPitch = -0.16;
  private focusYaw: number | null = null;
  private focusPitch: number | null = null;

  // Dynamic lights & interactive 360° props
  private deskLampLight!: THREE.PointLight;
  private deskLampBulbMat!: THREE.MeshBasicMaterial;
  private hallwayLight!: THREE.PointLight;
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

  private rainCanvas!: HTMLCanvasElement;
  private rainCtx!: CanvasRenderingContext2D;
  private rainTex!: THREE.CanvasTexture;
  private rainDrops: RainDrop[] = [];
  private rainTimer = 1;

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
}
