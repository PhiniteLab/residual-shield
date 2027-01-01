import { useLayoutEffect, useRef, useState } from 'react';
import { CinematicTelemetryOverlay } from '../components/cinematic/CinematicTelemetryOverlay';
import { missionPhase } from '../components/cinematic/missionPhase';
import { ChartStrip } from '../components/operator/ChartStrip';
import { CommandBar } from '../components/operator/CommandBar';
import { linkLabel, linkState, type Session, StateCard } from '../components/operator/connection';
import { ControlPanel } from '../components/operator/ControlPanel';
import { useTraceRecorder } from '../components/operator/controllerTraces';
import { Notice } from '../components/operator/Notice';
import { PrimaryFlightDisplay } from '../components/operator/PrimaryFlightDisplay';
import { TrackingPanel } from '../components/operator/TrackingPanel';
import { FlightCanvas } from '../components/scene/FlightCanvas';
import { useWorldStatus } from '../components/scene/world/files';
import { BackendTelemetryBridge } from '../simulation/backend/BackendTelemetryBridge';
import { useBackendLifecycle } from '../simulation/backend/useBackendLifecycle';
import { useSimulationStore } from '../state/simulationStore';
import { useShortcuts } from './useShortcuts';

/** The console on a live simulator: one 3D view, with either the cinematic overlay or the operator's instruments around it. */
export function LiveShell() {
  const latest = useSimulationStore(state => state.latestTelemetry);
  const operator = useSimulationStore(state => state.uiMode === 'operator');
  const stalled = useSimulationStore(state => state.backendStalled);
  // The bridge connects only then; until then the 3D view says what it loads.
  const sceneryReady = useWorldStatus(state => state.started);
  const lifecycle = useBackendLifecycle();
  // Stopping also ends the connection, and with it the flight of a simulator that this page did not start and cannot stop.
  const [engaged, setEngaged] = useState(true);
  // One command waits for the one before, so that a quick second press is not lost.
  const commandsRef = useRef(Promise.resolve());
  const order = (command: 'start' | 'stop') => {
    setEngaged(command === 'start');
    commandsRef.current = commandsRef.current.then(() => lifecycle.command(command));
  };
  const session: Session = {
    link: linkState(engaged, lifecycle, stalled),
    lifecycle,
    start: () => order('start'),
    stop: () => order('stop'),
    reset: () => { if (lifecycle.backendActive) lifecycle.reset(); },
  };
  const { link } = session;
  const phase = missionPhase(latest, useSimulationStore(state => state.routePoints));
  const canStop = link === 'live' || link === 'waiting' || link === 'connecting';
  useShortcuts({ toggleFlight: canStop ? session.stop : session.start, reset: session.reset });
  useTraceRecorder();

  const mainRef = useRef<HTMLElement>(null);
  const [lift, setLift] = useState(0);
  // The aircraft stays in the middle of the part of the view that the charts leave free.
  useLayoutEffect(() => {
    const main = mainRef.current;
    const charts = main?.querySelector<HTMLElement>('.chart-strip');
    if (!operator || !main || !charts) {
      setLift(0);
      return;
    }
    const observer = new ResizeObserver(() => setLift(getComputedStyle(charts.parentElement!).position === 'absolute' ? 0.5 * charts.offsetHeight / main.offsetHeight : 0));
    observer.observe(main);
    observer.observe(charts);
    return () => observer.disconnect();
  }, [operator]);

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden">
      {engaged && <BackendTelemetryBridge />}
      <CommandBar session={session} />
      <main ref={mainRef} className={operator ? 'deck-main operator-scrollbar' : 'relative min-h-0 flex-1 overflow-hidden'}>
        <section className={operator ? 'deck-scene' : 'absolute inset-0'} aria-label="3D view">
          <FlightCanvas lift={lift} resetClassName={operator ? 'deck-follow' : 'bottom-4 left-4'} />
          {!operator && <CinematicTelemetryOverlay latest={latest} />}
          {operator && latest && (
            <div className="deck-phase panel pointer-events-none absolute z-10 px-3 py-2">
              <div className="text-lg font-bold leading-tight">{phase.label}</div>
              <div className="text-[0.8125rem] text-haze">{phase.detail}</div>
            </div>
          )}
          <div className={`pointer-events-none absolute z-20 grid place-items-center ${operator ? 'deck-message' : 'inset-0'}`}>{(link !== 'connecting' || sceneryReady) && <StateCard session={session} />}</div>
          <div className={`pointer-events-none absolute left-1/2 z-20 w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 ${operator ? 'bottom-3 xl:bottom-auto xl:top-3' : 'bottom-32 sm:bottom-auto sm:top-5'}`}><Notice /></div>
        </section>
        {operator && (
          <div className="deck">
            <section className="deck-pfd panel p-3" aria-label="Flight instruments">
              <PrimaryFlightDisplay latest={latest} flag={latest && link !== 'live' ? linkLabel(link) : undefined} />
            </section>
            <TrackingPanel latest={latest} />
            <ControlPanel latest={latest} session={session} />
            <ChartStrip />
          </div>
        )}
      </main>
    </div>
  );
}
