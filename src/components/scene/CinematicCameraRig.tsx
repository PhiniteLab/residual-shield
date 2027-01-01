import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useSimulationStore } from '../../state/simulationStore';
import { clamp } from '../../simulation/aero/flightVisualizationModel';
import { TelemetryPoint } from '../../simulation/contracts/telemetryTypes';
import { headingErrorDegrees } from '../../simulation/math/angles';

// Recording-oriented camera: the aircraft stays anchored at the scene origin,
// so a smooth camera dolly can create chase-footage motion without expanding
// world coordinates or allocating trace data. Roll and airspeed slightly bias
// the shot, making turns and the climb read clearly on screen recordings.
export function CinematicCameraRig({ latest }: { latest?: TelemetryPoint }) {
  const { camera } = useThree();
  const uiMode = useSimulationStore(state => state.uiMode);
  const selectedProfile = useSimulationStore(state => state.backendTrajectoryProfile);
  const target = useMemo(() => new THREE.Vector3(0, 0.08, 0.22), []);
  const desired = useMemo(() => new THREE.Vector3(), []);
  const fightBlendRef = useRef(0);
  const cameraMetricsRef = useRef({ speed: 0, altitude: 0, turn: 0, vertical: 0 });
  useEffect(() => {
    if (uiMode !== 'operator') return;
    camera.position.set(1.65, 1.05, -3.35);
    camera.lookAt(0, 0.05, 0);
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.fov = 46;
      camera.updateProjectionMatrix();
    }
  }, [camera, uiMode]);
  useFrame((state, delta) => {
    if (uiMode !== 'cinematic') return;
    const fightTarget = latest?.trajectoryProfile === 'fight_mode' || selectedProfile === 'fight_mode' ? 1 : 0;
    fightBlendRef.current = THREE.MathUtils.lerp(
      fightBlendRef.current,
      fightTarget,
      1 - Math.exp(-delta * 1.25),
    );
    const fightBlend = fightBlendRef.current;
    const targetSpeed = clamp(latest?.airspeed ?? 0, 0, 160) / 160;
    const targetAltitude = clamp(latest?.altitude ?? 0, 0, 390) / 390;
    const targetTurn = clamp(headingErrorDegrees(latest?.yawAngle ?? 0, latest?.targetHeading ?? latest?.yawAngle ?? 0) / 48, -1, 1);
    const targetVertical = clamp(((latest?.targetAltitude ?? latest?.altitude ?? 0) - (latest?.altitude ?? 0)) / 110, -1, 1);
    const metricFactor = 1 - Math.exp(-delta * 4.8);
    cameraMetricsRef.current.speed = THREE.MathUtils.lerp(cameraMetricsRef.current.speed, targetSpeed, metricFactor);
    cameraMetricsRef.current.altitude = THREE.MathUtils.lerp(cameraMetricsRef.current.altitude, targetAltitude, metricFactor);
    cameraMetricsRef.current.turn = THREE.MathUtils.lerp(cameraMetricsRef.current.turn, targetTurn, metricFactor);
    cameraMetricsRef.current.vertical = THREE.MathUtils.lerp(cameraMetricsRef.current.vertical, targetVertical, metricFactor);
    const { speed, altitude, turn, vertical } = cameraMetricsRef.current;
    const t = state.clock.elapsedTime;
    const fightOrbit = Math.sin(t * 0.58) * fightBlend;
    const breathing = Math.sin(t * (0.18 + fightBlend * 0.10)) * (0.08 + fightBlend * 0.04);
    desired.set(
      1.68 + turn * 0.82 + Math.sin(t * 0.11) * 0.18 + fightOrbit * 0.62,
      0.82 + altitude * 0.62 + vertical * 0.32 * fightBlend + breathing + Math.cos(t * 0.46) * 0.12 * fightBlend,
      -3.2 - speed * 0.95 + Math.cos(t * 0.09) * 0.15 - 0.45 * fightBlend,
    );
    camera.position.lerp(desired, 1 - Math.exp(-delta * 2.65));
    camera.lookAt(target);
    if (camera instanceof THREE.PerspectiveCamera) {
      const desiredFov = (44 + fightBlend * 3.2) - speed * 3.8 + altitude * 1.4;
      camera.fov = THREE.MathUtils.lerp(camera.fov, desiredFov, 1 - Math.exp(-delta * 2.0));
      camera.updateProjectionMatrix();
    }
  });
  return null;
}
