import { Html } from '@react-three/drei';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { WORLD_SCALE } from '../constants';
import { makeAsphaltTexture } from './textures';

export function Runway() {
  const asphaltTexture = useMemo(() => makeAsphaltTexture(), []);
  useEffect(() => () => asphaltTexture.dispose(), [asphaltTexture]);
  // 2400 m × 50 m asphalt strip aligned with inertial north (scene +z).
  // Standard ICAO runway markings: dashed centerline, threshold piano keys,
  // designator numbers at each end.
  const lengthM = 2400;
  const widthM = 50;
  const L = lengthM * WORLD_SCALE;
  const W = widthM * WORLD_SCALE;
  const stripeCount = 24;
  const thresholdOffsets = [-5.5, -4.5, -3.5, -2.5, -1.5, -0.5, 0.5, 1.5, 2.5, 3.5, 4.5, 5.5];
  return (
    // South threshold sits 200 m behind the world origin so the aircraft
    // spawns just ahead of the displaced threshold and rolls down the runway
    // as pn increases. The asphalt strip extends from z = -200 m to z = +2200 m
    // in NED-north coordinates relative to the world group.
    <group position={[0, 0.02, (L / 2) - 200 * WORLD_SCALE]}>
      {/* Compacted grass/soil shoulder gives the runway a realistic edge
          transition instead of a hard asphalt-to-green seam. */}
      {[-1, 1].map((side) => (
        <mesh key={`shoulder-${side}`} rotation={[-Math.PI / 2, 0, 0]} position={[side * (W / 2 + 7 * WORLD_SCALE), -0.002, 0]} receiveShadow>
          <planeGeometry args={[14 * WORLD_SCALE, L]} />
          <meshStandardMaterial color="#4f5531" roughness={1} metalness={0} />
        </mesh>
      ))}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[W, L]} />
        <meshStandardMaterial map={asphaltTexture} color="#6b7074" roughness={0.92} metalness={0.03} />
      </mesh>
      {/* FAA-style continuous side stripes provide edge contrast against the
          abutting terrain/shoulder. */}
      {[-1, 1].map((side) => (
        <mesh key={`edge-stripe-${side}`} rotation={[-Math.PI / 2, 0, 0]} position={[side * (W / 2 - 1.4 * WORLD_SCALE), 0.013, 0]}>
          <planeGeometry args={[0.9 * WORLD_SCALE, L * 0.96]} />
          <meshBasicMaterial color="#f8fafc" transparent opacity={0.88} />
        </mesh>
      ))}
      {/* Dashed centerline */}
      {Array.from({ length: stripeCount }).map((_, i) => {
        const z = -L / 2 + (i + 0.5) * (L / stripeCount);
        return (
          <mesh key={`cl-${i}`} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, z]}>
            <planeGeometry args={[0.7 * WORLD_SCALE, 30 * WORLD_SCALE]} />
            <meshBasicMaterial color="#f8fafc" />
          </mesh>
        );
      })}
      {/* Aiming point blocks roughly 1000 ft from each threshold. */}
      {[-1, 1].flatMap((end) => [-1, 1].map((side) => (
        <mesh
          key={`aim-${end}-${side}`}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[side * 7.5 * WORLD_SCALE, 0.014, end * (L / 2 - 305 * WORLD_SCALE)]}
        >
          <planeGeometry args={[6 * WORLD_SCALE, 45 * WORLD_SCALE]} />
          <meshBasicMaterial color="#f8fafc" transparent opacity={0.84} />
        </mesh>
      )))}
      {/* Threshold piano keys (south end → RWY 36 numbering) */}
      {thresholdOffsets.map((k) => (
        <mesh
          key={`th-s-${k}`}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[k * 3.4 * WORLD_SCALE, 0.012, -L / 2 + 8 * WORLD_SCALE]}
        >
          <planeGeometry args={[2.2 * WORLD_SCALE, 20 * WORLD_SCALE]} />
          <meshBasicMaterial color="#f1f5f9" />
        </mesh>
      ))}
      {thresholdOffsets.map((k) => (
        <mesh
          key={`th-n-${k}`}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[k * 3.4 * WORLD_SCALE, 0.012, L / 2 - 8 * WORLD_SCALE]}
        >
          <planeGeometry args={[2.2 * WORLD_SCALE, 20 * WORLD_SCALE]} />
          <meshBasicMaterial color="#f1f5f9" />
        </mesh>
      ))}
      <RunwayEdgeLights lengthScene={L} widthScene={W} />
      {/* Runway designator labels (HTML, billboarded onto the asphalt) */}
      <Html
        position={[0, 0.02, -L / 2 + 35 * WORLD_SCALE]}
        rotation={[-Math.PI / 2, 0, 0]}
        transform
        occlude
        sprite={false}
      >
        <div className="select-none font-mono text-[42px] font-black text-slate-200" style={{ letterSpacing: '-2px' }}>36</div>
      </Html>
      <Html
        position={[0, 0.02, L / 2 - 35 * WORLD_SCALE]}
        rotation={[-Math.PI / 2, Math.PI, 0]}
        transform
        occlude
        sprite={false}
      >
        <div className="select-none font-mono text-[42px] font-black text-slate-200" style={{ letterSpacing: '-2px' }}>18</div>
      </Html>
    </group>
  );
}

function RunwayEdgeLights({ lengthScene, widthScene }: { lengthScene: number; widthScene: number }) {
  const lightRef = useRef<THREE.InstancedMesh>(null);
  const matrixDummy = useMemo(() => new THREE.Object3D(), []);
  const lights = useMemo(() => {
    const arr: { x: number; z: number; s: number }[] = [];
    const spacing = 100 * WORLD_SCALE;
    for (let z = -lengthScene / 2 + 60 * WORLD_SCALE; z <= lengthScene / 2 - 60 * WORLD_SCALE; z += spacing) {
      arr.push({ x: -widthScene / 2 - 2.2 * WORLD_SCALE, z, s: 1 });
      arr.push({ x: widthScene / 2 + 2.2 * WORLD_SCALE, z, s: 1 });
    }
    return arr;
  }, [lengthScene, widthScene]);

  useLayoutEffect(() => {
    const mesh = lightRef.current;
    if (!mesh) return;
    lights.forEach((light, index) => {
      matrixDummy.position.set(light.x, 0.055, light.z);
      matrixDummy.scale.setScalar(0.035 * light.s);
      matrixDummy.updateMatrix();
      mesh.setMatrixAt(index, matrixDummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    matrixDummy.scale.setScalar(1);
  }, [lights, matrixDummy]);

  return (
    <instancedMesh ref={lightRef} args={[undefined, undefined, lights.length]}>
      <sphereGeometry args={[1, 8, 6]} />
      <meshBasicMaterial color="#e8f7ff" transparent opacity={0.78} />
    </instancedMesh>
  );
}
