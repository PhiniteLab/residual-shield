import { BackendLifecycle } from '../../simulation/backend/useBackendLifecycle';
import { PanelCard } from './PanelCard';

export function BackendDiagnosticsPanel({ lifecycle }: { lifecycle: BackendLifecycle }) {
  const { status, backendActive } = lifecycle;
  return (
    <PanelCard
      title="Backend Diagnostics"
      badge={<span className="font-mono text-[9px] uppercase text-slate-500">{backendActive ? 'WS open' : 'offline'}</span>}
    >
      <div className="space-y-1.5 font-mono text-[10px] uppercase">
        <div className="flex justify-between">
          <span className="text-slate-500">Process</span>
          <span className="text-slate-100">{status.state}{status.pid ? ` · pid ${status.pid}` : ''}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-500">Health</span>
          <span className={backendActive ? 'text-emerald-300' : 'text-slate-400'}>{backendActive ? 'streaming' : 'no frames'}</span>
        </div>
        <div className="rounded border border-slate-700 bg-slate-950/70 p-1.5 text-[9px] normal-case leading-snug text-slate-300">
          {status.message ?? '—'}
        </div>
        {status.state === 'unavailable' && (
          <div className="rounded border border-amber-500/40 bg-amber-500/10 p-1.5 text-[9px] normal-case text-amber-100">
            Start button only works inside the Vite dev server. Fallback: <span className="font-mono">cd backend && ../.venv/bin/python -m uavsim.server</span>
          </div>
        )}
      </div>
    </PanelCard>
  );
}
