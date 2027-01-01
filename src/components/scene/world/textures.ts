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

export function makeGrassTexture() {
  const rng = seededRandom(0x67a55);
  return createCanvasTexture(512, (ctx, size) => {
    const skyShade = ctx.createLinearGradient(0, 0, size, size);
    skyShade.addColorStop(0, '#40592c');
    skyShade.addColorStop(0.45, '#2e4f27');
    skyShade.addColorStop(1, '#1f3d20');
    ctx.fillStyle = skyShade;
    ctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 18000; i += 1) {
      const x = rng() * size;
      const y = rng() * size;
      const g = 70 + Math.floor(rng() * 70);
      const alpha = 0.08 + rng() * 0.16;
      ctx.fillStyle = rng() > 0.82
        ? `rgba(113, 91, 49, ${alpha * 0.55})`
        : `rgba(${35 + rng() * 45}, ${g}, ${30 + rng() * 35}, ${alpha})`;
      ctx.fillRect(x, y, 1 + rng() * 2.2, 1 + rng() * 2.2);
    }

    // Long, low-contrast mowing/farm strips create believable motion parallax
    // without the synthetic wire-grid look.
    for (let row = -size; row < size * 2; row += 34) {
      ctx.save();
      ctx.translate(size / 2, size / 2);
      ctx.rotate(-0.18);
      ctx.fillStyle = 'rgba(178, 196, 112, 0.045)';
      ctx.fillRect(-size, row - size / 2, size * 2, 9);
      ctx.fillStyle = 'rgba(7, 25, 10, 0.05)';
      ctx.fillRect(-size, row - size / 2 + 17, size * 2, 6);
      ctx.restore();
    }

    // Occasional dry soil blotches break the flat green carpet.
    for (let i = 0; i < 42; i += 1) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 12 + rng() * 36;
      const grd = ctx.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, `rgba(122, 97, 54, ${0.07 + rng() * 0.08})`);
      grd.addColorStop(1, 'rgba(122, 97, 54, 0)');
      ctx.fillStyle = grd;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [42, 42]);
}

export function makeAsphaltTexture() {
  const rng = seededRandom(0xa55a17);
  return createCanvasTexture(512, (ctx, size) => {
    ctx.fillStyle = '#17191c';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 22000; i += 1) {
      const v = 22 + Math.floor(rng() * 42);
      const a = 0.12 + rng() * 0.2;
      ctx.fillStyle = `rgba(${v}, ${v + 1}, ${v + 3}, ${a})`;
      ctx.fillRect(rng() * size, rng() * size, 1 + rng() * 2, 1 + rng() * 2);
    }
    for (let i = 0; i < 65; i += 1) {
      ctx.strokeStyle = `rgba(5, 6, 7, ${0.08 + rng() * 0.16})`;
      ctx.lineWidth = 1 + rng() * 3;
      ctx.beginPath();
      const y = rng() * size;
      ctx.moveTo(rng() * size * 0.25, y);
      ctx.bezierCurveTo(size * 0.35, y + rng() * 18 - 9, size * 0.65, y + rng() * 24 - 12, size, y + rng() * 28 - 14);
      ctx.stroke();
    }
    // Subtle tire rubber in the center third of the runway.
    const rubber = ctx.createLinearGradient(0, 0, size, 0);
    rubber.addColorStop(0, 'rgba(0,0,0,0)');
    rubber.addColorStop(0.42, 'rgba(0,0,0,0.22)');
    rubber.addColorStop(0.58, 'rgba(0,0,0,0.22)');
    rubber.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rubber;
    ctx.fillRect(0, 0, size, size);
  }, [4, 54]);
}
