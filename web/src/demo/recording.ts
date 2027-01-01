import { type BackendFrame, mapBackendFrameToTelemetry } from '../simulation/backend/frameMapper';
import { TelemetryPoint } from '../simulation/contracts/telemetryTypes';
import { headingErrorDegrees, normalizeDegrees } from '../simulation/math/angles';
import { type BackendController, type BackendTrajectoryProfile, type RoutePoint } from '../state/simulationStore';

// Files written by scripts/record_demo_flights.py.

export type AirId = 'calm' | 'crosswind' | 'crosswind-uncorrected';
export type DemoRoute = Extract<BackendTrajectoryProfile, 'route_figure_eight' | 'route_racetrack' | 'route_survey' | 'route_spiral' | 'runway_takeoff_accel_200'>;
export type PhaseId = 'takeoff' | 'climb' | 'approach' | 'route' | 'straight' | 'circle';

/** Columns are keyed by their path in a live frame, such as `uav_state.position.0`. */
type Recording = {
  samples: number;
  phases_s: Partial<Record<PhaseId, number>>;
  route: { points: [number, number, number][] } | { altitude_m: number; leg: [number, number][]; circle_center: [number, number]; circle_radius_m: number };
  path_error_m: number[];
  constants: Record<string, number | string>;
  columns: Record<string, (number | string)[]>;
};

/** One recorded flight; the point at index i belongs to the time (i + 1) * interval. */
export type Flight = {
  interval: number;
  points: TelemetryPoint[];
  /** Phases in the order in which they begin, with their start in seconds. */
  phases: { id: PhaseId; begin: number }[];
  route: RoutePoint[];
  /** Distance to the route at each point in metres. */
  pathError: number[];
};

/** The flights of all controllers along one route in one wind. */
export type FlightSet = { flights: Record<BackendController, Flight>; /** How far their paths along the route are apart at most, in metres. */ gap: number };

async function fetchJson<T>(file: string): Promise<T> {
  const response = await fetch(`${import.meta.env.BASE_URL}demo/${file}`);
  if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
  return response.json() as Promise<T>;
}

const loaded = new Map<string, Promise<FlightSet>>();

/** Load the flights of one route in one wind, once; a failed download is tried again at the next call. */
export function fetchFlights(route: DemoRoute, air: AirId): Promise<FlightSet> {
  const name = `${route}.${air}`;
  let set = loaded.get(name);
  if (!set) {
    set = fetchJson<{ interval_s: number; path_gap_m: number; flights: Record<BackendController, Recording> }>(`${name}.json`).then(({ interval_s, path_gap_m, flights }) => ({
      gap: path_gap_m,
      flights: Object.fromEntries(Object.entries(flights).map(([id, recording]) => [id, decode(recording, interval_s)])) as Record<BackendController, Flight>,
    }));
    set.catch(() => loaded.delete(name));
    loaded.set(name, set);
  }
  return set;
}

/** Put a value at a dotted path; a number in the path is an index into a list. */
function assign(target: Record<string, unknown>, path: string, value: unknown) {
  const keys = path.split('.');
  let node = target;
  keys.slice(0, -1).forEach((key, depth) => {
    node[key] ??= /^\d+$/.test(keys[depth + 1]) ? [] : {};
    node = node[key] as Record<string, unknown>;
  });
  node[keys[keys.length - 1]] = value;
}

/** Rebuild the live frames and read them with the mapper of the live view. */
function decode({ samples, phases_s, route, path_error_m, constants, columns }: Recording, interval_s: number): Flight {
  const points = Array.from({ length: samples }, (_, index) => {
    const frame: Record<string, unknown> = {};
    for (const [path, value] of Object.entries(constants)) assign(frame, path, value);
    for (const [path, values] of Object.entries(columns)) assign(frame, path, values[index]);
    return { ...mapBackendFrameToTelemetry(frame as BackendFrame), time: (index + 1) * interval_s };
  });
  return { interval: interval_s, points, phases: (Object.entries(phases_s) as [PhaseId, number][]).map(([id, begin]) => ({ id, begin })).sort((a, b) => a.begin - b.begin), route: routePoints(route), pathError: path_error_m };
}

/** Index of the last sample at or before a time; the first sample stands for everything before it. */
export function sampleIndex(flight: Flight, time: number) {
  return Math.min(Math.max(Math.floor(time / flight.interval + 1e-6) - 1, 0), flight.points.length - 1);
}

const ANGLES = ['rollAngle', 'pitchAngle', 'yawAngle', 'flightPathAngle'] as const;
const LINEAR = ['forwardPosition', 'eastPosition', 'altitude', 'leftAileron', 'rightAileron', 'elevator', 'rudder', 'throttle'] as const;

/** Telemetry between two samples, for a smooth picture; only the values that the 3D view draws are interpolated. */
export function telemetryAt(flight: Flight, time: number): TelemetryPoint {
  const index = sampleIndex(flight, time);
  const before = flight.points[index];
  const after = flight.points[Math.min(index + 1, flight.points.length - 1)];
  const share = Math.min(Math.max((time - before.time) / flight.interval, 0), 1);
  const point = { ...before, time };
  for (const key of LINEAR) point[key] = before[key] + (after[key] - before[key]) * share;
  for (const key of ANGLES) point[key] = normalizeDegrees(before[key] + headingErrorDegrees(before[key], after[key]) * share);
  return point;
}

/** The route as one line. That of the classic mission is a straight leg and the circle that starts at its end. */
function routePoints(route: Recording['route']): RoutePoint[] {
  if ('points' in route) return route.points.map(([north, east, altitude]) => ({ north, east, altitude }));
  const { altitude_m, leg, circle_center: [north, east], circle_radius_m } = route;
  const [endNorth, endEast] = leg[leg.length - 1];
  const entry = Math.atan2(endEast - east, endNorth - north);
  const circle = Array.from({ length: 121 }, (_, index) => {
    const angle = entry + index / 120 * 2 * Math.PI;
    return { north: north + circle_radius_m * Math.cos(angle), east: east + circle_radius_m * Math.sin(angle), altitude: altitude_m };
  });
  return [...leg.map(([n, e]) => ({ north: n, east: e, altitude: altitude_m })), ...circle];
}
