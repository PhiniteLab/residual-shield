/// <reference lib="webworker" />
// Everything about the land that takes time: reading heights and water masks, and laying out the ground. It runs beside
// the page, so that loading never holds up the picture or the controls.
import { METRES_TO_SCENE } from '../constants';
import type { Bounds, Level } from './worldData';

export type LandTask =
  | { kind: 'lake'; level: Level; folder: string }
  | { kind: 'level'; level: Level; folder: string; tiles: Bounds[]; spacing: number; lakeHeight?: number };
export type TileArrays = { positions: Float32Array<ArrayBuffer>; normals: Float32Array<ArrayBuffer>; ground: Float32Array<ArrayBuffer>; indices: Uint32Array<ArrayBuffer> };
export type LevelArrays = { tiles: TileArrays[]; lake: Uint8Array<ArrayBuffer>; columns: number; rows: number };

async function readPixels(url: string): Promise<ImageData> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const context = new OffscreenCanvas(image.width, image.height).getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Canvas 2D context unavailable');
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, image.width, image.height);
}

async function readHeights({ height: { file, w, h, min, max } }: Level, folder: string) {
  const { data } = await readPixels(folder + file);
  const heights = new Float32Array(w * h);
  for (let i = 0; i < heights.length; i += 1) heights[i] = min + (data[4 * i] * 256 + data[4 * i + 1]) / 65535 * (max - min);
  return heights;
}

const maskOf = (level: Level) => (typeof level.water === 'string' ? level.water : level.water?.file);

/** Height that most cells of the water mask share. */
async function findLake(level: Level, folder: string): Promise<number | undefined> {
  const file = maskOf(level);
  if (!file) return undefined;
  const { w, h } = level.height;
  const [heights, mask] = await Promise.all([readHeights(level, folder), readPixels(folder + file)]);
  const counts = new Map<number, number>();
  for (let row = 0; row < mask.height; row += 1) {
    for (let column = 0; column < mask.width; column += 1) {
      if (mask.data[4 * (row * mask.width + column)] < 128) continue;
      const height = Math.round(10 * heights[Math.round(row / mask.height * (h - 1)) * w + Math.round(column / mask.width * (w - 1))]);
      counts.set(height, (counts.get(height) ?? 0) + 1);
    }
  }
  const [lake] = [...counts].sort((a, b) => b[1] - a[1]);
  return lake ? lake[0] / 10 : undefined;
}

/** Round off the steps of a mask: a blur, whose middle value then follows a smooth shore line. */
function soften(mask: Uint8Array, columns: number, rows: number): Uint8Array<ArrayBuffer> {
  let from = new Float32Array(mask);
  for (let pass = 0; pass < 3; pass += 1) {
    for (const [step, count, lines, jump] of [[1, columns, rows, columns], [columns, rows, columns, 1]]) {
      const to = new Float32Array(from.length);
      for (let line = 0; line < lines; line += 1) {
        for (let i = 0; i < count; i += 1) {
          const at = (offset: number) => from[line * jump + Math.min(Math.max(i + offset, 0), count - 1) * step];
          to[line * jump + i * step] = (at(-1) + at(0) + at(1)) / 3;
        }
      }
      from = to;
    }
  }
  return new Uint8Array(from);
}

type HeightAt = (n: number, e: number) => number;

/** Height between the samples, which lie on the corners of the cells and on the edges of the level. */
function interpolate(heights: Float32Array, level: Level): HeightAt {
  const { w, h } = level.height;
  const perNorth = (h - 1) / (level.n1 - level.n0);
  const perEast = (w - 1) / (level.e1 - level.e0);
  return (n, e) => {
    const r = Math.min(Math.max((level.n1 - n) * perNorth, 0), h - 1.0001);
    const c = Math.min(Math.max((e - level.e0) * perEast, 0), w - 1.0001);
    const [r0, c0] = [Math.floor(r), Math.floor(c)];
    const i = r0 * w + c0;
    const top = heights[i] + (heights[i + 1] - heights[i]) * (c - c0);
    const bottom = heights[i + w] + (heights[i + w + 1] - heights[i + w]) * (c - c0);
    return top + (bottom - top) * (r - r0);
  };
}

/** Ground of one photo tile with a skirt around it, which closes the seams to its neighbours and to the next level. */
function makeTile(heightAt: HeightAt, tile: Bounds, spacing: number): TileArrays {
  const rows = Math.max(2, Math.ceil((tile.n1 - tile.n0) / spacing));
  const columns = Math.max(2, Math.ceil((tile.e1 - tile.e0) / spacing));
  const width = columns + 3;
  const ground = new Float32Array((rows + 3) * width * 3);
  const positions = new Float32Array(ground.length);
  const normals = new Float32Array(ground.length);
  const step = spacing * 0.7;
  for (let row = 0; row < rows + 3; row += 1) {
    const n = tile.n1 - Math.min(Math.max(row - 1, 0), rows) / rows * (tile.n1 - tile.n0);
    for (let column = 0; column < width; column += 1) {
      const skirt = row === 0 || column === 0 || row === rows + 2 || column === width - 1;
      const e = tile.e0 + Math.min(Math.max(column - 1, 0), columns) / columns * (tile.e1 - tile.e0);
      const height = heightAt(n, e) - (skirt ? spacing * 2.5 : 0);
      const toNorth = (heightAt(n + step, e) - heightAt(n - step, e)) / (2 * step);
      const toEast = (heightAt(n, e + step) - heightAt(n, e - step)) / (2 * step);
      const length = Math.hypot(1, toNorth, toEast);
      const i = (row * width + column) * 3;
      ground[i] = n; ground[i + 1] = e; ground[i + 2] = height;
      positions[i] = -e * METRES_TO_SCENE; positions[i + 1] = height * METRES_TO_SCENE; positions[i + 2] = n * METRES_TO_SCENE;
      normals[i] = toEast / length; normals[i + 1] = 1 / length; normals[i + 2] = -toNorth / length;
    }
  }
  const indices = new Uint32Array((rows + 2) * (width - 1) * 6);
  let next = 0;
  for (let row = 0; row < rows + 2; row += 1) {
    for (let column = 0; column < width - 1; column += 1) {
      const a = row * width + column;
      for (const corner of [a, a + width, a + 1, a + 1, a + width, a + width + 1]) { indices[next] = corner; next += 1; }
    }
  }
  return { positions, normals, ground, indices };
}

async function makeLevel({ level, folder, tiles, spacing, lakeHeight }: Extract<LandTask, { kind: 'level' }>): Promise<LevelArrays> {
  const file = maskOf(level);
  const [heights, mask] = await Promise.all([readHeights(level, folder), file ? readPixels(folder + file) : null]);
  const heightAt = interpolate(heights, level);
  // Water that lies at the height of the lake becomes a mirror; rivers deep in a canyon stay part of the photo.
  const [columns, rows] = mask ? [mask.width, mask.height] : [1, 1];
  const lake = new Uint8Array(columns * rows);
  if (mask && lakeHeight !== undefined) {
    for (let i = 0; i < lake.length; i += 1) {
      const value = mask.data[4 * i];
      if (value === 0) continue;
      const n = level.n1 - (Math.floor(i / columns) + 0.5) / rows * (level.n1 - level.n0);
      const e = level.e0 + (i % columns + 0.5) / columns * (level.e1 - level.e0);
      if (Math.abs(heightAt(n, e) - lakeHeight) < 4) lake[i] = value;
    }
  }
  return { tiles: tiles.map(tile => makeTile(heightAt, tile, spacing)), lake: soften(lake, columns, rows), columns, rows };
}

self.onmessage = async ({ data: task }: MessageEvent<LandTask>) => {
  try {
    if (task.kind === 'lake') {
      self.postMessage({ result: await findLake(task.level, task.folder) });
      return;
    }
    const result = await makeLevel(task);
    self.postMessage({ result }, [result.lake.buffer, ...result.tiles.flatMap(tile => [tile.positions.buffer, tile.normals.buffer, tile.ground.buffer, tile.indices.buffer])]);
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
