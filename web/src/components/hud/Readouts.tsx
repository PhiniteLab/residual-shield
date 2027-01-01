import { TelemetryPoint } from '../../simulation/contracts/telemetryTypes';

/** Flight values that matter at a glance. */
export function Readouts({ latest, className = '' }: { latest?: TelemetryPoint; className?: string }) {
  const values = [
    { label: 'Airspeed', value: (latest?.airspeed ?? 0).toFixed(1), unit: 'm/s' },
    { label: 'Altitude', value: (latest?.altitude ?? 0).toFixed(0), unit: 'm' },
    { label: 'Bank', value: String(Math.round(latest?.rollAngle ?? 0) || 0), unit: '°' },
    { label: 'Throttle', value: ((latest?.throttle ?? 0) * 100).toFixed(0), unit: '%' },
  ];
  return (
    <dl className={`grid grid-cols-4 gap-x-5 ${className}`}>
      {values.map(({ label, value, unit }) => (
        <div key={label} className="min-w-14">
          <dt className="text-xs text-haze">{label}</dt>
          <dd className="whitespace-nowrap text-lg leading-tight tabular-nums">{value}<span className="ml-0.5 text-xs text-haze">{unit}</span></dd>
        </div>
      ))}
    </dl>
  );
}
