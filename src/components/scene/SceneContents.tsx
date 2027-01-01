import { Sky } from '@react-three/drei';
import { Suspense } from 'react';
import { useSimulationStore } from '../../state/simulationStore';
import { AircraftVisualAttitude } from './aircraft/AircraftVisualAttitude';
import { GripenLoadingPlaceholder, GripenModel, GripenModelErrorBoundary } from './aircraft/GripenModel';
import { CinematicCameraRig } from './CinematicCameraRig';
import { ReferencePathTrace } from './FlightTraces';
import { FlightSimWorld } from './world/FlightSimWorld';

export function SceneContents() {
  const latest = useSimulationStore(state => state.latestTelemetry);
  const history = useSimulationStore(state => state.telemetry.history);
  return (
    <>
      {/* Atmospheric sky dome (Preetham model). Sun low in the southwest for
          a warm cockpit-out-the-window mood. */}
      <Sky
        distance={4500}
        sunPosition={[140, 55, 90]}
        inclination={0.48}
        azimuth={0.25}
        mieCoefficient={0.005}
        mieDirectionalG={0.8}
        rayleigh={1.55}
        turbidity={5.2}
      />
      <hemisphereLight args={['#d8e8ff', '#44522f', 0.92]} />
      <directionalLight
        position={[80, 120, 60]}
        intensity={1.45}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
      />
      <directionalLight position={[-55, 34, -80]} intensity={0.42} color="#7dd3fc" />
      <ambientLight intensity={0.24} />

      <FlightSimWorld latest={latest} />
      <ReferencePathTrace latest={latest} history={history} />
      <CinematicCameraRig latest={latest} />

      <AircraftVisualAttitude latest={latest}>
        <GripenModelErrorBoundary fallback={<GripenLoadingPlaceholder latest={latest} />}>
          <Suspense fallback={<GripenLoadingPlaceholder latest={latest} />}>
            <GripenModel latest={latest} />
          </Suspense>
        </GripenModelErrorBoundary>
      </AircraftVisualAttitude>
    </>
  );
}
