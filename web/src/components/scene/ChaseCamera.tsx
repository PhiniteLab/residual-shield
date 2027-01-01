import { useFrame, useThree } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { clamp } from '../../simulation/aero/flightVisualizationModel';
import { headingErrorDegrees } from '../../simulation/math/angles';
import { useSimulationStore } from '../../state/simulationStore';
import { viewPose } from './viewPose';

const stillCamera = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Follows the aircraft from behind, on the inside of its turn, where the wing shows its upper side. Stands back while the user holds the camera.
 * `lift` moves the picture up by this share of its height, to keep the aircraft clear of panels below.
 */
export function ChaseCamera({ held, lift }: { held: boolean; lift: number }) {
  const camera = useThree(state => state.camera) as THREE.PerspectiveCamera;
  const size = useThree(state => state.size);
  const desired = useMemo(() => new THREE.Vector3(), []);
  const sideRef = useRef<number | null>(null);
  // The camera leans a little into the turn and looks where the turn leads, both later than the aircraft.
  const leanRef = useRef({ bank: 0, lead: 0, yaw: 0 });

  // A narrow screen needs more distance to show the whole wing.
  const retreat = clamp(1.3 / (size.width / size.height), 1, 2.1);

  useLayoutEffect(() => {
    camera.setViewOffset(size.width, size.height, 0, lift * size.height, size.width, size.height);
  }, [camera, size, lift]);

  useFrame((state, delta) => {
    if (held) {
      camera.up.set(0, 1, 0);
      return;
    }
    const { latestTelemetry } = useSimulationStore.getState();
    const inside = latestTelemetry?.circleDirection === -1 ? 1 : -1;
    sideRef.current = sideRef.current === null ? inside : THREE.MathUtils.lerp(sideRef.current, inside, 1 - Math.exp(-delta * 0.8));
    const drift = stillCamera() ? 0 : Math.sin(state.clock.elapsedTime * 0.16);
    const climb = clamp(((latestTelemetry?.targetAltitude ?? viewPose.altitude) - viewPose.altitude) / 110, -1, 1);
    desired.set(sideRef.current * (1.0 + 0.14 * drift), 0.62 + 0.06 * drift + 0.2 * climb, -2.8).multiplyScalar(retreat);
    camera.position.lerp(desired, state.clock.elapsedTime < 0.3 ? 1 : 1 - Math.exp(-delta * 2.6));
    const lean = leanRef.current;
    const turnRate = delta > 0 ? headingErrorDegrees(lean.yaw, viewPose.yaw) / delta : 0;
    lean.yaw = viewPose.yaw;
    const calm = stillCamera() ? 0 : 1;
    lean.bank = THREE.MathUtils.lerp(lean.bank, calm * clamp(viewPose.roll, -50, 50) * 0.16, 1 - Math.exp(-delta * 1.8));
    if (Math.abs(turnRate) < 120) lean.lead = THREE.MathUtils.lerp(lean.lead, calm * clamp(turnRate, -30, 30) * 0.008, 1 - Math.exp(-delta * 1.1));
    camera.up.set(-Math.sin(THREE.MathUtils.degToRad(lean.bank)), Math.cos(THREE.MathUtils.degToRad(lean.bank)), 0);
    camera.lookAt(-lean.lead, 0, 0.25);
  });
  return null;
}
