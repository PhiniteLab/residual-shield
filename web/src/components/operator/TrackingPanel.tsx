import { type TelemetryPoint } from '../../simulation/contracts/telemetryTypes';
import { useSimulationStore } from '../../state/simulationStore';
import { RouteMap } from '../hud/RouteMap';
import { useControllerTraces, useRouteDistance } from './controllerTraces';
import { controllerColor, EFFECT_OPTIONS } from './options';
import { WindGlyph } from './MissionPanels';

/** Where the aircraft is on its route, and how far it is from where it should be. */
export function TrackingPanel({ latest }: { latest?: TelemetryPoint }) {
  const controller = useSimulationStore(state => state.backendController);
  const effect = useSimulationStore(state => state.backendEffectMode);
  const traces = useControllerTraces(state => state.traces);
  const distance = useRouteDistance();
  const wind = EFFECT_OPTIONS.find(option => option.mode === effect);
  return (
    <section className="tracking panel p-3" aria-label="Map">
      <div className="tracking-map relative min-h-0 min-w-0">
        <RouteMap className="h-full w-full" ghosts={traces} />
      </div>
      <div className="tracking-values flex min-w-0 justify-between gap-3">
        <div className="tracking-numbers">
          <h2 className="text-xs leading-snug text-haze">Distance to route</h2>
          <div className="col-start-1 text-2xl leading-tight tabular-nums">{distance?.toFixed(1) ?? '—'}<span className="ml-1 text-xs text-haze">m</span></div>
          <dl className="text-xs">
            <Offset label="Altitude" error={latest?.altitudeError} unit="m" words={['low', 'high']} />
            <Offset label="Airspeed" error={latest?.airspeedError} unit="m/s" words={['slow', 'fast']} />
          </dl>
        </div>
        <ul className="tracking-key space-y-1 self-end text-xs text-haze">
          <li className="flex items-center gap-2"><span className="h-1 w-4 rounded-full bg-route" />Route</li>
          <li className="flex items-center gap-2"><span className="h-1 w-4 rounded-full" style={{ backgroundColor: controllerColor(controller) }} />Flown</li>
          {wind?.blowsToward !== undefined && <li className="flex items-center gap-2 text-ice"><WindGlyph mode={wind.mode} blowsToward={wind.blowsToward} className="h-4 w-4" />Wind</li>}
        </ul>
      </div>
    </section>
  );
}

/** An error of the backend is reference minus actual: positive means below the reference. */
function Offset({ label, error, unit, words: [below, above] }: { label: string; error?: number; unit: string; words: [string, string] }) {
  const shown = error === undefined ? undefined : Math.abs(error).toFixed(1);
  return (
    <div className="mt-1">
      <dt className="text-haze">{label}</dt>
      <dd className="whitespace-nowrap text-[0.8125rem] tabular-nums">{error === undefined ? '—' : shown === '0.0' ? 'on target' : `${shown} ${unit} ${error > 0 ? below : above}`}</dd>
    </div>
  );
}
