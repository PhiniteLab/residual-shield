import { useFrame } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useSimulationStore } from '../../state/simulationStore';
import { TelemetryPoint } from '../../simulation/contracts/telemetryTypes';
import { normalizeDegrees } from '../../simulation/math/angles';
import { AIRCRAFT_WHEEL_OFFSET, ALTITUDE_VISUAL_SCALE, HORIZONTAL_MOTION_VISUAL_GAIN, WORLD_SCALE } from './constants';
import { poseFromTelemetry, smoothPoseTowards, type SmoothedFlightPose } from './coordinates';

type ReferenceSample = { n: number; e: number; h: number };
const TRACE_MAX_POINTS = 260;

function writeInertialToAircraftScene(
  sample: ReferenceSample,
  pose: SmoothedFlightPose,
  target: Float32Array,
  offset: number,
) {
  const psi = THREE.MathUtils.degToRad(normalizeDegrees(pose.yaw));
  const c = Math.cos(psi);
  const s = Math.sin(psi);
  const dN = sample.n - pose.pn;
  const dE = sample.e - pose.pe;
  const bodyX = dN * c + dE * s;
  const bodyY = -dN * s + dE * c;
  target[offset] = bodyY * WORLD_SCALE * HORIZONTAL_MOTION_VISUAL_GAIN;
  target[offset + 1] = (sample.h - pose.altitude) * ALTITUDE_VISUAL_SCALE - AIRCRAFT_WHEEL_OFFSET;
  target[offset + 2] = bodyX * WORLD_SCALE * HORIZONTAL_MOTION_VISUAL_GAIN;
}

function StableTraceLine({
  color,
  history,
  latest,
  mode,
  opacity,
}: {
  color: string;
  history: TelemetryPoint[];
  latest?: TelemetryPoint;
  mode: 'actual' | 'reference';
  opacity: number;
}) {
  const positionsRef = useRef(new Float32Array(TRACE_MAX_POINTS * 3));
  const poseRef = useRef<SmoothedFlightPose>(poseFromTelemetry(latest));
  const geometry = useMemo(() => {
    const geom = new THREE.BufferGeometry();
    const attribute = new THREE.BufferAttribute(positionsRef.current, 3);
    attribute.setUsage(THREE.DynamicDrawUsage);
    geom.setAttribute('position', attribute);
    geom.setDrawRange(0, 0);
    geom.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 20000);
    return geom;
  }, []);
  const material = useMemo(() => new THREE.LineBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    depthTest: true,
  }), [color, opacity]);
  const line = useMemo(() => new THREE.Line(geometry, material), [geometry, material]);

  const updateGeometry = (pose: SmoothedFlightPose) => {
    if (!latest) {
      geometry.setDrawRange(0, 0);
      return;
    }
    const recent = history.slice(-TRACE_MAX_POINTS);
    const positions = positionsRef.current;
    let count = 0;
    recent.forEach((point) => {
      const sample = mode === 'reference'
        ? {
            n: point.referenceForwardPosition ?? point.forwardPosition,
            e: point.referenceEastPosition ?? point.eastPosition,
            h: point.referenceAltitude ?? point.targetAltitude ?? point.altitude,
          }
        : {
            n: point.forwardPosition,
            e: point.eastPosition,
            h: point.altitude,
          };
      writeInertialToAircraftScene(sample, pose, positions, count * 3);
      count += 1;
    });
    const position = geometry.getAttribute('position') as THREE.BufferAttribute;
    position.needsUpdate = true;
    geometry.setDrawRange(0, count);
  };

  useFrame((_, delta) => {
    if (!latest || history.length < 2) {
      geometry.setDrawRange(0, 0);
      return;
    }
    const targetPose = poseFromTelemetry(latest);
    if (useSimulationStore.getState().experiment.time <= 0.12) {
      poseRef.current = targetPose;
    } else {
      smoothPoseTowards(poseRef.current, targetPose, delta, latest.trajectoryProfile === 'fight_mode' ? 5.2 : 6.4);
    }
    updateGeometry(poseRef.current);
  });

  useLayoutEffect(() => {
    if (!latest) {
      geometry.setDrawRange(0, 0);
      return;
    }
    poseRef.current = poseFromTelemetry(latest);
    updateGeometry(poseRef.current);
  }, [geometry, history, latest, mode]);

  useEffect(() => () => {
    geometry.dispose();
    material.dispose();
  }, [geometry, material]);

  if (!latest || history.length < 2) return null;
  return <primitive object={line} frustumCulled={false} />;
}

export function ReferencePathTrace({ history, latest }: { history: TelemetryPoint[]; latest?: TelemetryPoint }) {
  if (!latest) return null;
  return (
    <group>
      <StableTraceLine history={history} latest={latest} mode="reference" color="#facc15" opacity={0.92} />
      <StableTraceLine history={history} latest={latest} mode="actual" color="#38bdf8" opacity={0.86} />
    </group>
  );
}
