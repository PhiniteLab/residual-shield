import { useEffect, useMemo, useState } from 'react';
import { type TelemetryPoint } from '../../simulation/contracts/telemetryTypes';
import { useSimulationStore } from '../../state/simulationStore';
import { recordedTraces, useControllerTraces } from './controllerTraces';
import { CONTROLLER_OPTIONS, controllerNumber } from './options';
import { SignalChart } from './SignalChart';
import { SIGNAL_GROUPS } from './signals';

const WINDOW_S = 45;
const UPDATE_INTERVAL_MS = 200;

/** The telemetry history, renewed a few times a second instead of with every frame. */
function useCalmHistory() {
  const [history, setHistory] = useState<TelemetryPoint[]>(() => useSimulationStore.getState().telemetry.history);
  useEffect(() => {
    let timer = 0;
    const update = () => {
      timer = 0;
      setHistory(useSimulationStore.getState().telemetry.history);
    };
    update();
    const unsubscribe = useSimulationStore.subscribe((state, before) => {
      if (state.telemetry.history !== before.telemetry.history && !timer) timer = window.setTimeout(update, UPDATE_INTERVAL_MS);
    });
    return () => {
      unsubscribe();
      window.clearTimeout(timer);
    };
  }, []);
  return history;
}

/** Four charts over the same stretch of flight time. */
export function ChartStrip() {
  const history = useCalmHistory();
  const controller = useSimulationStore(state => state.backendController);
  const tracks = useSimulationStore(state => state.recordedTracks);
  const liveTraces = useControllerTraces(state => state.traces);
  const recorded = useMemo(() => tracks && recordedTraces(tracks), [tracks]);
  const [group, setGroup] = useState(SIGNAL_GROUPS[0]);
  const [hovered, setHovered] = useState<number | null>(null);

  const now = history[history.length - 1]?.time ?? 0;
  const start = Math.max(now - WINDOW_S, 0);
  const points = history.filter(point => point.time >= start);
  // A recording already holds what comes later; the charts show it only when it is flown.
  const traces = recorded ? Object.fromEntries(Object.entries(recorded).map(([id, trace]) => [id, trace.filter(sample => sample.time <= now)])) : liveTraces;
  return (
    <section className="chart-strip panel flex flex-col gap-2 p-3" aria-label="Charts">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div role="group" aria-label="Signals" className="switch snug">
          {SIGNAL_GROUPS.map(option => (
            <button key={option.label} type="button" aria-pressed={group === option} onClick={() => setGroup(option)}>{option.label}</button>
          ))}
        </div>
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-haze">
          {CONTROLLER_OPTIONS.filter(option => option.controller === controller || (group === SIGNAL_GROUPS[0] && traces[option.controller])).map(option => (
            <li key={option.controller} className="flex items-center gap-1.5">
              <span className="grid h-3.5 w-3.5 place-items-center rounded-full text-[0.625rem] font-bold leading-none text-night" style={{ backgroundColor: option.color }}>{controllerNumber(option.controller)}</span>
              {option.label}
            </li>
          ))}
          <li className="flex items-center gap-1.5"><svg viewBox="0 0 20 4" className="h-1 w-5" aria-hidden><path d="M0 2h20" stroke="var(--color-route)" strokeWidth={2.5} strokeDasharray="6 4" /></svg>Reference</li>
        </ul>
      </div>
      {points.length < 2 ? (
        <p className="grid flex-1 place-items-center text-center text-[0.8125rem] text-haze">Awaiting backend telemetry. The charts begin with the flight.</p>
      ) : (
        <div className="chart-grid min-h-0 flex-1">
          {group.signals.map(signal => (
            <SignalChart key={signal.label} signal={signal} points={points} traces={traces} controller={controller} window={[start, start + WINDOW_S]} hovered={hovered} onHover={setHovered} />
          ))}
        </div>
      )}
    </section>
  );
}
