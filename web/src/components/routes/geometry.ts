/** What the backend accepts for a drawn route; metres from the start of the runway. */
export const LIMITS = { points: [3, 24], north: [-500, 4000], east: [-2000, 2000], height: [80, 400] } as const;
export const RUNWAY_LENGTH_M = 1700;

/** Shortest horizontal distance from a place to the line through the points. */
export function distanceToRoute(points: readonly { north: number; east: number }[], north: number, east: number) {
  let least = Infinity;
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1];
    const to = points[index];
    const [dn, de] = [to.north - from.north, to.east - from.east];
    const length = dn * dn + de * de;
    const share = length === 0 ? 0 : Math.min(Math.max(((north - from.north) * dn + (east - from.east) * de) / length, 0), 1);
    least = Math.min(least, Math.hypot(north - from.north - share * dn, east - from.east - share * de));
  }
  return least;
}
