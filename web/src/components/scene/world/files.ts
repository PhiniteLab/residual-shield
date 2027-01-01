import * as THREE from 'three';
import { create } from 'zustand';

/** How far the surroundings are: files read, land levels on the screen, `turn` for the next tile to
 * show, and whether the flight may begin. */
export const useWorldStatus = create<{
  expected: number; read: number; ready: string[]; credit: string; note: string; compiled: boolean; started: boolean; turn: number;
  markReady: (name: string) => void;
}>(set => ({
  expected: 0,
  read: 0,
  ready: [],
  credit: '',
  note: '',
  compiled: false,
  started: false,
  turn: 0,
  markReady: name => set(state => (state.ready.includes(name) ? state : { ready: [...state.ready, name] })),
}));

/** Read a file of the surroundings and count it. */
export async function readFile(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  const content = await response.blob();
  useWorldStatus.setState(({ read }) => ({ read: read + 1 }));
  return new Response(content);
}

/** Pictures, decoded outside the main thread so that the page stays responsive. */
export class PictureLoader extends THREE.Loader<THREE.Texture> {
  override load(url: string, onLoad: (texture: THREE.Texture) => void, _onProgress?: unknown, onError?: (error: unknown) => void) {
    readFile(url).then(response => response.blob())
      .then(blob => createImageBitmap(blob, { imageOrientation: 'flipY', colorSpaceConversion: 'none', premultiplyAlpha: 'none' }))
      .then((picture) => {
        const texture = new THREE.Texture(picture);
        texture.flipY = false;
        onLoad(texture);
      })
      .catch(reason => onError?.(reason));
  }
}
