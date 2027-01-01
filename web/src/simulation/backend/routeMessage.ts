import { type RoutePoint } from '../../state/simulationStore';
import { type RouteMessage } from '../contracts/backendMessages';

/** The route in a message of the backend, if it is a complete one. */
export function readRoute(message: unknown): { profile: string; closed: boolean; points: RoutePoint[] } | undefined {
  const { type, schema_version, profile, closed, points } = (message ?? {}) as Partial<RouteMessage>;
  if (type !== 'route' || schema_version !== 1 || typeof profile !== 'string' || !Array.isArray(points) || points.length < 2) return undefined;
  if (!points.every(point => Array.isArray(point) && point.length >= 3 && point.slice(0, 3).every(Number.isFinite))) return undefined;
  return { profile, closed: closed === true, points: points.map(([north, east, altitude]) => ({ north, east, altitude })) };
}
