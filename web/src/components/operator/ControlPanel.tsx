import { useState } from 'react';
import { type TelemetryPoint } from '../../simulation/contracts/telemetryTypes';
import { BackendDiagnosticsPanel } from './BackendDiagnosticsPanel';
import { type Session } from './connection';
import { ControlSurfaces } from './instruments';
import { ControllerPanel, MissionProfilePanel, WindEffectsPanel } from './MissionPanels';
import { TelemetrySummary } from './TelemetrySummary';

const TABS = ['Flight', 'Telemetry', 'System'] as const;

/** The choices of the flight; raw values and the state of the simulator wait behind the other two tabs. */
export function ControlPanel({ latest, session }: { latest?: TelemetryPoint; session: Session }) {
  const [tab, setTab] = useState<(typeof TABS)[number]>('Flight');
  return (
    <aside className="panel flex min-h-0 flex-col" aria-label="Controls">
      <div role="group" aria-label="Panel" className="switch m-2 mb-0 grid grid-cols-3">
        {TABS.map(name => (
          <button key={name} type="button" aria-pressed={tab === name} onClick={() => setTab(name)}>{name}</button>
        ))}
      </div>
      <div className="operator-scrollbar min-h-0 flex-1 overflow-y-auto p-3">
        {tab === 'Flight' && (
          <div className="space-y-3">
            <MissionProfilePanel />
            <ControllerPanel />
            <WindEffectsPanel />
          </div>
        )}
        {tab === 'Telemetry' && (
          <div className="space-y-4">
            <TelemetrySummary latest={latest} />
            <ControlSurfaces latest={latest} />
          </div>
        )}
        {tab === 'System' && <BackendDiagnosticsPanel lifecycle={session.lifecycle} />}
      </div>
    </aside>
  );
}
