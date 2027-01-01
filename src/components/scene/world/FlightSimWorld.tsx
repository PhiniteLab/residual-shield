import { useFrame } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useSimulationStore } from '../../../state/simulationStore';
import { clamp } from '../../../simulation/aero/flightVisualizationModel';
import { TelemetryPoint } from '../../../simulation/contracts/telemetryTypes';
import { MISSION_AREA_SIZE_M } from '../../../simulation/missionArea';
import { SPEED_DECK_RANGE_M, SPEED_DECK_SPACING_M, SPEED_DECK_VISUAL_GAIN, WORLD_SCALE } from '../constants';
import { poseFromTelemetry, smoothPoseTowards, worldFromPose, type SmoothedFlightPose } from '../coordinates';
import { Runway } from './Runway';
import { DistantCloudLayer, DistantTreeLine, TerrainPatches } from './Scenery';
import { makeGrassTexture } from './textures';

// ============================================================================
// Flight-simulator world: sky, ground, runway, distance markers
// ============================================================================

export function FlightSimWorld({ latest }: { latest?: TelemetryPoint }) {
  const groupRef = useRef<THREE.Group>(null);
  const poseRef = useRef<SmoothedFlightPose>(poseFromTelemetry(latest));
  const targetPosition = useMemo(() => new THREE.Vector3(), []);
  const targetEuler = useMemo(() => new THREE.Euler(0, 0, 0, 'XYZ'), []);
  const targetQuaternion = useMemo(() => new THREE.Quaternion(), []);

  useFrame((_, delta) => {
    const group = groupRef.current;
    if (!group) return;
    const targetPose = poseFromTelemetry(latest);
    if (!latest || useSimulationStore.getState().experiment.time <= 0.12) {
      poseRef.current = targetPose;
    } else {
      smoothPoseTowards(poseRef.current, targetPose, delta, latest.trajectoryProfile === 'fight_mode' ? 5.2 : 6.4);
    }
    const { position, rotation } = worldFromPose(poseRef.current);
    targetPosition.set(position[0], position[1], position[2]);
    targetEuler.set(rotation[0], rotation[1], rotation[2], 'XYZ');
    targetQuaternion.setFromEuler(targetEuler);

    group.position.copy(targetPosition);
    group.quaternion.copy(targetQuaternion);
  });

  return (
    <group ref={groupRef}>
      <Ground />
      <HighSpeedGroundDeck latest={latest} />
      <Runway />
      <DistanceMarkers />
      <TerrainPatches />
      <DistantTreeLine />
      <DistantCloudLayer />
    </group>
  );
}

function Ground() {
  const grassTexture = useMemo(() => makeGrassTexture(), []);
  useEffect(() => () => grassTexture.dispose(), [grassTexture]);

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
        <planeGeometry args={[250000 * WORLD_SCALE, 250000 * WORLD_SCALE, 1, 1]} />
        <meshStandardMaterial map={grassTexture} roughness={0.98} metalness={0} color="#9fb17c" />
      </mesh>
    </group>
  );
}

function HighSpeedGroundDeck({ latest }: { latest?: TelemetryPoint }) {
  const groupRef = useRef<THREE.Group>(null);
  const majorStripeRef = useRef<THREE.InstancedMesh>(null);
  const minorStripeRef = useRef<THREE.InstancedMesh>(null);
  const matrixDummy = useMemo(() => new THREE.Object3D(), []);
  const airspeed = clamp(latest?.airspeed ?? latest?.targetAirspeed ?? 200, 0, 220);
  const spacing = SPEED_DECK_SPACING_M * WORLD_SCALE;
  const range = SPEED_DECK_RANGE_M * WORLD_SCALE;
  const visualSpeed = Math.max(airspeed, 8) * WORLD_SCALE * SPEED_DECK_VISUAL_GAIN;
  const stripes = useMemo(() => {
    const arr: number[] = [];
    for (let z = -range * 0.45; z <= range * 0.55; z += spacing) arr.push(z);
    return arr;
  }, [range, spacing]);
  const majorStripes = useMemo(() => stripes.filter((_, index) => index % 4 === 0), [stripes]);
  const minorStripes = useMemo(() => stripes.filter((_, index) => index % 4 !== 0), [stripes]);

  useLayoutEffect(() => {
    const setInstances = (
      mesh: THREE.InstancedMesh | null,
      positions: number[],
      x: number,
      y: number,
      rotZ: number,
      scaleX = 1,
    ) => {
      if (!mesh) return;
      positions.forEach((z, index) => {
        matrixDummy.position.set(x, y, z);
        matrixDummy.rotation.set(-Math.PI / 2, 0, rotZ);
        matrixDummy.scale.set(scaleX, 1, 1);
        matrixDummy.updateMatrix();
        mesh.setMatrixAt(index, matrixDummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      matrixDummy.scale.set(1, 1, 1);
    };

    setInstances(majorStripeRef.current, majorStripes, 0, 0.032, -0.08, 1.18);
    setInstances(minorStripeRef.current, minorStripes, 0, 0.033, 0.05, 0.92);
  }, [majorStripes, matrixDummy, minorStripes, stripes]);

  useFrame((_, delta) => {
    const group = groupRef.current;
    if (!group) return;
    group.position.z -= visualSpeed * delta;
    if (group.position.z <= -spacing) group.position.z += spacing;
  });

  return (
    <group ref={groupRef}>
      <instancedMesh ref={majorStripeRef} args={[undefined, undefined, majorStripes.length]}>
        <planeGeometry args={[2200 * WORLD_SCALE, 44 * WORLD_SCALE]} />
        <meshBasicMaterial color="#2f5128" transparent opacity={0.20} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={minorStripeRef} args={[undefined, undefined, minorStripes.length]}>
        <planeGeometry args={[1600 * WORLD_SCALE, 22 * WORLD_SCALE]} />
        <meshBasicMaterial color="#8a7c48" transparent opacity={0.13} depthWrite={false} />
      </instancedMesh>
    </group>
  );
}

function DistanceMarkers() {
  // Pole pairs every 500 m along the runway / mission-area axis give parallax cues while
  // airborne. They stop the cockpit view from feeling “floaty”. Range is
  // chosen so markers extend behind the threshold (negative n) and well past
  // the far end of the runway.
  const positions = useMemo(() => {
    const arr: number[] = [];
    for (let n = -500; n <= MISSION_AREA_SIZE_M; n += 500) arr.push(n);
    return arr;
  }, []);
  const halfWidth = 5200 * WORLD_SCALE;
  return (
    <group>
      {positions.map((n) => (
        <group key={`m-${n}`}>
          <mesh position={[-halfWidth, 1.6 * WORLD_SCALE, n * WORLD_SCALE]} castShadow>
            <cylinderGeometry args={[0.04, 0.04, 3.2 * WORLD_SCALE, 6]} />
            <meshStandardMaterial color="#b0bec5" />
          </mesh>
          <mesh position={[halfWidth, 1.6 * WORLD_SCALE, n * WORLD_SCALE]} castShadow>
            <cylinderGeometry args={[0.04, 0.04, 3.2 * WORLD_SCALE, 6]} />
            <meshStandardMaterial color="#b0bec5" />
          </mesh>
        </group>
      ))}
    </group>
  );
}
