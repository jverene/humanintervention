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
}
