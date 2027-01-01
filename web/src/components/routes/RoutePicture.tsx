import { type BackendTrajectoryProfile } from '../../state/simulationStore';

// Sketches of the shapes in a field of 80 by 56, drawn as on the map: north is up. Only the climbing one is seen from the side.
const SKETCHES: Record<string, string> = {
  runway_takeoff_accel_200: 'M26 52V22a14 14 0 1 1 28 0a14 14 0 1 1 -28 0',
  route_circle: 'M60 28a20 20 0 1 1 -40 0a20 20 0 1 1 40 0',
  route_figure_eight: 'M40 28C54 20 54 4 40 4S26 20 40 28S54 52 40 52S26 36 40 28',
  route_racetrack: 'M28 16a12 12 0 0 1 24 0V40a12 12 0 0 1 -24 0Z',
  route_square: 'M24 8H56a4 4 0 0 1 4 4V44a4 4 0 0 1 -4 4H24a4 4 0 0 1 -4 -4V12a4 4 0 0 1 4 -4Z',
  route_survey: 'M12 48V12a5 5 0 0 1 10 0V44a5 5 0 0 0 10 0V12a5 5 0 0 1 10 0V44a5 5 0 0 0 10 0V12a5 5 0 0 1 10 0V48',
  route_spiral: 'M20 44C20 52 60 52 60 43S20 36 20 32S60 40 60 31S20 24 20 20S60 28 60 19S42 11 34 13',
  fight_mode: 'M14 50C14 34 34 40 34 26S54 22 54 12S66 6 68 6',
};

/** The shape of a route: the real one where its points are known, a sketch otherwise. */
export function RoutePicture({ profile, points, closed = false, className = '' }: {
  profile: BackendTrajectoryProfile;
  points?: readonly { north: number; east: number }[] | null;
  closed?: boolean;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 80 56" className={className} fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {points && points.length > 1
        ? <FittedLine points={points} closed={closed} />
        : SKETCHES[profile]
          ? <path d={SKETCHES[profile]} stroke="var(--color-route)" strokeWidth={2.5} />
          // Nothing drawn yet: three points and a pencil line.
          : (
            <g stroke="var(--color-route)" strokeWidth={2.5}>
              <path d="M16 42L34 16L64 30" strokeDasharray="1 6" />
              {[[16, 42], [34, 16], [64, 30]].map(([x, y]) => <circle key={x} cx={x} cy={y} r={4} fill="var(--color-route)" />)}
            </g>
          )}
    </svg>
  );
}

function FittedLine({ points, closed }: { points: readonly { north: number; east: number }[]; closed: boolean }) {
  const north = points.map(point => point.north);
  const east = points.map(point => point.east);
  const [top, left] = [Math.max(...north), Math.min(...east)];
  const [height, width] = [top - Math.min(...north), Math.max(...east) - left];
  const scale = Math.min(44 / Math.max(height, 1), 68 / Math.max(width, 1));
  const place = (point: { north: number; east: number }) => `${(40 + (point.east - left - width / 2) * scale).toFixed(1)} ${(28 + (top - point.north - height / 2) * scale).toFixed(1)}`;
  return <path d={`M${points.map(place).join('L')}${closed ? 'Z' : ''}`} stroke="var(--color-route)" strokeWidth={2.5} />;
}
