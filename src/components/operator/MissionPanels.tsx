import { useSimulationStore } from '../../state/simulationStore';
import { CONTROLLER_OPTIONS, EFFECT_OPTIONS, TRAJECTORY_OPTIONS } from './options';
import { PanelCard } from './PanelCard';

export function MissionProfilePanel() {
  const profile = useSimulationStore(state => state.backendTrajectoryProfile);
  const setProfile = useSimulationStore(state => state.setBackendTrajectoryProfile);
  return (
    <PanelCard title="Mission Profile">
      <div className="grid grid-cols-2 gap-2">
        {TRAJECTORY_OPTIONS.map((option) => {
          const active = profile === option.profile;
          return (
            <button
              key={option.profile}
              onClick={() => setProfile(option.profile)}
              title={option.description}
              className={`flex min-h-[3.35rem] flex-col items-start justify-center gap-0.5 rounded-lg border px-2.5 py-2 text-left font-mono text-[10px] uppercase transition ${
                active
                  ? 'border-emerald-300 bg-emerald-500/20 text-emerald-100 shadow-[0_0_14px_rgba(52,211,153,0.24)]'
                  : 'border-slate-700/80 bg-slate-950/70 text-slate-300 hover:border-emerald-500/60 hover:bg-slate-900'
              }`}
            >
              <span className="font-sans font-medium">{option.label}</span>
              <span className="line-clamp-2 text-[8px] normal-case leading-tight text-slate-500">{option.description.slice(0, 54)}</span>
            </button>
          );
        })}
      </div>
    </PanelCard>
  );
}

export function ControllerPanel() {
  const controller = useSimulationStore(state => state.backendController);
  const setController = useSimulationStore(state => state.setBackendController);
  return (
    <PanelCard title="Controller">
      <div className="grid grid-cols-3 gap-2">
        {CONTROLLER_OPTIONS.map((option) => {
          const active = controller === option.controller;
          return (
            <button
              key={option.controller}
              onClick={() => setController(option.controller)}
              title={option.description}
              className={`flex min-h-[3.15rem] flex-col items-start justify-center gap-0.5 rounded-lg border px-2.5 py-2 text-left font-mono text-[10px] uppercase transition ${
                active
                  ? 'border-cyan-300 bg-cyan-500/20 text-cyan-100 shadow-[0_0_14px_rgba(34,211,238,0.24)]'
                  : 'border-slate-700/80 bg-slate-950/70 text-slate-300 hover:border-cyan-500/60 hover:bg-slate-900'
              }`}
            >
              <span className="font-sans font-medium">{option.label}</span>
              <span className="line-clamp-2 text-[8px] normal-case leading-tight text-slate-500">{option.description}</span>
            </button>
          );
        })}
      </div>
    </PanelCard>
  );
}

export function WindEffectsPanel() {
  const mode = useSimulationStore(state => state.backendEffectMode);
  const setMode = useSimulationStore(state => state.setBackendEffectMode);
  return (
    <PanelCard title="Wind & Effects">
      <div className="grid grid-cols-2 gap-2">
        {EFFECT_OPTIONS.map((option) => {
          const active = mode === option.mode;
          return (
            <button
              key={option.mode}
              onClick={() => setMode(option.mode)}
              title={option.description}
              className={`flex min-h-[3.15rem] flex-col items-start justify-center gap-0.5 rounded-lg border px-2.5 py-2 text-left font-mono text-[10px] uppercase transition ${
                active
                  ? 'border-cyan-300 bg-cyan-500/20 text-cyan-100 shadow-[0_0_14px_rgba(34,211,238,0.24)]'
                  : 'border-slate-700/80 bg-slate-950/70 text-slate-300 hover:border-cyan-500/60 hover:bg-slate-900'
              }`}
            >
              <span className="font-sans font-medium">{option.label}</span>
              <span className="line-clamp-2 text-[8px] normal-case leading-tight text-slate-500">{option.description.slice(0, 52)}</span>
            </button>
          );
        })}
      </div>
    </PanelCard>
  );
}
