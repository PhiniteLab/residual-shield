import { useLoader } from '@react-three/fiber';
import { Html, Line } from '@react-three/drei';
import { Component, type ErrorInfo, type ReactNode, useMemo } from 'react';
import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { clamp, envelopeStatus } from '../../../simulation/aero/flightVisualizationModel';
import { TelemetryPoint } from '../../../simulation/contracts/telemetryTypes';
import {
  GRIPEN_ASSET_VERSION,
  GRIPEN_AXIS_MATRIX,
  GRIPEN_BASE_PATH,
  GRIPEN_CENTER_ORIGINAL,
  GRIPEN_PARTS,
  GRIPEN_SCALE,
  gripenScenePoint,
  type GripenPartSpec,
} from './gripenParts';

function useGripenGeometry(part: GripenPartSpec) {
  const rawGeometry = useLoader(STLLoader, `${GRIPEN_BASE_PATH}/${part.file}?v=${GRIPEN_ASSET_VERSION}`);
  return useMemo(() => {
    const geometry = rawGeometry.clone();
    geometry.translate(-GRIPEN_CENTER_ORIGINAL.x, -GRIPEN_CENTER_ORIGINAL.y, -GRIPEN_CENTER_ORIGINAL.z);
    geometry.applyMatrix4(GRIPEN_AXIS_MATRIX);
    const pivot = part.pivotOriginal ? gripenScenePoint(part.pivotOriginal) : ([0, 0, 0] as [number, number, number]);
    if (part.pivotOriginal) {
      geometry.translate(-pivot[0], -pivot[1], -pivot[2]);
    }
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return { geometry, pivot };
  }, [rawGeometry, part]);
}

function GripenStlPart({ part, latest }: { part: GripenPartSpec; latest?: TelemetryPoint }) {
  const { geometry, pivot } = useGripenGeometry(part);
  const rotation = part.rotation?.(latest) ?? [0, 0, 0];
  const opacity = part.opacity ?? 1;
  return (
    <group position={pivot} rotation={rotation}>
      <mesh geometry={geometry} castShadow receiveShadow>
        <meshPhysicalMaterial
          color={part.color}
          emissive={part.emissive ?? '#000000'}
          emissiveIntensity={part.emissiveIntensity ?? 0}
          metalness={part.metalness ?? 0.42}
          roughness={part.roughness ?? 0.38}
          clearcoat={0.32}
          transparent={opacity < 1}
          opacity={opacity}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
}

function GripenFlexibleWingOverlay({ latest }: { latest?: TelemetryPoint }) {
  const bend = clamp((latest?.tipDeflection ?? 0) / 1000, -0.42, 0.42) / GRIPEN_SCALE;
  const leftPoints: [number, number, number][] = [[-0.25 / GRIPEN_SCALE, -0.18 / GRIPEN_SCALE, 0.15 / GRIPEN_SCALE], [-2.45 / GRIPEN_SCALE, bend, 1.45 / GRIPEN_SCALE]];
  const rightPoints: [number, number, number][] = [[0.25 / GRIPEN_SCALE, -0.18 / GRIPEN_SCALE, 0.15 / GRIPEN_SCALE], [2.45 / GRIPEN_SCALE, bend, 1.45 / GRIPEN_SCALE]];
  return (
    <group>
      <Line points={leftPoints} color="#facc15" lineWidth={2.2} transparent opacity={0.72} />
      <Line points={rightPoints} color="#facc15" lineWidth={2.2} transparent opacity={0.72} />
    </group>
  );
}

function AfterburnerPlume({ latest }: { latest?: TelemetryPoint }) {
  const throttle = clamp(latest?.throttle ?? 0, 0, 1);
  const opacity = clamp(0.12 + throttle * 0.5, 0.16, 0.62);
  const scale = 0.75 + throttle * 1.05;
  const coreLength = 0.72 + throttle * 0.85;
  return (
    <group position={[0, -0.015, -0.52]} scale={[scale, scale, scale]}>
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, -coreLength * 0.38]} scale={[0.11, coreLength, 0.11]}>
        <coneGeometry args={[1, 1, 24, 1, true]} />
        <meshBasicMaterial
          color="#38bdf8"
          transparent
          opacity={opacity * 0.52}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, -coreLength * 0.55]} scale={[0.20, coreLength * 1.25, 0.20]}>
        <coneGeometry args={[1, 1, 28, 1, true]} />
        <meshBasicMaterial
          color="#fb923c"
          transparent
          opacity={opacity * 0.34}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          side={THREE.DoubleSide}
        />
      </mesh>
      <pointLight color="#fb923c" intensity={0.18 + throttle * 0.85} distance={3.2} decay={2.2} />
    </group>
  );
}

export function GripenModel({ latest }: { latest?: TelemetryPoint }) {
  return (
    <group>
      <group scale={[GRIPEN_SCALE, GRIPEN_SCALE, GRIPEN_SCALE]}>
        {GRIPEN_PARTS.map((part) => <GripenStlPart key={part.file} part={part} latest={latest} />)}
        <GripenFlexibleWingOverlay latest={latest} />
      </group>
      <AfterburnerPlume latest={latest} />
    </group>
  );
}

export function GripenLoadingPlaceholder({ latest }: { latest?: TelemetryPoint }) {
  const envelope = envelopeStatus(latest);
  const materialColor = envelope.severity === 'critical' ? '#fb7185' : '#94a3b8';
  return (
    <group scale={[0.95, 0.95, 0.95]}>
      <mesh castShadow receiveShadow>
        <boxGeometry args={[0.42, 0.28, 3.8]} />
        <meshPhysicalMaterial color={materialColor} metalness={0.55} roughness={0.32} clearcoat={0.45} />
      </mesh>
      <mesh position={[0, 0, -0.15]} rotation={[0, 0, Math.PI / 4]} castShadow receiveShadow>
        <boxGeometry args={[3.4, 0.075, 1.35]} />
        <meshPhysicalMaterial color="#64748b" metalness={0.48} roughness={0.36} />
      </mesh>
      <mesh position={[0, 0.45, 1.45]} castShadow receiveShadow>
        <boxGeometry args={[0.12, 0.9, 0.55]} />
        <meshPhysicalMaterial color="#475569" metalness={0.48} roughness={0.36} />
      </mesh>
      <Html position={[0, 1.2, 0]} center className="pointer-events-none">
        <div className="rounded border border-cyan-500/40 bg-slate-950/80 px-2 py-1 font-mono text-[9px] uppercase text-cyan-100">Loading Gripen STL</div>
      </Html>
    </group>
  );
}

interface GripenErrorBoundaryState {
  hasError: boolean;
}

export class GripenModelErrorBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, GripenErrorBoundaryState> {
  state: GripenErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): GripenErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Surface STL/load failures in the dev console without crashing the whole
    // scene. We deliberately keep this lightweight — the placeholder mesh
    // already communicates the degraded visual state to the operator.
    console.warn('[Gripen model] STL render failed, falling back to placeholder:', error.message, info.componentStack);
  }

  render() {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}
