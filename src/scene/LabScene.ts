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
}
