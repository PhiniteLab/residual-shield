import { TelemetryPoint } from '../../simulation/contracts/telemetryTypes';
import { type BackendController, flownCount, useSimulationStore } from '../../state/simulationStore';
import { controllerColor, controllerOf } from '../operator/options';

/** Room beside the lines for the north arrow and the scale: the larger of a length and a share of the extent. */
const MARGIN = { metres: 45, share: 0.13 };
type Bounds = { west: number; east: number; south: number; north: number };
const EMPTY_BOUNDS: Bounds = { west: -150, east: 150, south: -20, north: 280 };

type GroundPoint = { north: number; east: number };

const ground = (point: TelemetryPoint): GroundPoint => ({ north: point.forwardPosition, east: point.eastPosition });
const routePoint = (point: TelemetryPoint): GroundPoint => ({
  north: point.referenceForwardPosition ?? point.forwardPosition,
  east: point.referenceEastPosition ?? point.eastPosition,
});

/** The live history cut where another controller took over; each part keeps the colour of the one that flew it. */
function flownParts(history: TelemetryPoint[], selected: BackendController) {
  const parts: { controller: BackendController; points: TelemetryPoint[] }[] = [];
  for (const point of history) {
    const controller = controllerOf(point.autopilot) ?? selected;
    const part = parts[parts.length - 1];
    if (part?.controller === controller) part.points.push(point);
    // The new part begins where the old one ends.
    else parts.push({ controller, points: part ? [part.points[part.points.length - 1], point] : [point] });
  }
  return parts;
}

/**
 * Plan view with north up: the route, the paths flown so far and the aircraft. `ghosts` are earlier flights of the other
 * controllers, drawn thin for the same stretch of flight time.
 */
export function RouteMap({ className = '', ghosts }: { className?: string; ghosts?: Partial<Record<BackendController, (GroundPoint & { time: number })[]>> }) {
  const history = useSimulationStore(state => state.telemetry.history);
  const plannedRoute = useSimulationStore(state => state.plannedRoute);
  const routePoints = useSimulationStore(state => state.routePoints);
  const routeClosed = useSimulationStore(state => state.routeClosed);
  const tracks = useSimulationStore(state => state.recordedTracks);
  const controller = useSimulationStore(state => state.backendController);
  const latest = useSimulationStore(state => state.latestTelemetry);

  const flown = tracks
    ? tracks
      .map(track => ({ controller: track.controller, points: latest ? track.points.slice(0, flownCount(track, latest.time)) : track.points }))
      .sort((a, b) => Number(a.controller === controller) - Number(b.controller === controller))
    : flownParts(history, controller);
  const since = history[0]?.time ?? 0;
  const ghostLines = Object.entries(ghosts ?? {}).map(([id, points]) => ({
    controller: id as BackendController, points: points.filter(point => point.time >= since && point.time <= (latest?.time ?? 0)),
  }));
  const route: GroundPoint[] = plannedRoute ?? (routePoints ? [...routePoints, ...(routeClosed ? routePoints.slice(0, 1) : [])] : history.map(routePoint));

  // A recorded flight is framed as a whole, runway included; a live one as far as it is known. Once the aircraft has come
  // to its route, only the route is framed, and a circle as far as the flights swing around it.
  const circleStart = latest?.circleStartTime ?? 0;
  const near = latest && (plannedRoute ?? routePoints)?.some(({ north, east }) => Math.hypot(north - latest.forwardPosition, east - latest.eastPosition) < 110);
  const framed = tracks
    ? near ? [...(plannedRoute ?? []), ...(latest ? [ground(latest)] : []), ...tracks.flatMap(track => track.points.filter(point => circleStart > 0 && point.time >= circleStart).map(ground))]
      : [...(plannedRoute ?? []), ...tracks.flatMap(track => track.points.map(ground))]
    : near && circleStart === 0 ? [...(routePoints ?? []), ground(latest)] : [
      ...(routePoints ?? []),
      ...history.filter(point => point.time >= circleStart).flatMap(point => [ground(point), routePoint(point)]),
      ...ghostLines.flatMap(ghost => ghost.points.filter(point => point.time >= circleStart)),
    ];
  const bounds = framed.length < 2 ? EMPTY_BOUNDS : framed.reduce<Bounds>((box, { north, east }) => ({
    west: Math.min(box.west, east), east: Math.max(box.east, east), south: Math.min(box.south, north), north: Math.max(box.north, north),
  }), { west: Infinity, east: -Infinity, south: Infinity, north: -Infinity });
  const extent = Math.max(bounds.east - bounds.west, bounds.north - bounds.south, 200);
  const size = extent + 2 * Math.max(MARGIN.metres, MARGIN.share * extent);
  const left = (bounds.west + bounds.east - size) / 2;
  const top = -(bounds.north + bounds.south + size) / 2;
  const unit = size / 100;
  const scale = [1000, 500, 200, 100].find(length => length <= size / 4) ?? 100;
  const line = (points: GroundPoint[]) => points.map(({ north, east }) => `${east.toFixed(1)},${(-north).toFixed(1)}`).join(' ');

  return (
    <svg viewBox={`${left} ${top} ${size} ${size}`} className={className} role="img" aria-label="Map of the route in magenta and of the flown paths, north up">
      <polyline points={line(route)} fill="none" stroke="var(--color-route)" strokeWidth={1.5 * unit} strokeLinejoin="round" />
      {ghostLines.map(ghost => (
        <polyline key={ghost.controller} points={line(ghost.points)} fill="none" stroke={controllerColor(ghost.controller)} strokeWidth={0.7 * unit} strokeLinejoin="round" />
      ))}
      {flown.map((track, index) => (
        <polyline key={index} points={line(track.points.filter((_, place) => place % 3 === 0 || place === track.points.length - 1).map(ground))} fill="none" stroke={controllerColor(track.controller)} strokeWidth={(!tracks || track.controller === controller ? 1.6 : 0.7) * unit} strokeLinejoin="round" />
      ))}
      {latest && (
        <g transform={`translate(${latest.eastPosition} ${-latest.forwardPosition}) rotate(${latest.yawAngle}) scale(${unit})`}>
          <path d="M0-5 6.5 3.4 0 1 -6.5 3.4Z" fill="var(--color-ice)" stroke="var(--color-night)" strokeWidth={0.8} />
        </g>
      )}
      <g transform={`translate(${left} ${top}) scale(${unit})`} fill="var(--color-haze)" fontSize={6.4}>
        <path d="M6.5 15V5M4 8l2.5-3L9 8" fill="none" stroke="currentColor" strokeWidth={1} color="var(--color-haze)" />
        <text x={11} y={12}>N</text>
        <path d={`M95 95h${-scale / unit}`} stroke="var(--color-haze)" strokeWidth={1} />
        <text x={95} y={92} textAnchor="end" stroke="var(--color-night)" strokeWidth={2} paintOrder="stroke">{scale} m</text>
      </g>
    </svg>
  );
}
