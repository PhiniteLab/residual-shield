import { useEffect } from 'react';
import { create } from 'zustand';
import { type BackendController, type RecordedTrack, useSimulationStore } from '../../state/simulationStore';
import { type TelemetryPoint } from '../../simulation/contracts/telemetryTypes';
import { controllerOf } from './options';

/** Where a controller flew and how far from its route, over flight time. */
export type TraceSample = { time: number; distance: number; north: number; east: number };
export type Traces = Partial<Record<BackendController, TraceSample[]>>;

const SAMPLE_INTERVAL_S = 0.2;
// Ten minutes of flight per controller.
const MAX_SAMPLES = 3000;

/** The last flight of each controller in the chosen mission and wind, so that they can be laid over each other. */
export const useControllerTraces = create<{ traces: Traces }>(() => ({ traces: {} }));

/**
 * Measures the distance to the route, point after point in the order of one flight: to the runway line in the first
 * climb, then to the line that the aircraft was sent along. The backend's own error does not serve alone: its reference point
 * follows the aircraft in the climb, and waits at the end of the leg while the aircraft flies on. Across the direction
 * in which the reference point last moved, it does. Fight mode has no fixed route; there it is the whole distance to
 * the moving reference point.
 */
export function routeMeter() {
  let north = NaN;
  let east = NaN;
  let along = { north: 1, east: 0 };
  let climbed = false;
  return (point: TelemetryPoint) => {
    const reference = { north: point.referenceForwardPosition ?? 0, east: point.referenceEastPosition ?? 0 };
    const moved = Math.hypot(reference.north - north, reference.east - east);
    if (moved > 0.5) along = { north: (reference.north - north) / moved, east: (reference.east - east) / moved };
    ({ north, east } = reference);
    if (point.trajectoryProfile === 'fight_mode') return point.horizontalReferenceError ?? 0;
    climbed ||= point.flightMode === 'altitude_hold';
    if (!climbed) return Math.abs(point.eastPosition);
    return Math.abs((point.eastPosition - east) * along.north - (point.forwardPosition - north) * along.east);
  };
}

const toSample = (point: TelemetryPoint, distance: number): TraceSample => ({ time: point.time, distance, north: point.forwardPosition, east: point.eastPosition });

/** Traces of complete recorded flights, for a view that shows recordings. */
export const recordedTraces = (tracks: RecordedTrack[]): Traces =>
  Object.fromEntries(tracks.map(({ controller, points }) => {
    const measure = routeMeter();
    return [controller, points.map(point => toSample(point, measure(point)))];
  }));

/** The sample of a trace at a flight time, if the controller flew then. */
export function sampleAt(trace: TraceSample[] | undefined, time: number) {
  if (!trace) return undefined;
  let low = 0;
  let high = trace.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (trace[middle].time < time - SAMPLE_INTERVAL_S / 2) low = middle + 1; else high = middle;
  }
  const sample = trace[low];
  return sample && Math.abs(sample.time - time) <= 2 * SAMPLE_INTERVAL_S ? sample : undefined;
}

/** How far the aircraft is from its route now. */
export function useRouteDistance() {
  const latest = useSimulationStore(state => state.latestTelemetry);
  const selected = useSimulationStore(state => state.backendController);
  const traces = useControllerTraces(state => state.traces);
  return latest && sampleAt(traces[controllerOf(latest.autopilot) ?? selected], latest.time)?.distance;
}

/** Collects the traces while the live view is open. */
export function useTraceRecorder() {
  useEffect(() => {
    // Controllers that have flown in the current flight; their trace grows, the others keep that of an earlier flight.
    let flown = new Set<BackendController>();
    let lastTime = -Infinity;
    let measure = routeMeter();
    const unsubscribe = useSimulationStore.subscribe((state, before) => {
      if (state.backendEffectMode !== before.backendEffectMode || state.backendTrajectoryProfile !== before.backendTrajectoryProfile || state.drawnRoute !== before.drawnRoute) {
        flown = new Set();
        useControllerTraces.setState({ traces: {} });
      }
      const point = state.latestTelemetry;
      if (!point || point === before.latestTelemetry) return;
      if (point.time < lastTime) {
        flown = new Set();
        measure = routeMeter();
        lastTime = -Infinity;
      }
      const controller = controllerOf(point.autopilot);
      // A new connection begins with a frame or two of the simulator's own default controller.
      if (!controller || controller !== state.backendController || point.time - lastTime < SAMPLE_INTERVAL_S - 0.005) return;
      lastTime = point.time;
      const { traces } = useControllerTraces.getState();
      const earlier = flown.has(controller) ? traces[controller] ?? [] : [];
      flown.add(controller);
      useControllerTraces.setState({ traces: { ...traces, [controller]: [...earlier, toSample(point, measure(point))].slice(-MAX_SAMPLES) } });
    });
    return unsubscribe;
  }, []);
}
