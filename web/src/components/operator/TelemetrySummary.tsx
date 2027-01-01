import { envelopeStatus } from '../../simulation/aero/flightVisualizationModel';
import { type TelemetryPoint } from '../../simulation/contracts/telemetryTypes';
import { useSimulationStore } from '../../state/simulationStore';
import { CONTROLLER_OPTIONS } from './options';

const SEVERITY = {
  nominal: { label: 'Within limits', dot: 'bg-go' },
  caution: { label: 'Caution', dot: 'bg-alert' },
  critical: { label: 'Limit exceeded', dot: 'bg-fault' },
};

const fixed = (value: number | undefined, digits: number, unit: string) => (value === undefined ? '—' : `${value.toFixed(digits)}${unit.startsWith('°') ? '' : ' '}${unit}`);

/** The raw values of the current frame. */
export function TelemetrySummary({ latest }: { latest?: TelemetryPoint }) {
  const backendActive = useSimulationStore(state => state.backendActive);
  const envelope = envelopeStatus(latest);
  const severity = SEVERITY[envelope.severity];
  const controller = CONTROLLER_OPTIONS.find(option => option.controller === latest?.autopilot)?.label ?? latest?.autopilot;
  const rows: [string, string][] = [
    ['Mach number', latest ? latest.mach.toFixed(3) : '—'],
    ['Pitch', fixed(latest?.pitchAngle, 1, '°')],
    ['Bank', fixed(latest?.rollAngle, 1, '°')],
    ['Heading', fixed(latest && (latest.yawAngle + 360) % 360, 0, '°')],
    ['Angle of attack', fixed(latest?.angleOfAttack, 1, '°')],
    ['Sideslip', fixed(latest?.sideslipAngle, 1, '°')],
    ['Flight path angle', fixed(latest?.flightPathAngle, 1, '°')],
    ['Pitch rate', fixed(latest?.pitchRate, 1, '°/s')],
    ['Load factor', fixed(latest?.loadFactorNz, 2, 'g')],
    ['Altitude error', fixed(latest?.altitudeError, 1, 'm')],
    ['Airspeed error', fixed(latest?.airspeedError, 1, 'm/s')],
    ['Distance error', fixed(latest?.distanceError, 1, 'm')],
    ['Wind speed', fixed(latest?.windSpeed, 2, 'm/s')],
    ['Controller', (backendActive && controller) || '—'],
    ['Flight mode', (backendActive && latest?.flightMode?.replace(/_/g, ' ')) || '—'],
  ];
  return (
    <section aria-label="Telemetry">
      <div className="mb-2 flex items-center justify-between gap-2 text-[0.8125rem]">
        <h2>Telemetry</h2>
        {latest && <span className="flex items-center gap-1.5 text-xs"><span className={`h-2 w-2 rounded-full ${severity.dot}`} />{severity.label}</span>}
      </div>
      {envelope.messages.length > 0 && <p className="mb-2 text-xs text-alert">{envelope.messages.join(', ')}</p>}
      <dl className="divide-y divide-seam/40 text-xs">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-3 py-1">
            <dt className="text-haze">{label}</dt>
            <dd className="text-right text-[0.8125rem] tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
