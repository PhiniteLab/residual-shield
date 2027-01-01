import { lazy, Suspense } from 'react';
import { useSimulationStore } from '../../state/simulationStore';

const TrajectoryCharts = lazy(() => import('./TrajectoryCharts').then(module => ({ default: module.TrajectoryCharts })));

export function ChartStrip() {
  const shouldLoadCharts = useSimulationStore(state => state.backendActive || Boolean(state.latestTelemetry));
  if (!shouldLoadCharts) {
    return (
      <div className="z-10 flex h-[120px] items-center justify-center border-t border-cyan-500/20 bg-slate-950/80 backdrop-blur">
        <div className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
          Awaiting backend telemetry · press <span className="text-emerald-300">Start</span> to launch the autopilot
        </div>
      </div>
    );
  }
  return (
    <Suspense fallback={<div className="z-10 flex h-[120px] items-center justify-center border-t border-cyan-500/20 bg-slate-950/80 font-mono text-[10px] uppercase tracking-wider text-slate-400 backdrop-blur">Loading telemetry charts…</div>}>
      <TrajectoryCharts />
    </Suspense>
  );
}
