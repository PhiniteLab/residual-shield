import { type DrawnRoute } from '../../state/simulationStore';
import { LIMITS } from './geometry';

const STORAGE_KEY = 'uav-console.drawn-route';
const inside = (value: unknown, [low, high]: readonly [number, number]) => typeof value === 'number' && value >= low && value <= high;

/** The last drawing of this browser; an empty one if there is none or if it is not usable. */
export function loadDrawing(): DrawnRoute {
  try {
    const { points, height } = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<DrawnRoute>;
    const usable = Array.isArray(points) && points.length <= LIMITS.points[1] && inside(height, LIMITS.height)
      && points.every(point => Array.isArray(point) && inside(point[0], LIMITS.north) && inside(point[1], LIMITS.east));
    if (usable) return { points, height: height as number };
  } catch {
    // Storage may be closed to the page, or hold something else.
  }
  return { points: [], height: 200 };
}

export function saveDrawing(route: DrawnRoute) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(route));
  } catch {
    // Without storage the drawing lasts as long as the page.
  }
}
