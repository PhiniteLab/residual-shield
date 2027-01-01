import { useFrame } from '@react-three/fiber';
import { type ReactNode, useRef } from 'react';
import * as THREE from 'three';
import { clamp } from '../../../simulation/aero/flightVisualizationModel';
import { TelemetryPoint } from '../../../simulation/contracts/telemetryTypes';
import { headingErrorDegrees } from '../../../simulation/math/angles';
import { viewPose } from '../viewPose';

/** Pitch and roll that fight mode adds for show, in degrees; the simulated aircraft does not fly them. */
function fightModeShow(latest: TelemetryPoint, time: number): { pitch: number; roll: number } {
  const headingError = headingErrorDegrees(latest.yawAngle, latest.targetHeading ?? latest.yawAngle);
  const turnDemand = clamp(headingError / 42, -1, 1);
  const verticalDemand = clamp(((latest.targetAltitude ?? latest.altitude) - latest.altitude) / 90, -1, 1);
  const invertedExtension = Math.sign(turnDemand) * 28 * Math.max(0, Math.abs(turnDemand) - 0.62) / 0.38;
  return {
    pitch: verticalDemand * 14 + 3.2 * Math.sin(time * 0.48) + 2.5 * Math.abs(turnDemand),
    roll: clamp(headingError * 2.45, -118, 118) + invertedExtension,
  };
}

/** Gives the aircraft its pitch and roll; heading is a rotation of the world (see `placeWorld`). */
export function AircraftVisualAttitude({ latest, children }: { latest?: TelemetryPoint; children: ReactNode }) {
  const groupRef = useRef<THREE.Group>(null);
  const showRef = useRef({ time: 0, blend: 0, pitch: 0, roll: 0 });

  useFrame((_, delta) => {
    const show = showRef.current;
    show.time += delta;
    const inFightMode = latest?.trajectoryProfile === 'fight_mode';
    show.blend = THREE.MathUtils.lerp(show.blend, inFightMode ? clamp((latest.altitude - 70) / 135, 0, 1) : 0, 1 - Math.exp(-delta * 1.45));
    const target = latest && inFightMode ? fightModeShow(latest, show.time) : { pitch: 0, roll: 0 };
    const share = 1 - Math.exp(-delta * 4.2);
    show.pitch = THREE.MathUtils.lerp(show.pitch, show.blend * target.pitch, share);
    show.roll = THREE.MathUtils.lerp(show.roll, show.blend * target.roll, share);
    groupRef.current?.rotation.set(
      -THREE.MathUtils.degToRad(viewPose.pitch + show.pitch),
      0,
      THREE.MathUtils.degToRad(viewPose.roll + show.roll),
    );
  });

  return <group ref={groupRef}>{children}</group>;
}
