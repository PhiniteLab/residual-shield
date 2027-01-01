import { useLayoutEffect, useRef, useState } from 'react';
import { RouteMap } from '../components/hud/RouteMap';
import { ChartStrip } from '../components/operator/ChartStrip';
import { LeftInstrumentCluster } from '../components/operator/LeftInstrumentCluster';
import { TelemetrySummary } from '../components/operator/TelemetrySummary';
import { FlightCanvas } from '../components/scene/FlightCanvas';
import { useSimulationStore } from '../state/simulationStore';
import { DemoDock } from './DemoDock';
import { DOCS_URL, REPOSITORY_URL } from './links';
import { useDemoPlayer } from './useDemoPlayer';

const LINK = 'underline decoration-haze underline-offset-4 hover:decoration-ice';

/** The simulator without a backend: recorded flights, played in the browser. */
export function DemoShell() {
  const player = useDemoPlayer();
  const latest = useSimulationStore(state => state.latestTelemetry);
  const operator = useSimulationStore(state => state.uiMode === 'operator');
  const toggleUiMode = useSimulationStore(state => state.toggleUiMode);
  const mainRef = useRef<HTMLElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const [lift, setLift] = useState(0.15);

  // The aircraft stays in the middle of the part of the view that the controls leave free.
  useLayoutEffect(() => {
    const [main, controls] = [mainRef.current, controlsRef.current];
    if (!main || !controls) return;
    const observer = new ResizeObserver(() => setLift(0.45 * controls.offsetHeight / Math.max(main.offsetHeight, 1)));
    observer.observe(main);
    observer.observe(controls);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1">
        {operator && <div className="hidden min-h-0 lg:flex"><LeftInstrumentCluster latest={latest} /></div>}
        <main ref={mainRef} className="relative min-w-0 flex-1 overflow-hidden">
          <FlightCanvas lift={lift} resetClassName="left-3 top-28 sm:left-5 sm:top-32" />
          <div className="sky-shade pointer-events-none absolute inset-0 z-10 flex flex-col justify-between gap-3 p-3 pb-5 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h1 className="text-xl font-bold leading-tight sm:text-3xl">Residual Shield</h1>
                <p className="mt-1 text-[0.8125rem] leading-snug sm:text-base">One small aircraft, three controllers.</p>
                <nav className="pointer-events-auto mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[0.8125rem] sm:text-sm">
                  <a className={LINK} href={DOCS_URL}>Documentation</a>
                  <a className={LINK} href={REPOSITORY_URL}>Source code</a>
                  <button type="button" className={`hidden cursor-pointer lg:block ${LINK}`} onClick={toggleUiMode}>
                    {operator ? 'Cinematic view' : 'Operator view'}
                  </button>
                </nav>
              </div>
              <section className="panel w-[5.5rem] shrink-0 p-1.5 sm:w-52 sm:p-3" aria-label="Map">
                <RouteMap className="w-full" />
                <div className="mt-1 hidden flex-wrap items-center gap-x-4 text-xs text-haze sm:flex">
                  <span className="flex items-center gap-1.5"><span className="h-1 w-4 rounded-full bg-route" />Route</span>
                  {player.air !== 'calm' && (
                    // The recorded wind blows toward the east: to the right on this map.
                    <span className="flex items-center gap-1.5 text-alert">
                      <svg viewBox="0 0 16 10" className="w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M1 5h13M10 1l4 4-4 4" /></svg>Wind
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-center text-[0.625rem] text-haze sm:text-left sm:text-xs">Recorded<span className="hidden sm:inline"> simulation</span></div>
              </section>
            </div>
            <div ref={controlsRef} data-capture="controls" className="pointer-events-auto mx-auto w-full max-w-5xl"><DemoDock player={player} /></div>
          </div>
        </main>
        {operator && <aside className="operator-scrollbar hidden w-72 shrink-0 overflow-y-auto border-l border-seam/60 bg-night p-3 lg:block"><TelemetrySummary latest={latest} /></aside>}
      </div>
      {operator && <div className="hidden lg:block"><ChartStrip /></div>}
    </div>
  );
}
