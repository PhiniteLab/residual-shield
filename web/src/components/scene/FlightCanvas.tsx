import { Canvas } from '@react-three/fiber';
import { OrbitControls, PerformanceMonitor, PerspectiveCamera } from '@react-three/drei';
import { Bloom, EffectComposer, ToneMapping } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { ChaseCamera } from './ChaseCamera';
import { initialQuality, type Quality, QualityContext, rendersInSoftware } from './quality';
import { SceneContents } from './SceneContents';
import { useWorldStatus } from './world/files';
import { WorldCredit, WorldLoading } from './world/WorldStatus';

const EXPOSURE = 0.8;

/** The 3D view: a chase camera that the user can take over by dragging, and give back with a button. */
export function FlightCanvas({ lift = 0, resetClassName = '' }: { lift?: number; resetClassName?: string }) {
  const [held, setHeld] = useState(false);
  const [quality, setQuality] = useState<Quality>(initialQuality);
  const [density, setDensity] = useState(1.5);
  const fixed = new URLSearchParams(window.location.search).has('quality');
  const fine = quality === 'high';
  // While the remaining tiles arrive the picture is slower; that says nothing about the speed of the machine.
  const landed = useWorldStatus(state => state.started);
  const drawable = useWorldStatus(state => state.compiled || state.started);
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!landed) return;
    const timer = window.setTimeout(() => setSettled(true), 25_000);
    return () => window.clearTimeout(timer);
  }, [landed]);
  return (
    <>
      <Canvas
        dpr={quality === 'plain' ? 0.5 : fine ? [1, density] : 1}
        shadows="percentage"
        gl={{ antialias: !fine, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: EXPOSURE, powerPreference: 'high-performance' }}
        onCreated={({ gl }) => {
          // Asking for errors makes the browser wait for every single shader.
          gl.debug.checkShaderErrors = false;
          if (!fixed && rendersInSoftware(gl)) setQuality('plain'); }}
        aria-label="3D view of the aircraft; drag to look around"
      >
        <QualityContext.Provider value={quality}>
          {!fixed && fine && settled && (
            // First fewer pixels, then the lighter scene; there is no way back, so the picture does not flicker.
            <PerformanceMonitor bounds={() => [38, 200]} onDecline={() => (density > 1 ? setDensity(1) : setQuality('light'))} />
          )}
          <color attach="background" args={['#8fa3bf']} />
          <PerspectiveCamera makeDefault position={[-1, 0.62, -2.8]} fov={44} near={0.15} far={6000} />
          <OrbitControls
            makeDefault
            enableDamping
            dampingFactor={0.08}
            enablePan={false}
            target={[0, 0, 0.25]}
            minDistance={1.3}
            maxDistance={70}
            maxPolarAngle={Math.PI * 0.62}
            onStart={() => setHeld(true)}
          />
          <ChaseCamera held={held} lift={lift} />
          <SceneContents />
          {fine && drawable && (
            <EffectComposer multisampling={4}>
              <Bloom mipmapBlur intensity={0.55} luminanceThreshold={1.6} luminanceSmoothing={0.5} radius={0.72} />
              <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
            </EffectComposer>
          )}
        </QualityContext.Provider>
      </Canvas>
      <WorldLoading />
      <WorldCredit />
      {held && (
        <button type="button" onClick={() => setHeld(false)} className={`button absolute z-20 ${resetClassName}`}>
          Follow the aircraft
        </button>
      )}
    </>
  );
}
