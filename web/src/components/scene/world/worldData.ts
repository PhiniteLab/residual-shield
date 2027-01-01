import { useLoader } from '@react-three/fiber';
import * as THREE from 'three';
import { type Quality } from '../quality';
import { readFile, useWorldStatus } from './files';
import type { LandTask, LevelArrays } from './land.worker';

// The land around the airfield from survey data: nested levels, each with heights, a water mask and photo tiles.
// Metres in the frame of the simulator: n along the runway, e to its right, height over the runway.

export type Bounds = { n0: number; n1: number; e0: number; e1: number };
export type PhotoTile = Bounds & { file: string };
export type Level = Bounds & {
  name: string;
  height: { file: string; w: number; h: number; min: number; max: number };
  water?: { file: string } | string;
  tiles: PhotoTile[];
};
export type WorldInfo = {
  levels: Level[];
  water_height?: number;
  runway?: { n0: number; n1: number; width: number };
  /** `{ buildings: [{ ring: [[n, e], ...], base, top }] }`, heights over the runway. */
  buildings?: string;
  /** `{ trees: [[n, e, height], ...] }` */
  trees?: string;
  attribution: string;
};
/** A level with the ground of each of its tiles, in the order of `tiles`. */
export type LoadedLevel = Level & { geometries: THREE.BufferGeometry[]; lake: THREE.DataTexture };

export const worldFile = (name: string) => `${import.meta.env.BASE_URL}world/${name}`;

const request = (name: string) => readFile(worldFile(name));

const area = (level: Bounds) => (level.n1 - level.n0) * (level.e1 - level.e0);

/** Levels to load, the widest first. Without a graphics chip the two widest are enough. */
export function levelsFor(levels: Level[], quality: Quality) {
  const ordered = [...levels].sort((a, b) => area(b) - area(a));
  return quality === 'plain' ? ordered.slice(0, 2) : ordered;
}

/** Photo tiles to load: a phone takes those of the second finest level only around the runway and the routes. */
export function tilesFor(level: Level, quality: Quality) {
  return quality === 'light' && level.name === 'near' ? level.tiles.filter(tile => tile.e0 < 420 && tile.e1 > -420) : level.tiles;
}

/** Tiles that must be on the screen before the take-off; the others follow one by one during the flight. */
export const isFirst = (level: Level, tile: Bounds) => level.name !== 'mid' && (level.name !== 'near' || (tile.e0 < 300 && tile.e1 > -700 && tile.n0 < 2500));

/** Run one task beside the page. */
function runBeside<Result>(task: LandTask): Promise<Result> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./land.worker.ts', import.meta.url), { type: 'module' });
    const finish = (settle: () => void) => { worker.terminate(); settle(); };
    worker.onmessage = ({ data }: MessageEvent<{ result: Result; error?: string }>) => finish(() => (data.error ? reject(new Error(data.error)) : resolve(data.result)));
    worker.onerror = event => finish(() => reject(new Error(event.message || 'The worker for the land did not start')));
    worker.postMessage(task);
  });
}

/** Distance between two points of the mesh: small levels are fine, large ones coarse. */
export const spacingOf = (level: Bounds, quality: Quality) => Math.max((level.n1 - level.n0) / ({ high: 420, light: 200, plain: 110 }[quality]), 3.5);

async function readLevel(level: Level, info: WorldInfo, quality: Quality): Promise<LoadedLevel> {
  const tiles = tilesFor(level, quality);
  const { lake, columns, rows, tiles: arrays } = await runBeside<LevelArrays>({
    kind: 'level', level, tiles, folder: new URL(worldFile(''), document.baseURI).href, spacing: spacingOf(level, quality), lakeHeight: info.water_height,
  });
  useWorldStatus.setState(({ read }) => ({ read: read + 2 }));
  const texture = new THREE.DataTexture(lake, columns, rows, THREE.RedFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  const geometries = arrays.map(({ positions, normals, ground, indices }) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute('ground', new THREE.BufferAttribute(ground, 3));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    return geometry;
  });
  return { ...level, tiles, geometries, lake: texture };
}

/** Description of the land; read once. */
let description: Promise<WorldInfo> | null = null;
function readWorld(): Promise<WorldInfo> {
  description ??= (async () => {
    const info = await (await request('world.json')).json() as WorldInfo;
    const widest = [...info.levels].sort((a, b) => (b.n1 - b.n0) - (a.n1 - a.n0))[0];
    useWorldStatus.setState({ credit: info.attribution });
    return { ...info, water_height: info.water_height ?? await runBeside<number | undefined>({ kind: 'lake', level: widest, folder: new URL(worldFile(''), document.baseURI).href }) };
  })();
  description.catch(() => { description = null; });
  return description;
}

class WorldLoader extends THREE.Loader<WorldInfo> {
  override load(_url: string, onLoad: (info: WorldInfo) => void, _onProgress?: unknown, onError?: (error: unknown) => void) {
    readWorld().then(onLoad).catch(reason => onError?.(reason));
  }
}

export const useWorld = () => useLoader(WorldLoader, 'world');

/** The address is `<level>@<quality>`; loading happens once for each, outside React. */
class LevelLoader extends THREE.Loader<LoadedLevel> {
  override load(address: string, onLoad: (level: LoadedLevel) => void, _onProgress?: unknown, onError?: (error: unknown) => void) {
    const [name, quality] = address.split('@') as [string, Quality];
    readWorld()
      .then(info => readLevel(info.levels.find(level => level.name === name)!, info, quality))
      .then(onLoad).catch(reason => onError?.(reason));
  }
}

export const useLevel = (name: string, quality: Quality) => useLoader(LevelLoader, `${name}@${quality}`);
