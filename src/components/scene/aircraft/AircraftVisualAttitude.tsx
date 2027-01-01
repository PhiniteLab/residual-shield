import { useFrame } from '@react-three/fiber';
import { type ReactNode, useRef } from 'react';
import * as THREE from 'three';
import { clamp } from '../../../simulation/aero/flightVisualizationModel';
import { TelemetryPoint } from '../../../simulation/contracts/telemetryTypes';
import { headingErrorDegrees } from '../../../simulation/math/angles';

function aircraftVisualTargetRotation(latest: TelemetryPoint | undefined, visualPhase: number, fightBlend: number) {
  // Only pitch (X) and roll (Z) are applied to the aircraft mesh — yaw is
  // expressed as a counter-rotation of the world (see worldFromBody) so the
  // chase camera, fixed in scene space, always sees the aircraft from the
  // same relative angle. This is the cockpit-out-the-window convention used
  // by every commercial flight simulator (X-Plane, FlightGear, MSFS). Three.js
  // uses a right-handed Y-up scene: with body +x mapped to scene +z and body
  // +z/down mapped to scene -y, positive aerospace pitch/roll must be negated
  // to make pitch-up lift the nose and positive roll lower the right wing.
  const pitch = latest?.pitchAngle ?? 0;
  const flightPath = latest?.flightPathAngle ?? pitch;
  // The source MAV model uses a negative high-speed trim pitch/AoA convention;
  // rendering that literally makes the Gripen look like it is diving while
  // altitude-hold is level. For the visual shell, never draw the nose below the
  // actual flight-path angle. This is visual-only; backend dynamics remain
  // untouched.
  const headingError = headingErrorDegrees(latest?.yawAngle ?? 0, latest?.targetHeading ?? latest?.yawAngle ?? 0);
  const turnDemand = clamp(headingError / 42, -1, 1);
  const verticalDemand = clamp(((latest?.targetAltitude ?? latest?.altitude ?? 0) - (latest?.altitude ?? 0)) / 90, -1, 1);
  const baseBank = clamp(headingError * 2.45, -118, 118);
  const invertedExtension = Math.sign(turnDemand) * 28 * Math.max(0, Math.abs(turnDemand) - 0.62) / 0.38;
  const fightPitchBoost = fightBlend * (verticalDemand * 14 + 3.2 * Math.sin(visualPhase * 0.48) + 2.5 * Math.abs(turnDemand));
  const fightRollBoost = fightBlend * (baseBank + invertedExtension);
  const visualPitch = Math.max(pitch, flightPath) + fightPitchBoost;
  return [
    -THREE.MathUtils.degToRad(visualPitch),
    0,
    -THREE.MathUtils.degToRad((latest?.rollAngle ?? 0) + fightRollBoost),
  ] as [number, number, number];
}

export function AircraftVisualAttitude({ latest, children }: { latest?: TelemetryPoint; children: ReactNode }) {
  const groupRef = useRef<THREE.Group>(null);
  const visualPhaseRef = useRef(0);
  const fightBlendRef = useRef(0);
  const targetEulerRef = useRef(new THREE.Euler(0, 0, 0, 'XYZ'));
  const targetQuaternionRef = useRef(new THREE.Quaternion());

  useFrame((_, delta) => {
    const group = groupRef.current;
    if (!group) return;
    visualPhaseRef.current += delta;
    const fightTarget = latest?.trajectoryProfile === 'fight_mode'
      ? clamp(((latest?.altitude ?? 0) - 70) / 135, 0, 1)
      : 0;
    fightBlendRef.current = THREE.MathUtils.lerp(
      fightBlendRef.current,
      fightTarget,
      1 - Math.exp(-delta * 1.45),
    );
    const targetRotation = aircraftVisualTargetRotation(latest, visualPhaseRef.current, fightBlendRef.current);
    targetEulerRef.current.set(targetRotation[0], targetRotation[1], targetRotation[2], 'XYZ');
    targetQuaternionRef.current.setFromEuler(targetEulerRef.current);
    group.quaternion.slerp(targetQuaternionRef.current, 1 - Math.exp(-delta * 4.2));
  });

  return <group ref={groupRef}>{children}</group>;
}
