import { useLoader, useThree } from '@react-three/fiber';
import { useMemo } from 'react';
import * as THREE from 'three';
import { useQuality } from '../quality';
import { PictureLoader } from './files';

// Sky and close-up materials from scripts/make_scenery.py.

const file = (name: string) => `${import.meta.env.BASE_URL}scenery/${name}.webp`;

/** Prepare a texture once; a later change would upload it to the graphics card again. */
function prepare(texture: THREE.Texture, settings: Partial<Pick<THREE.Texture, 'colorSpace' | 'wrapS' | 'wrapT' | 'anisotropy'>>) {
  if (texture.userData.prepared) return texture;
  Object.assign(texture, settings);
  texture.userData.prepared = true;
  texture.needsUpdate = true;
  return texture;
}

export function useSkyTexture() {
  const texture = useLoader(PictureLoader, file(useQuality() === 'high' ? 'sky' : 'sky-small'));
  return prepare(texture, { wrapS: THREE.RepeatWrapping });
}

const DETAILS = ['ground-color', 'asphalt-color', 'asphalt-normal', 'cliff-color'] as const;
export type Details = Record<typeof DETAILS[number], THREE.Texture>;

export function useDetails(): Details {
  const textures = useLoader(PictureLoader, DETAILS.map(file));
  const anisotropy = useThree(state => Math.min(state.gl.capabilities.getMaxAnisotropy(), 8));
  return useMemo(() => Object.fromEntries(DETAILS.map((name, index) => [name, prepare(textures[index], {
    colorSpace: name.endsWith('-color') ? THREE.SRGBColorSpace : THREE.NoColorSpace,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
    anisotropy,
  })])) as Details, [textures, anisotropy]);
}
