import { useLoader } from '@react-three/fiber';
import { memo, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { METRES_TO_SCENE as S } from '../constants';
import { useQuality } from '../quality';
import { addAir, airMaterial } from './air';
import { PictureLoader } from './files';
import { type PhotoTile, useWorld, worldFile } from './worldData';

// Buildings and trees from survey data. Files: `{ "buildings": [{ "ring": [[n, e], ...], "base": m, "top": m }] }` and
// `{ "trees": [[n, e, height], ...] }`, all in metres of the simulator's frame.

type Building = { ring: [number, number][]; base: number; top: number };

const useJson = <T,>(name: string) => JSON.parse(useLoader(THREE.FileLoader, worldFile(name)) as string) as T;

/** Walls and flat roofs of all buildings on one photo tile; the roof takes its picture from the photo. */
function buildTile(buildings: Building[], tile: PhotoTile) {
  const positions: number[] = [];
  const uvs: number[] = [];
  const walls: number[] = [];
  const add = (n: number, e: number, height: number, wall: number) => {
    positions.push(-e * S, height * S, n * S);
    uvs.push((e - tile.e0) / (tile.e1 - tile.e0), (n - tile.n0) / (tile.n1 - tile.n0));
    walls.push(wall);
  };
  for (const { ring, base, top } of buildings) {
    const outline = ring.map(([n, e]) => new THREE.Vector2(e, n));
    if (THREE.ShapeUtils.isClockWise(outline)) outline.reverse();
    for (const triangle of THREE.ShapeUtils.triangulateShape(outline, [])) for (const corner of triangle) add(outline[corner].y, outline[corner].x, top, 0);
    outline.forEach((a, index) => {
      const b = outline[(index + 1) % outline.length];
      const foot = base - 3;
      const shade = 1 + (Math.abs(Math.sin(a.x * 12.9 + a.y * 78.2)) * 43758 % 1) * 0.5;
      for (const [point, height] of [[a, foot], [b, foot], [b, top], [a, foot], [b, top], [a, top]] as const) add(point.y, point.x, height, shade);
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('wall', new THREE.Float32BufferAttribute(walls, 1));
  geometry.computeVertexNormals();
  return geometry;
}

function BuildingTile({ buildings, tile }: { buildings: Building[]; tile: PhotoTile }) {
  const photo = useLoader(PictureLoader, worldFile(tile.file));
  const geometry = useMemo(() => buildTile(buildings, tile), [buildings, tile]);
  const material = useMemo(() => {
    const plaster = new THREE.MeshStandardMaterial({ map: photo, roughness: 0.9, side: THREE.DoubleSide });
    plaster.onBeforeCompile = (shader) => {
      addAir(shader);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float wall;\nvarying float vWall;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWall = wall;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vWall;')
        .replace('#include <color_fragment>', '#include <color_fragment>\nif (vWall > 0.5) diffuseColor.rgb = mix(vec3(0.56, 0.44, 0.34), vec3(0.66, 0.60, 0.53), fract(vWall * 2.0)) * 0.8;');
    };
    return plaster;
  }, [photo]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);
  return <mesh geometry={geometry} material={material} />;
}

function Buildings({ file }: { file: string }) {
  const { buildings } = useJson<{ buildings: Building[] }>(file);
  const { levels } = useWorld();
  const groups = useMemo(() => {
    const tiles = [...levels].sort((a, b) => (a.n1 - a.n0) * (a.e1 - a.e0) - (b.n1 - b.n0) * (b.e1 - b.e0)).flatMap(level => level.tiles);
    const byTile = new Map<PhotoTile, Building[]>();
    for (const building of buildings) {
      const [n, e] = building.ring[0];
      const tile = tiles.find(({ n0, n1, e0, e1 }) => n > n0 && n < n1 && e > e0 && e < e1);
      if (tile) byTile.set(tile, [...(byTile.get(tile) ?? []), building]);
    }
    return [...byTile];
  }, [buildings, levels]);
  return <>{groups.map(([tile, members]) => <BuildingTile key={tile.file} tile={tile} buildings={members} />)}</>;
}

/** Desert trees and shrubs: a rough crown, darker below, each of its own size and tint. */
function Trees({ file }: { file: string }) {
  const { trees } = useJson<{ trees: [number, number, number, number?][] }>(file);
  const { levels } = useWorld();
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const crown = useMemo(() => {
    const shape = new THREE.IcosahedronGeometry(0.5, 1);
    const points = shape.getAttribute('position');
    for (let i = 0; i < points.count; i += 1) {
      const swell = 0.82 + 0.3 * Math.abs(Math.sin(points.getX(i) * 17 + points.getY(i) * 31 + points.getZ(i) * 23));
      points.setXYZ(i, points.getX(i) * swell, (points.getY(i) * swell + 0.45) * 0.95, points.getZ(i) * swell);
    }
    shape.computeVertexNormals();
    return shape;
  }, []);
  const material = useMemo(() => airMaterial({ roughness: 1, flatShading: true }), []);
  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    trees.forEach(([n, e, height, base = 0], index) => {
      const random = (salt: number) => Math.abs(Math.sin(index * 12.9898 + salt) * 43758.5453) % 1;
      dummy.position.set(-e * S, base * S, n * S);
      dummy.rotation.set(0, random(1) * 6.3, 0);
      const width = height * (0.75 + 0.5 * random(2)) * S;
      dummy.scale.set(width, height * S, width);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
      mesh.setColorAt(index, color.setHSL(0.2 + 0.09 * random(3), 0.22 + 0.14 * random(4), 0.11 + 0.07 * random(5)));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [trees, levels]);
  useEffect(() => () => { crown.dispose(); material.dispose(); }, [crown, material]);
  return <instancedMesh ref={meshRef} args={[crown, material, trees.length]} frustumCulled={false} />;
}

export const Structures = memo(function Structures() {
  const { buildings, trees } = useWorld();
  const light = useQuality() === 'light';
  return (
    <>
      {buildings && <Buildings file={buildings} />}
      {trees && !light && <Trees file={trees} />}
    </>
  );
});
