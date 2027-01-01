import { type ReactNode } from 'react';
import { type BackendEffectMode, useSimulationStore } from '../../state/simulationStore';
import { RoutePicker } from '../routes/RoutePicker';
import { sampleAt, useControllerTraces } from './controllerTraces';
import { CONTROLLER_OPTIONS, EFFECT_OPTIONS, controllerNumber } from './options';

function Choices({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <div className="mb-1.5 flex items-baseline justify-between gap-2 text-xs text-haze">
        <h2 className="text-[0.8125rem] text-ice">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function MissionProfilePanel() {
  return <Choices title="Route"><RoutePicker /></Choices>;
}

/** Who flies. Beside each controller stands how far it was from its route at the same time of its last flight. */
export function ControllerPanel() {
  const controller = useSimulationStore(state => state.backendController);
  const setController = useSimulationStore(state => state.setBackendController);
  const latest = useSimulationStore(state => state.latestTelemetry);
  const traces = useControllerTraces(state => state.traces);
  return (
    <Choices title="Controller" aside="Distance to route now">
      <div className="grid gap-1.5">
        {CONTROLLER_OPTIONS.map((option) => {
          const active = controller === option.controller;
          const trace = traces[option.controller];
          const distance = latest && sampleAt(trace, latest.time)?.distance;
          const until = trace && latest && trace[trace.length - 1].time < latest.time ? trace[trace.length - 1].time : undefined;
          return (
            <button
              key={option.controller}
              type="button"
              aria-pressed={active}
              aria-keyshortcuts={String(controllerNumber(option.controller))}
              onClick={() => setController(option.controller)}
              className="choice grid grid-cols-[auto_1fr_auto] items-center gap-x-3 px-3 py-1.5 text-left"
            >
              <span className="h-8 w-1.5 rounded-full ring-1 ring-night/30" style={{ backgroundColor: option.color }} />
              <span className="min-w-0">
                <span className="block text-[0.8125rem] font-bold leading-tight">{option.label}</span>
                <span className="secondary block text-xs leading-tight">{option.description}</span>
              </span>
              <span className="whitespace-nowrap text-right text-sm tabular-nums">{distance === undefined ? <span className="secondary text-xs">{until !== undefined ? `flew ${until.toFixed(0)} s` : trace ? 'not at this time' : 'not flown'}</span> : `${distance.toFixed(1)} m`}</span>
            </button>
          );
        })}
      </div>
      <p className="mt-1.5 text-xs leading-snug text-haze">At the same flight time. One flight is no ranking.</p>
    </Choices>
  );
}

export function WindEffectsPanel() {
  const mode = useSimulationStore(state => state.backendEffectMode);
  const setMode = useSimulationStore(state => state.setBackendEffectMode);
  return (
    <Choices title="Wind" aside="North is up">
      <div className="grid grid-cols-2 gap-1.5">
        {EFFECT_OPTIONS.map(option => (
          <button
            key={option.mode}
            type="button"
            aria-pressed={mode === option.mode}
            onClick={() => setMode(option.mode)}
            className="choice flex items-center gap-2 px-2.5 py-1.5 text-left"
          >
            <WindGlyph mode={option.mode} blowsToward={option.blowsToward} />
            <span className="min-w-0">
              <span className="block text-[0.8125rem] leading-tight">{option.label}</span>
              <span className="secondary block text-[0.6875rem] leading-tight">{option.description}</span>
            </span>
          </button>
        ))}
      </div>
    </Choices>
  );
}

const GLYPHS: Partial<Record<BackendEffectMode, string>> = {
  calm: 'M12 12m-5 0a5 5 0 1 0 10 0a5 5 0 1 0 -10 0',
  turbulence: 'M3 9c3-5 6 5 9 0s6-5 9 0M3 16c3-5 6 5 9 0s6-5 9 0',
  gust: 'M4 19h16M12 15V4M8 8l4-4 4 4',
};

/** An arrow along a steady wind, or a sign for what has no direction on the map. */
export function WindGlyph({ mode, blowsToward, className = 'h-5 w-5' }: { mode: BackendEffectMode; blowsToward?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={GLYPHS[mode] ?? 'M12 21V3M6 9l6-6 6 6'} transform={blowsToward === undefined ? undefined : `rotate(${blowsToward} 12 12)`} />
    </svg>
  );
}
