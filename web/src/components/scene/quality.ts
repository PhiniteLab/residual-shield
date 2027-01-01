import { createContext, useContext } from 'react';
import * as THREE from 'three';

/** `high`: mirrored water, detailed ground, light bloom. `light`: for phones and weak graphics chips. `plain`: without a
 * graphics chip. */
export type Quality = 'high' | 'light' | 'plain';

export const QualityContext = createContext<Quality>('high');
export const useQuality = () => useContext(QualityContext);

/** Best guess before the first frame; `?quality=high` or `?quality=light` in the address overrules it. */
export function initialQuality(): Quality {
  const asked = new URLSearchParams(window.location.search).get('quality');
  if (asked === 'high' || asked === 'light') return asked;
  return window.matchMedia('(pointer: coarse)').matches || Math.min(window.innerWidth, window.innerHeight) < 500 ? 'light' : 'high';
}

export function rendersInSoftware(renderer: THREE.WebGLRenderer) {
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return info !== null && /swiftshader|llvmpipe|software/i.test(String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)));
}
