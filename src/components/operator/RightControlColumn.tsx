import { useState } from 'react';
import { BackendLifecycle } from '../../simulation/backend/useBackendLifecycle';
import { TelemetryPoint } from '../../simulation/contracts/telemetryTypes';
import { BackendDiagnosticsPanel } from './BackendDiagnosticsPanel';
import { ControllerPanel, MissionProfilePanel, WindEffectsPanel } from './MissionPanels';
import { TelemetrySummary } from './TelemetrySummary';
import { StatusPill } from './TopBar';

type OperatorRightTab = 'mission' | 'telemetry' | 'system';

export function RightControlColumn({ latest, lifecycle }: { latest?: TelemetryPoint; lifecycle: BackendLifecycle }) {
  const [activeTab, setActiveTab] = useState<OperatorRightTab>('mission');
  const tabs: { id: OperatorRightTab; label: string; hint: string }[] = [
    { id: 'mission', label: 'Mission', hint: 'profile, controller, wind' },
    { id: 'telemetry', label: 'Telemetry', hint: 'live values' },
    { id: 'system', label: 'System', hint: 'backend' },
  ];
  return (
    <aside className="z-10 flex min-h-0 w-[22rem] shrink-0 flex-col overflow-hidden border-l border-cyan-400/20 bg-gradient-to-b from-slate-950/95 via-slate-950/88 to-slate-900/92 shadow-[-12px_0_38px_rgba(2,6,23,0.38)] backdrop-blur">
      <div className="border-b border-cyan-400/15 px-3 py-2.5">
        <div className="flex items-center justify-between">
          <div>
            <div className="font-mono text-[9px] uppercase tracking-[0.34em] text-cyan-300/80">Operator Tab</div>
            <div className="mt-0.5 font-sans text-sm font-semibold text-slate-100">Controls & Telemetry</div>
          </div>
          <StatusPill active={lifecycle.backendActive} state={lifecycle.status.state} />
        </div>
        <div className="mt-3 grid grid-cols-3 gap-1 rounded-xl border border-slate-700/70 bg-slate-950/70 p-1">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                title={tab.hint}
                className={`rounded-lg px-2 py-2 text-left transition ${
                  active
                    ? 'bg-cyan-400/15 text-cyan-100 shadow-[0_0_18px_rgba(34,211,238,0.16)]'
                    : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-100'
                }`}
              >
                <div className="font-mono text-[9px] uppercase tracking-wider">{tab.label}</div>
                <div className="mt-0.5 truncate font-mono text-[7px] uppercase text-slate-500">{tab.hint}</div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="operator-scrollbar min-h-0 flex-1 overflow-y-auto p-3">
        {activeTab === 'mission' && (
          <div className="space-y-3">
            <MissionProfilePanel />
            <ControllerPanel />
            <WindEffectsPanel />
          </div>
        )}
        {activeTab === 'telemetry' && <TelemetrySummary latest={latest} />}
        {activeTab === 'system' && <BackendDiagnosticsPanel lifecycle={lifecycle} />}
      </div>
    </aside>
  );
}
