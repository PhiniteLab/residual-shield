import { useFrame } from '@react-three/fiber';
import { type ReactNode, Suspense, useRef } from 'react';
import * as THREE from 'three';
import { placeWorld } from '../coordinates';
import { viewPose } from '../viewPose';
import { Runway } from './Runway';
import { Structures } from './Structures';
import { Terrain } from './Terrain';
import { Water } from './Water';
import { useWorldStatus } from './files';
import { WorldPart } from './WorldStatus';

/** Everything that is fixed to the ground, including the flight paths passed as children. */
export function FlightSimWorld({ children }: { children: ReactNode }) {
  const groupRef = useRef<THREE.Group>(null);
  useFrame(() => {
    if (groupRef.current) placeWorld(groupRef.current, viewPose.north, viewPose.east, viewPose.altitude, viewPose.yaw);
  });
  return (
    <group ref={groupRef}>
      <WorldPart name="land"><Suspense fallback={null}><Terrain /></Suspense></WorldPart>
      <WorldPart name="runway surface"><Suspense fallback={null}><Runway /></Suspense></WorldPart>
      <WorldPart name="lake"><Suspense fallback={null}><Water /></Suspense></WorldPart>
      <WorldPart name="buildings"><Suspense fallback={null}><Structures /></Suspense></WorldPart>
      <PlainGround />
      {children}
    </group>
  );
}

/** Bare desert, in case no photo of the land is there when the flight begins. */
function PlainGround() {
  const needed = useWorldStatus(state => state.started && !state.ready.some(name => ['far', 'mid', 'near'].includes(name)));
  return needed ? (
    <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[4000, 4000]} /><meshStandardMaterial color="#a8683f" roughness={1} /></mesh>
  ) : null;
}
