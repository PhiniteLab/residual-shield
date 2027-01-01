import { clamp } from '../../simulation/aero/flightVisualizationModel';
import { TelemetryPoint } from '../../simulation/contracts/telemetryTypes';
import { type RoutePoint } from '../../state/simulationStore';
import { distanceToRoute } from '../routes/geometry';

/** Nearer than this, the aircraft counts as being on its route. */
const ON_ROUTE_M = 50;

export function missionPhase(latest?: TelemetryPoint, route?: RoutePoint[] | null) {
  if (!latest) return { label: 'Before take-off', detail: 'on the runway', progress: 0 };
  if (latest.trajectoryProfile === 'fight_mode') {
    const fightElapsed = Math.max(0, latest.time - 18);
    if (latest.altitude < 35) return { label: 'Fight mode: take-off', detail: 'climb from the runway', progress: clamp(latest.airspeed / 90, 0, 0.3) };
    if (latest.altitude < 210) return { label: 'Fight mode: climb', detail: 'toward the manoeuvre area', progress: clamp(0.3 + latest.altitude / 240 * 0.35, 0.3, 0.65) };
    return {
      label: 'Fight mode: turns',
      detail: 'S-turn route; the extra rolls are drawn for show',
      progress: clamp(0.68 + (fightElapsed % 24) / 75, 0.68, 1),
    };
  }
  if (latest.trajectoryProfile?.startsWith('route_')) {
    if (latest.altitude < 8) return { label: 'Take-off roll', detail: 'on the runway', progress: clamp(latest.airspeed / 90, 0, 0.3) };
    if (route && distanceToRoute(route, latest.forwardPosition, latest.eastPosition) > ON_ROUTE_M) {
      return latest.flightMode === 'altitude_hold'
        ? { label: 'Toward the route', detail: `${latest.altitude.toFixed(0)} m high`, progress: 0.8 }
        : { label: 'Climb', detail: `target ${(latest.targetAltitude ?? 200).toFixed(0)} m`, progress: 0.5 };
    }
    return { label: 'On the route', detail: `${latest.altitude.toFixed(0)} m high`, progress: 1 };
  }
  const targetAltitude = latest.targetAltitude ?? 200;
  const circleStart = latest.circleStartTime ?? 0;
  if ((latest.time ?? 0) > 0 && circleStart > 0 && latest.time >= circleStart) {
    return { label: 'On the circle', detail: `${(latest.circleDiameter ?? 200).toFixed(0)} m across`, progress: 1 };
  }
  if (latest.altitude < 8) {
    return { label: 'Take-off roll', detail: 'on the runway', progress: clamp(latest.airspeed / 90, 0, 0.32) };
  }
  if (latest.altitude < targetAltitude - 12) {
    return { label: 'Climb', detail: `target ${targetAltitude.toFixed(0)} m`, progress: clamp(0.32 + latest.altitude / targetAltitude * 0.38, 0.32, 0.7) };
  }
  return { label: 'Straight leg', detail: 'before the circle', progress: 0.82 };
}
