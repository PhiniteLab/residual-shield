import { clamp } from '../../simulation/aero/flightVisualizationModel';
import { TelemetryPoint } from '../../simulation/contracts/telemetryTypes';
import { useSimulationStore } from '../../state/simulationStore';
import { Readouts } from '../hud/Readouts';
import { RouteMap } from '../hud/RouteMap';
import { useRouteDistance } from '../operator/controllerTraces';
import { FlightChooser } from './FlightChooser';
import { missionPhase } from './missionPhase';

export function CinematicTelemetryOverlay({ latest }: { latest?: TelemetryPoint }) {
  const phase = missionPhase(latest, useSimulationStore(state => state.routePoints));
  const distance = useRouteDistance();

  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between p-4 sm:p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="panel relative z-10 p-3">
          <div className="px-1 text-xl font-bold leading-tight">{phase.label}</div>
          <div className="px-1 text-[0.8125rem] text-haze">{phase.detail}</div>
          <div className="mt-2"><FlightChooser /></div>
        </div>
        {latest && (
          <div className="panel w-36 p-3 sm:w-52">
            <RouteMap className="w-full" />
            <div className="mt-1 text-xs text-haze">Distance to route</div>
            <div className="text-xl tabular-nums">{distance?.toFixed(1) ?? '—'}<span className="ml-1 text-xs text-haze">m</span></div>
          </div>
        )}
      </div>
      <div className="panel mx-auto px-5 py-3">
        <Readouts latest={latest} />
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-dusk" title="Progress of the mission">
          <div className="h-full rounded-full bg-flown transition-[width]" style={{ width: `${clamp(phase.progress * 100, 0, 100)}%` }} />
        </div>
      </div>
    </div>
  );
}
