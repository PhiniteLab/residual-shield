import { useSimulationStore } from '../../state/simulationStore';
import { clamp } from '../../simulation/aero/flightVisualizationModel';
import { TelemetryPoint } from '../../simulation/contracts/telemetryTypes';
import { CONTROLLER_OPTIONS } from '../operator/options';
import { missionPhase } from './missionPhase';

export function CinematicTelemetryOverlay({ latest }: { latest?: TelemetryPoint }) {
  const phase = missionPhase(latest);
  const storeTime = useSimulationStore(state => state.experiment.time);
  const time = latest?.time ?? storeTime;
  const airspeed = latest?.airspeed ?? 0;
  const altitude = latest?.altitude ?? 0;
  const trackError = latest?.horizontalReferenceError ?? latest?.distanceError ?? 0;
  const roll = latest?.rollAngle ?? 0;
  const throttle = clamp(latest?.throttle ?? 0, 0, 1);
  const live = useSimulationStore(state => state.backendActive);
  const selectedProfile = useSimulationStore(state => state.backendTrajectoryProfile);
  const fightMode = latest?.trajectoryProfile === 'fight_mode' || selectedProfile === 'fight_mode';
  const selectedController = useSimulationStore(state => state.backendController);
  // While live, name what the backend reports it is flying; otherwise what will be sent.
  const activeController = (live && latest?.autopilot) || selectedController;
  const controllerLabel = CONTROLLER_OPTIONS.find(option => option.controller === activeController)?.label ?? activeController;

  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      <div className="cinematic-vignette absolute inset-0" />
      <div className="cinematic-film-grain absolute inset-0 opacity-45" />
      <div className="absolute left-0 right-0 top-0 h-14 bg-gradient-to-b from-black/65 to-transparent" />
      <div className="absolute bottom-0 left-0 right-0 h-20 bg-gradient-to-t from-black/70 to-transparent" />

      <div className="absolute left-6 top-5 max-w-[46rem]">
        <div className="flex items-center gap-3">
          <span className={`h-2.5 w-2.5 rounded-full ${live ? 'bg-red-500 shadow-[0_0_18px_rgba(239,68,68,0.95)]' : 'bg-slate-500'}`} />
          <span className="font-mono text-[10px] uppercase tracking-[0.42em] text-slate-200/90">
            {live ? 'REC · LIVE DIGITAL TWIN' : 'REC STANDBY · START BACKEND'}
          </span>
        </div>
        <div className="mt-3 font-sans text-3xl font-semibold tracking-[-0.04em] text-white drop-shadow-[0_2px_18px_rgba(15,23,42,0.85)]">
          {fightMode ? 'FIGHT MODE · cinematic dogfight reference' : 'SAAB Gripen visual shell · compact 200 m orbit mission'}
        </div>
        <div className="mt-2 max-w-xl font-mono text-[10px] uppercase tracking-[0.24em] text-cyan-100/80">
          {controllerLabel} · {fightMode ? 'high-energy S-turns · visual inverted rolls · chase camera package' : '12-state MAV dynamics · cinematic chase camera'}
        </div>
      </div>

      <div className="absolute right-6 top-5 w-80 rounded-2xl border border-white/10 bg-slate-950/45 p-4 shadow-[0_18px_60px_rgba(2,6,23,0.42)] backdrop-blur-md">
        <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.24em] text-cyan-100/75">
          <span>Mission Phase</span>
          <span className="text-slate-300 tabular-nums">{time.toFixed(1)} s</span>
        </div>
        <div className="mt-2 font-sans text-xl font-semibold text-white">{phase.label}</div>
        <div className="mt-1 font-mono text-[10px] uppercase tracking-[0.18em] text-slate-300">{phase.detail}</div>
        <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-gradient-to-r from-cyan-300 via-emerald-300 to-amber-300 shadow-[0_0_16px_rgba(34,211,238,0.6)] transition-[width]"
            style={{ width: `${clamp(phase.progress * 100, 0, 100)}%` }}
          />
        </div>
      </div>

      <div className="absolute bottom-6 left-1/2 grid w-[min(860px,calc(100%-3rem))] -translate-x-1/2 grid-cols-5 gap-2">
        {[
          ['ALT', altitude.toFixed(0), 'm'],
          ['Va', airspeed.toFixed(1), 'm/s'],
          ['ROLL', roll.toFixed(1), 'deg'],
          ['TRACK Δ', trackError.toFixed(1), 'm'],
          ['THR', (throttle * 100).toFixed(0), '%'],
        ].map(([label, value, unit]) => (
          <div key={label} className="rounded-xl border border-white/10 bg-slate-950/45 px-3 py-2 text-center shadow-[0_12px_34px_rgba(2,6,23,0.36)] backdrop-blur-md">
            <div className="font-mono text-[9px] uppercase tracking-[0.24em] text-slate-400">{label}</div>
            <div className="mt-1 font-sans text-xl font-semibold tabular-nums text-slate-50">{value}<span className="ml-1 text-xs font-medium text-cyan-200">{unit}</span></div>
          </div>
        ))}
      </div>

      <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-cyan-300/50 to-transparent" />
    </div>
  );
}
