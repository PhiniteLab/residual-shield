import { useSimulationStore } from '../../state/simulationStore';
import { envelopeStatus } from '../../simulation/aero/flightVisualizationModel';
import { TelemetryPoint } from '../../simulation/contracts/telemetryTypes';
import { PanelCard } from './PanelCard';

export function TelemetrySummary({ latest }: { latest?: TelemetryPoint }) {
  const backendActive = useSimulationStore(state => state.backendActive);
  const envelope = envelopeStatus(latest);
  const altErr = latest?.altitudeError;
  const spdErr = latest?.airspeedError;
  const distErr = latest?.distanceError;
  const wind = latest?.windSpeed ?? 0;

  const items: { label: string; value: string; tone?: string }[] = [
    { label: 'Mach', value: `M ${(latest?.mach ?? 0).toFixed(3)}` },
    { label: 'AoA α', value: `${(latest?.angleOfAttack ?? 0).toFixed(1)}°` },
    { label: 'Sideslip β', value: `${(latest?.sideslipAngle ?? 0).toFixed(1)}°` },
    { label: 'FPA γ', value: `${(latest?.flightPathAngle ?? 0).toFixed(1)}°` },
    { label: 'Nz', value: `${(latest?.loadFactorNz ?? 1).toFixed(2)} g` },
    { label: 'Pitch rate', value: `${(latest?.pitchRate ?? 0).toFixed(1)} °/s` },
    { label: 'Alt error', value: altErr === undefined ? '—' : `${altErr.toFixed(1)} m`, tone: Math.abs(altErr ?? 0) > 10 ? 'text-amber-300' : 'text-slate-100' },
    { label: 'Spd error', value: spdErr === undefined ? '—' : `${spdErr.toFixed(1)} m/s`, tone: Math.abs(spdErr ?? 0) > 3 ? 'text-amber-300' : 'text-slate-100' },
    { label: 'Dist error', value: distErr === undefined ? '—' : `${distErr.toFixed(1)} m` },
    { label: 'Wind |W|', value: `${wind.toFixed(2)} m/s` },
    { label: 'Autopilot', value: backendActive ? (latest?.autopilot || 'fixed_matlab') : 'offline' },
    { label: 'Mode', value: backendActive ? (latest?.flightMode ?? '—') : 'offline' },
  ];
  return (
    <PanelCard
      title="Live Telemetry"
      badge={
        <span className={`font-mono text-[9px] uppercase tracking-wider ${
          envelope.severity === 'nominal' ? 'text-emerald-300' : envelope.severity === 'caution' ? 'text-amber-300' : 'text-rose-300'
        }`}>
          ENV · {envelope.severity}
        </span>
      }
    >
      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 font-mono text-[10px] uppercase">
        {items.map(item => (
          <div key={item.label} className="flex flex-col">
            <span className="text-[9px] text-slate-500">{item.label}</span>
            <span className={`font-sans text-sm font-medium tabular-nums ${item.tone ?? 'text-slate-100'}`}>{item.value}</span>
          </div>
        ))}
      </div>
      {envelope.messages.length > 0 && (
        <div className="mt-2 rounded border border-amber-400/40 bg-amber-500/10 p-2 font-mono text-[9px] uppercase text-amber-200">
          {envelope.messages.join(' · ')}
        </div>
      )}
    </PanelCard>
  );
}
