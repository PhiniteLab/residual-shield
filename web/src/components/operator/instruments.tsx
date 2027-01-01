import { CONTROL_SURFACE_LIMITS, clamp, type ControlSurfaceName } from '../../simulation/aero/flightVisualizationModel';
import { type TelemetryPoint } from '../../simulation/contracts/telemetryTypes';

const SURFACES: { name: ControlSurfaceName; label: string }[] = [
  { name: 'leftAileron', label: 'Left aileron' },
  { name: 'rightAileron', label: 'Right aileron' },
  { name: 'elevator', label: 'Elevator' },
  { name: 'rudder', label: 'Rudder' },
];

/** Deflections between the limits of each surface, and the throttle. */
export function ControlSurfaces({ latest }: { latest?: TelemetryPoint }) {
  return (
    <section aria-label="Control surfaces">
      <h2 className="mb-2 text-[0.8125rem]">Control surfaces</h2>
      <dl className="space-y-1.5">
        {SURFACES.map(({ name, label }) => {
          const { min, max } = CONTROL_SURFACE_LIMITS[name];
          const value = latest?.[name] ?? 0;
          return <Bar key={name} label={label} from={-min / (max - min)} to={(value - min) / (max - min)} text={`${value.toFixed(1)}°`} />;
        })}
        <Bar label="Throttle" from={0} to={latest?.throttle ?? 0} text={`${((latest?.throttle ?? 0) * 100).toFixed(0)} %`} />
      </dl>
    </section>
  );
}

/** A bar between two shares of the full range. */
function Bar({ label, from, to, text }: { label: string; from: number; to: number; text: string }) {
  const [origin, end] = [from, to].map(share => clamp(share, 0, 1) * 100);
  return (
    <div className="grid grid-cols-[5.5rem_1fr_3rem] items-center gap-2 text-xs">
      <dt className="text-haze">{label}</dt>
      <dd className="relative h-1.5 rounded-full bg-seam/60" aria-hidden>
        <span className="absolute inset-y-0 rounded-full bg-ice" style={{ left: `${Math.min(origin, end)}%`, width: `${Math.abs(end - origin)}%` }} />
        <span className="absolute -inset-y-1 w-px bg-haze" style={{ left: `${origin}%` }} />
      </dd>
      <dd className="text-right tabular-nums">{text}</dd>
    </div>
  );
}
