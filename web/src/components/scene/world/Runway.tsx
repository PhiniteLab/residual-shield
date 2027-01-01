import { memo, useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { METRES_TO_SCENE as S } from '../constants';
import { addAir, airMaterial } from './air';
import { useDetails } from './materials';
import { makeRunwayNumberTexture } from './textures';
import { useWorld } from './worldData';

const range = (count: number) => Array.from({ length: count }, (_, index) => index);

/** Flat rectangle on the ground, in metres: middle as (north, east), size along north and east. */
type Slab = { north: number; east: number; length: number; width: number };

function slabs(list: Slab[], height: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  for (const { north, east, length, width } of list) {
    const corner = (n: number, e: number) => {
      positions.push(-(east + e * width / 2) * S, height, (north + n * length / 2) * S);
      uvs.push((east + e * width / 2) / 24, (north + n * length / 2) / 24);
    };
    for (const [n, e] of [[-1, -1], [-1, 1], [1, 1], [-1, -1], [1, 1], [1, -1]]) corner(n, e);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}

/** Markings of a runway between two ends. */
function layOut({ n0, n1, width }: { n0: number; n1: number; width: number }) {
  const length = n1 - n0;
  const ends = [[n0, 1], [n1, -1]];
  const stripes = Math.floor((length - 240) / 60);
  const white: Slab[] = [
    ...[-1, 1].map(side => ({ north: (n0 + n1) / 2, east: side * (width / 2 - 1.2), length: length - 12, width: 0.9 })),
    ...range(stripes).map(index => ({ north: n0 + 120 + (index + 0.5) * (length - 240) / stripes, east: 0, length: 36, width: 0.9 })),
    ...ends.flatMap(([end, inward]) => range(12).map(index => ({ north: end + inward * 26, east: (index - 5.5) * (width - 9) / 12, length: 40, width: 1.8 }))),
    ...ends.flatMap(([end, inward]) => [-9, 9].map(east => ({ north: end + inward * 320, east, length: 45, width: 6 }))),
  ];
  return white;
}

/** Sharp surface and markings over the runway in the photo, at the same place; the numbers are those of the real one. */
export const Runway = memo(function Runway() {
  const { runway } = useWorld();
  return runway ? <RunwaySurface n0={runway.n0} n1={runway.n1} width={runway.width} /> : null;
});

function RunwaySurface({ n0, n1, width }: { n0: number; n1: number; width: number }) {
  const details = useDetails();
  const parts = useMemo(() => {
    const asphalt = airMaterial({ map: details['asphalt-color'], normalMap: details['asphalt-normal'], normalScale: new THREE.Vector2(0.5, 0.5), color: new THREE.Color(1.42, 1.2, 0.9), roughness: 0.92, transparent: true });
    asphalt.onBeforeCompile = (shader) => {
      addAir(shader);
      // The surface runs out softly into the runway of the photo.
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        diffuseColor.a = 0.9 * (1.0 - smoothstep(${(width / 2 - 2.5).toFixed(1)}, ${(width / 2).toFixed(1)}, abs(vMapUv.x * 24.0)));`);
    };
    return {
      asphalt: {
        geometry: slabs([{ north: (n0 + n1) / 2, east: 0, length: n1 - n0, width }], 0.03),
        material: asphalt,
      },
      white: { geometry: slabs(layOut({ n0, n1, width }), 0.045), material: airMaterial({ map: details['asphalt-color'], color: new THREE.Color(4.2, 3.9, 3.5), roughness: 0.8 }) },
    };
  }, [details, n0, n1, width]);
  const numbers = useMemo(() => ['33', '15'].map(text => airMaterial({ map: makeRunwayNumberTexture(text), transparent: true, depthWrite: false, roughness: 0.8 })), []);
  useEffect(() => () => Object.values(parts).forEach(({ geometry, material }) => { geometry.dispose(); material.dispose(); }), [parts]);
  useEffect(() => () => numbers.forEach((material) => { material.map?.dispose(); material.dispose(); }), [numbers]);
  return (
    <group>
      <mesh geometry={parts.asphalt.geometry} material={parts.asphalt.material} receiveShadow />
      <mesh geometry={parts.white.geometry} material={parts.white.material} receiveShadow />
      {numbers.map((material, end) => (
        <mesh key={material.uuid} material={material} rotation={[-Math.PI / 2, 0, end ? 0 : Math.PI]} position={[0, 0.045, (end ? n1 - 64 : n0 + 64) * S]} receiveShadow>
          <planeGeometry args={[16 * S, 20 * S]} />
        </mesh>
      ))}
    </group>
  );
}
