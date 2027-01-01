import { useSimulationStore } from '../../state/simulationStore';
import { BackendLifecycle } from '../../simulation/backend/useBackendLifecycle';

export function StatusPill({ active, state }: { active: boolean; state: string }) {
  const tone = active
    ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200'
    : state === 'error' || state === 'unavailable'
      ? 'border-rose-400/60 bg-rose-500/15 text-rose-200'
      : state === 'starting' || state === 'stopping'
        ? 'border-amber-400/60 bg-amber-500/15 text-amber-200'
        : 'border-slate-600 bg-slate-800/70 text-slate-300';
  const dot = active
    ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]'
    : state === 'error' || state === 'unavailable'
      ? 'bg-rose-400'
      : state === 'starting' || state === 'stopping'
        ? 'bg-amber-400 animate-pulse'
        : 'bg-slate-500';
  const label = active ? 'LIVE TELEMETRY' : state.toUpperCase();
  return (
    <div className={`flex items-center gap-2 rounded-full border px-3 py-1 font-mono text-[10px] uppercase tracking-widest ${tone}`}>
      <span className={`h-2 w-2 rounded-full ${dot}`} />
      {label}
    </div>
  );
}

export function TopBar({ lifecycle }: { lifecycle: BackendLifecycle }) {
  const { status, busy, backendActive, reset, command } = lifecycle;
  const time = useSimulationStore(state => state.experiment.time);
  const profile = useSimulationStore(state => state.backendTrajectoryProfile);
  const uiMode = useSimulationStore(state => state.uiMode);
  const toggleUiMode = useSimulationStore(state => state.toggleUiMode);
  const running = status.state === 'running' || backendActive;
  return (
    <header className={`z-20 flex items-center justify-between gap-4 border-b border-cyan-500/20 bg-gradient-to-r from-slate-950 via-slate-900/95 to-slate-950 px-6 shadow-[0_2px_24px_rgba(8,145,178,0.18)] transition-[padding] ${uiMode === 'cinematic' ? 'py-2' : 'py-3'}`}>
      <div className="flex items-center gap-4">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-cyan-400/40 bg-cyan-500/10 text-cyan-300 shadow-inner">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.6">
            <path d="M12 3l9 12h-6l-3 6-3-6H3z" strokeLinejoin="round" />
          </svg>
        </div>
        <div className="leading-tight">
          <div className="font-mono text-[10px] uppercase tracking-[0.35em] text-cyan-300/80">PythaLab Avionics</div>
          <div className="font-sans text-base font-semibold text-slate-100">UAV Flight Console <span className="text-slate-500">·</span> SAAB Gripen Digital Twin</div>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <div className="hidden flex-col items-end font-mono text-[10px] uppercase text-slate-400 sm:flex">
          <span>Mission Clock</span>
          <span className="font-sans text-lg font-medium text-slate-100 tabular-nums">{time.toFixed(2)} s</span>
        </div>
        <div className="hidden flex-col items-end font-mono text-[10px] uppercase text-slate-400 lg:flex">
          <span>Profile</span>
          <span className="font-sans text-sm font-medium text-emerald-200">{profile.replace(/_/g, ' ')}</span>
        </div>
        <StatusPill active={backendActive} state={status.state} />
        <div className="flex items-center gap-1.5">
          <button
            onClick={toggleUiMode}
            className={`rounded-md border px-4 py-1.5 font-mono text-xs uppercase tracking-wider transition ${
              uiMode === 'cinematic'
                ? 'border-amber-300/60 bg-amber-400/15 text-amber-100 shadow-[0_0_14px_rgba(251,191,36,0.18)] hover:bg-amber-400/25'
                : 'border-slate-500/60 bg-slate-700/35 text-slate-100 hover:bg-slate-700/55'
            }`}
            title={uiMode === 'cinematic' ? 'Show full operator panels' : 'Hide engineering panels for video recording'}
          >
            {uiMode === 'cinematic' ? 'Cinematic' : 'Operator'}
          </button>
          <button
            disabled={busy || running}
            onClick={() => command('start')}
            className="rounded-md border border-emerald-400/50 bg-emerald-500/15 px-4 py-1.5 font-mono text-xs uppercase tracking-wider text-emerald-200 transition hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Start
          </button>
          <button
            disabled={busy || (!running && status.state !== 'starting')}
            onClick={() => command('stop')}
            className="rounded-md border border-rose-400/50 bg-rose-500/15 px-4 py-1.5 font-mono text-xs uppercase tracking-wider text-rose-200 transition hover:bg-rose-500/25 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Stop
          </button>
          <button
            onClick={reset}
            className="rounded-md border border-cyan-400/50 bg-cyan-500/15 px-4 py-1.5 font-mono text-xs uppercase tracking-wider text-cyan-200 transition hover:bg-cyan-500/25"
          >
            Reset
          </button>
        </div>
      </div>
    </header>
  );
}
