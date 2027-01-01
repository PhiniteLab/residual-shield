import { useEffect, useRef, useState } from 'react';
import { CONTROLLER_OPTIONS } from '../components/operator/options';
import { poseSource } from '../components/scene/viewPose';
import { useWorldStatus } from '../components/scene/world/files';
import { useSimulationStore } from '../state/simulationStore';
import { type AirId, type DemoRoute, fetchFlights, type Flight, type FlightSet, sampleIndex, telemetryAt } from './recording';

const CONTROLLERS = CONTROLLER_OPTIONS.map(option => option.controller);

/** Plays recorded flights into the store that live telemetry also fills. The flight starts at rest on the runway. */
export function useDemoPlayer() {
  const [air, setAir] = useState<AirId>('crosswind');
  const [route, setRoute] = useState<DemoRoute>('route_figure_eight');
  const [set, setSet] = useState<FlightSet & { route: DemoRoute } | null>(null);
  const flights = set?.flights ?? null;
  // Someone who asked for less motion starts the flight by hand.
  const [playing, setPlaying] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const controller = useSimulationStore(state => state.backendController);
  const setController = useSimulationStore(state => state.setBackendController);
  const flight = flights?.[controller] ?? null;
  const flightRef = useRef<Flight | null>(null);
  const timeRef = useRef(0);

  const seek = (time: number) => {
    const shown = flightRef.current;
    if (!shown) return;
    timeRef.current = Math.min(Math.max(time, 0), shown.points.length * shown.interval);
    useSimulationStore.getState().showTelemetry(shown.points.slice(0, sampleIndex(shown, timeRef.current) + 1));
  };

  useEffect(() => {
    poseSource.current = () => (flightRef.current ? telemetryAt(flightRef.current, timeRef.current) : undefined);
    return () => { poseSource.current = null; };
  }, []);

  useEffect(() => {
    let current = true;
    fetchFlights(route, air)
      .then((loaded) => { if (current) setSet({ ...loaded, route }); })
      .catch((reason: unknown) => { if (current) setError(reason instanceof Error ? reason.message : String(reason)); });
    return () => { current = false; };
  }, [route, air, attempt]);

  const flownRouteRef = useRef(route);
  // Another controller or wind continues at the same time of the flight; another route starts on the runway.
  useEffect(() => {
    if (!set) return;
    const { flights } = set;
    if (flownRouteRef.current !== set.route) timeRef.current = 0;
    flownRouteRef.current = set.route;
    const store = useSimulationStore.getState();
    flightRef.current = flights[controller];
    store.setRecording(flights[controller].route, CONTROLLERS.map(id => ({ controller: id, points: flights[id].points })));
    store.setBackendActive(true);
    seek(timeRef.current);
  }, [set, controller]);

  // The flight waits for the picture, so that it begins with a visible take-off.
  const started = useWorldStatus(state => state.started);
  useEffect(() => {
    if (!playing || !started) return;
    let previous: number | undefined;
    let request = requestAnimationFrame(function advance(now) {
      request = requestAnimationFrame(advance);
      // A hidden tab stops the animation; the flight waits instead of jumping ahead.
      const elapsed = Math.min((now - (previous ?? now)) / 1000, 0.25);
      previous = now;
      const shown = flightRef.current;
      if (!shown) return;
      if (timeRef.current + elapsed > shown.points.length * shown.interval) {
        seek(0);
        return;
      }
      const before = sampleIndex(shown, timeRef.current);
      timeRef.current += elapsed;
      const store = useSimulationStore.getState();
      for (const point of shown.points.slice(before + 1, sampleIndex(shown, timeRef.current) + 1)) {
        store.setTime(point.time);
        store.addTelemetry(point);
      }
    });
    return () => cancelAnimationFrame(request);
  }, [playing, started]);

  return {
    route, air, setAir, set, controller, setController, flights, flight, playing, error, seek,
    // Only the classic circle was also flown without the heading correction.
    chooseRoute: (next: DemoRoute) => {
      setRoute(next);
      if (next !== 'runway_takeoff_accel_200' && air === 'crosswind-uncorrected') setAir('crosswind');
    },
    togglePlaying: () => setPlaying(value => !value),
    restart: () => { seek(0); setPlaying(true); },
    retry: () => { setError(null); setAttempt(value => value + 1); },
  };
}

export type DemoPlayer = ReturnType<typeof useDemoPlayer>;
