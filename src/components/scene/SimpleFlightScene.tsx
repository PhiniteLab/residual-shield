import { Canvas } from '@react-three/fiber';
import { OrbitControls, PerspectiveCamera } from '@react-three/drei';
import { useSimulationStore } from '../../state/simulationStore';
import { BackendTelemetryBridge } from '../../simulation/backend/BackendTelemetryBridge';
import { useBackendLifecycle } from '../../simulation/backend/useBackendLifecycle';
import { CinematicTelemetryOverlay } from '../cinematic/CinematicTelemetryOverlay';
import { ChartStrip } from '../operator/ChartStrip';
import { LeftInstrumentCluster } from '../operator/LeftInstrumentCluster';
import { RightControlColumn } from '../operator/RightControlColumn';
import { TopBar } from '../operator/TopBar';
import { SceneContents } from './SceneContents';

export function SimpleFlightScene() {
  const latest = useSimulationStore(state => state.latestTelemetry);
  const uiMode = useSimulationStore(state => state.uiMode);
  const backendLifecycle = useBackendLifecycle();
  const cinematic = uiMode === 'cinematic';
  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[radial-gradient(circle_at_top,_#0b1220,_#020617_60%)] text-slate-100">
      <BackendTelemetryBridge />
      <TopBar lifecycle={backendLifecycle} />
      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        {!cinematic && <LeftInstrumentCluster latest={latest} />}
        <section className="relative min-w-0 flex-1 overflow-hidden">
          <Canvas dpr={[1, 1.25]} shadows camera={{ position: [1.65, 1.05, -3.35], fov: 46 }}>
            <PerspectiveCamera makeDefault position={[1.65, 1.05, -3.35]} fov={46} />
            <OrbitControls makeDefault enabled={!cinematic} enableDamping dampingFactor={0.08} enablePan={false} target={[0, 0.05, 0]} minDistance={1.35} maxDistance={28} />
            <color attach="background" args={['#b7d2e6']} />
            <fog attach="fog" args={['#c8d8c4', 85, 380]} />
            <SceneContents />
          </Canvas>
          {cinematic && <CinematicTelemetryOverlay latest={latest} />}
        </section>
        {!cinematic && <RightControlColumn latest={latest} lifecycle={backendLifecycle} />}
      </main>
      {!cinematic && <ChartStrip />}
    </div>
  );
}
