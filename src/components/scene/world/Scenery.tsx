import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { MISSION_AREA_SIZE_M } from '../../../simulation/missionArea';
import { ALTITUDE_VISUAL_SCALE, WORLD_SCALE } from '../constants';
import { seededRandom } from './textures';

export function TerrainPatches() {
  const dryPatchRef = useRef<THREE.InstancedMesh>(null);
  const darkPatchRef = useRef<THREE.InstancedMesh>(null);
  const soilPatchRef = useRef<THREE.InstancedMesh>(null);
  const matrixDummy = useMemo(() => new THREE.Object3D(), []);
  const patchSets = useMemo(() => {
    const rng = seededRandom(0x5ce7a11);
    const makeSet = (count: number, minSize: number, maxSize: number) => Array.from({ length: count }, () => {
      let x = (rng() - 0.5) * MISSION_AREA_SIZE_M * WORLD_SCALE;
      const z = (-800 + rng() * (MISSION_AREA_SIZE_M + 1600)) * WORLD_SCALE;
      if (Math.abs(x) < 45 * WORLD_SCALE && z > -260 * WORLD_SCALE && z < 2350 * WORLD_SCALE) {
        x += Math.sign(x || 1) * (80 + rng() * 240) * WORLD_SCALE;
      }
      return {
        x,
        z,
        sx: (minSize + rng() * (maxSize - minSize)) * WORLD_SCALE,
        sz: (minSize + rng() * (maxSize - minSize)) * WORLD_SCALE,
        rot: rng() * Math.PI,
      };
    });
    return {
      dry: makeSet(140, 50, 260),
      dark: makeSet(120, 42, 210),
      soil: makeSet(70, 24, 130),
    };
  }, []);

  useLayoutEffect(() => {
    const setPatchInstances = (
      mesh: THREE.InstancedMesh | null,
      patches: { x: number; z: number; sx: number; sz: number; rot: number }[],
    ) => {
      if (!mesh) return;
      patches.forEach((patch, index) => {
        matrixDummy.position.set(patch.x, 0.011, patch.z);
        matrixDummy.rotation.set(-Math.PI / 2, 0, patch.rot);
        matrixDummy.scale.set(patch.sx, patch.sz, 1);
        matrixDummy.updateMatrix();
        mesh.setMatrixAt(index, matrixDummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      matrixDummy.scale.set(1, 1, 1);
    };
    setPatchInstances(dryPatchRef.current, patchSets.dry);
    setPatchInstances(darkPatchRef.current, patchSets.dark);
    setPatchInstances(soilPatchRef.current, patchSets.soil);
  }, [matrixDummy, patchSets]);

  return (
    <group>
      <instancedMesh ref={dryPatchRef} args={[undefined, undefined, patchSets.dry.length]}>
        <circleGeometry args={[1, 18]} />
        <meshBasicMaterial color="#8f8a52" transparent opacity={0.18} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={darkPatchRef} args={[undefined, undefined, patchSets.dark.length]}>
        <circleGeometry args={[1, 18]} />
        <meshBasicMaterial color="#18331a" transparent opacity={0.20} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={soilPatchRef} args={[undefined, undefined, patchSets.soil.length]}>
        <circleGeometry args={[1, 16]} />
        <meshBasicMaterial color="#6f5230" transparent opacity={0.24} depthWrite={false} />
      </instancedMesh>
    </group>
  );
}

export function DistantTreeLine() {
  const treeRef = useRef<THREE.InstancedMesh>(null);
  const matrixDummy = useMemo(() => new THREE.Object3D(), []);
  const trees = useMemo(() => {
    const rng = seededRandom(0x7eecafe);
    return Array.from({ length: 120 }, (_, index) => {
      const side = index < 60 ? -1 : 1;
      return {
        x: side * (5200 + rng() * 420) * WORLD_SCALE,
        z: (-500 + rng() * (MISSION_AREA_SIZE_M + 1200)) * WORLD_SCALE,
        h: (9 + rng() * 15) * WORLD_SCALE,
        r: (3.5 + rng() * 5.5) * WORLD_SCALE,
      };
    });
  }, []);

  useLayoutEffect(() => {
    const mesh = treeRef.current;
    if (!mesh) return;
    trees.forEach((tree, index) => {
      matrixDummy.position.set(tree.x, tree.h * 0.42, tree.z);
      matrixDummy.rotation.set(0, index * 0.37, 0);
      matrixDummy.scale.set(tree.r, tree.h, tree.r);
      matrixDummy.updateMatrix();
      mesh.setMatrixAt(index, matrixDummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    matrixDummy.scale.set(1, 1, 1);
  }, [matrixDummy, trees]);

  return (
    <instancedMesh ref={treeRef} args={[undefined, undefined, trees.length]}>
      <coneGeometry args={[1, 1, 5]} />
      <meshStandardMaterial color="#18311c" roughness={1} metalness={0} />
    </instancedMesh>
  );
}

export function DistantCloudLayer() {
  const cloudRef = useRef<THREE.InstancedMesh>(null);
  const matrixDummy = useMemo(() => new THREE.Object3D(), []);
  const clouds = useMemo(() => {
    const rng = seededRandom(0xc10d5);
    return Array.from({ length: 42 }, () => ({
      x: (rng() - 0.5) * 11000 * WORLD_SCALE,
      y: (360 + rng() * 620) * ALTITUDE_VISUAL_SCALE,
      z: (-1200 + rng() * (MISSION_AREA_SIZE_M + 4200)) * WORLD_SCALE,
      sx: (120 + rng() * 320) * WORLD_SCALE,
      sy: (22 + rng() * 72) * WORLD_SCALE,
      rot: (rng() - 0.5) * 0.28,
    }));
  }, []);

  useLayoutEffect(() => {
    const mesh = cloudRef.current;
    if (!mesh) return;
    clouds.forEach((cloud, index) => {
      matrixDummy.position.set(cloud.x, cloud.y, cloud.z);
      matrixDummy.rotation.set(-0.12, 0, cloud.rot);
      matrixDummy.scale.set(cloud.sx, cloud.sy, 1);
      matrixDummy.updateMatrix();
      mesh.setMatrixAt(index, matrixDummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    matrixDummy.scale.set(1, 1, 1);
  }, [clouds, matrixDummy]);

  return (
    <instancedMesh ref={cloudRef} args={[undefined, undefined, clouds.length]} frustumCulled={false}>
      <circleGeometry args={[1, 28]} />
      <meshBasicMaterial color="#f8fbff" transparent opacity={0.34} depthWrite={false} />
    </instancedMesh>
  );
}
