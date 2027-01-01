import * as THREE from 'three';

export function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

function createCanvasTexture(
  size: number,
  paint: (ctx: CanvasRenderingContext2D, size: number) => void,
  repeat: [number, number],
) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  paint(ctx, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat[0], repeat[1]);
  texture.anisotropy = 4;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Soft round glow for lights, white; the material gives the colour. */
export function makeGlowTexture() {
  return createCanvasTexture(64, (ctx, size) => {
    const half = size / 2;
    const gradient = ctx.createRadialGradient(half, half, 0, half, half, half);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.18, 'rgba(255,255,255,0.55)');
    gradient.addColorStop(0.5, 'rgba(255,255,255,0.12)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
  }, [1, 1]);
}

/** Runway designator, read from the approach side. */
export function makeRunwayNumberTexture(text: string) {
  return createCanvasTexture(128, (ctx, size) => {
    ctx.fillStyle = '#e8edf6';
    ctx.font = `bold ${size * 0.8}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, size / 2, size / 2);
  }, [1, 1]);
}

/** Blur of a turning two-blade propeller. */
export function makePropellerTexture() {
  return createCanvasTexture(256, (ctx, size) => {
    const half = size / 2;
    const gradient = ctx.createRadialGradient(half, half, half * 0.12, half, half, half);
    gradient.addColorStop(0, 'rgba(30,34,44,0.75)');
    gradient.addColorStop(0.55, 'rgba(40,44,54,0.42)');
    gradient.addColorStop(0.9, 'rgba(60,64,74,0.3)');
    gradient.addColorStop(0.94, 'rgba(244,120,50,0.55)');
    gradient.addColorStop(1, 'rgba(244,120,50,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
  }, [1, 1]);
}

/** Thin vapour that fades toward its end. */
export function makeTrailTexture() {
  return createCanvasTexture(128, (ctx, size) => {
    const pixels = ctx.createImageData(size, size);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const across = Math.sin(Math.PI * (x + 0.5) / size) ** 2;
        pixels.data.set([255, 255, 255, 255 * across * (1 - y / size) ** 1.6], 4 * (y * size + x));
      }
    }
    ctx.putImageData(pixels, 0, 0);
  }, [1, 1]);
}
