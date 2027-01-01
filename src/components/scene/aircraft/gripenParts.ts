import * as THREE from 'three';
import { clamp } from '../../../simulation/aero/flightVisualizationModel';
import { TelemetryPoint } from '../../../simulation/contracts/telemetryTypes';

export type GripenPartSpec = {
  file: string;
  color: string;
  emissive?: string;
  emissiveIntensity?: number;
  metalness?: number;
  roughness?: number;
  opacity?: number;
  pivotOriginal?: [number, number, number];
  rotation?: (latest?: TelemetryPoint) => [number, number, number];
};

export const GRIPEN_CENTER_ORIGINAL = new THREE.Vector3(7279.705, 0, 1441.2065);
export const GRIPEN_AXIS_MATRIX = new THREE.Matrix4().set(
  0, 1, 0, 0,
  0, 0, 1, 0,
  -1, 0, 0, 0,
  0, 0, 0, 1,
);
// The STL is millimeter-scale and spans ~14.56 m in its source X dimension.
// At WORLD_SCALE a true-size Gripen would be ~0.6 scene units long, which is
// too small for a chase-camera demo; the old value made it ~9 units long
// (~225 visual meters), causing altitude to look wildly out of proportion.
// This cinematic 2x-ish scale keeps the aircraft readable while making
// runway width and climb height close to real takeoff/chase footage.
export const GRIPEN_SCALE = 0.000082;
export const GRIPEN_BASE_PATH = '/models/ro3code/saab-gripen';
export const GRIPEN_ASSET_VERSION = 'saab-gripen-v3-clean-only';

export function gripenScenePoint(original: [number, number, number]): [number, number, number] {
  const shifted = new THREE.Vector3(...original).sub(GRIPEN_CENTER_ORIGINAL);
  // The STL source's +X axis runs aft (canopy is at lower X, rudder/nozzle at
  // higher X). Map *negative* STL X to scene +Z so the rendered nose matches
  // the flight-sim body convention used by worldFromBody.
  return [shifted.y, shifted.z, -shifted.x];
}

export const GRIPEN_PARTS: GripenPartSpec[] = [
  { file: 'Body.stl', color: '#cbd5e1', metalness: 0.58, roughness: 0.34 },
  { file: 'Canopy.stl', color: '#0f172a', emissive: '#0369a1', emissiveIntensity: 0.18, metalness: 0.2, roughness: 0.16, opacity: 0.78 },
  { file: 'Canopy_Front.stl', color: '#111827', emissive: '#0891b2', emissiveIntensity: 0.16, metalness: 0.2, roughness: 0.16, opacity: 0.8 },
  { file: 'Canopy_Rear.stl', color: '#111827', emissive: '#0891b2', emissiveIntensity: 0.14, metalness: 0.2, roughness: 0.16, opacity: 0.8 },
  { file: 'FP_Left.stl', color: '#94a3b8', metalness: 0.52, roughness: 0.36 },
  { file: 'FP_Right.stl', color: '#94a3b8', metalness: 0.52, roughness: 0.36 },
  { file: 'LE_Left.stl', color: '#a7f3d0', emissive: '#064e3b', emissiveIntensity: 0.05, metalness: 0.45, roughness: 0.34 },
  { file: 'LE_Right.stl', color: '#a7f3d0', emissive: '#064e3b', emissiveIntensity: 0.05, metalness: 0.45, roughness: 0.34 },
  {
    file: 'Elevon_Left.stl',
    color: '#38bdf8',
    emissive: '#075985',
    emissiveIntensity: 0.18,
    metalness: 0.45,
    roughness: 0.32,
    pivotOriginal: [11254.8, -2419.2661, 426.3549],
    rotation: (latest) => [THREE.MathUtils.degToRad(clamp(latest?.leftAileron ?? 0, -28, 28)), 0, 0],
  },
  {
    file: 'Elevon_Right.stl',
    color: '#38bdf8',
    emissive: '#075985',
    emissiveIntensity: 0.18,
    metalness: 0.45,
    roughness: 0.32,
    pivotOriginal: [11254.8, 2419.2661, 426.3549],
    rotation: (latest) => [THREE.MathUtils.degToRad(clamp(latest?.rightAileron ?? 0, -28, 28)), 0, 0],
  },
  {
    file: 'Rudder.stl',
    color: '#60a5fa',
    emissive: '#1d4ed8',
    emissiveIntensity: 0.15,
    metalness: 0.48,
    roughness: 0.32,
    pivotOriginal: [13275.235, -0.150595, 1387.342],
    rotation: (latest) => [0, THREE.MathUtils.degToRad(clamp(latest?.rudder ?? 0, -30, 30)), 0],
  },
  { file: 'AB_Left.stl', color: '#fb923c', emissive: '#ea580c', emissiveIntensity: 0.28, metalness: 0.35, roughness: 0.28 },
  { file: 'AB_Right.stl', color: '#fb923c', emissive: '#ea580c', emissiveIntensity: 0.28, metalness: 0.35, roughness: 0.28 },
];
