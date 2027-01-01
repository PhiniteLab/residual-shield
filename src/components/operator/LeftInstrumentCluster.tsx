import { TelemetryPoint } from '../../simulation/contracts/telemetryTypes';
import { AttitudeIndicator, CompassRose, SurfaceBar, Tape, ThrottleGauge } from './instruments';

export function LeftInstrumentCluster({ latest }: { latest?: TelemetryPoint }) {
  const pitch = latest?.pitchAngle ?? 0;
  const roll = latest?.rollAngle ?? 0;
  const yaw = latest?.yawAngle ?? 0;
  const targetHeading = latest?.targetHeading ?? yaw;
  const airspeed = latest?.airspeed ?? 0;
  const altitude = latest?.altitude ?? 0;
  const targetAltitude = latest?.targetAltitude;
  const targetAirspeed = latest?.targetAirspeed;
  const altMin = Math.max(0, Math.floor((altitude - 60) / 20) * 20);
  return (
    <aside className="z-10 flex min-h-0 w-[18rem] shrink-0 flex-col overflow-hidden border-r border-cyan-400/20 bg-gradient-to-b from-slate-950/95 via-slate-950/88 to-slate-900/92 shadow-[12px_0_38px_rgba(2,6,23,0.38)] backdrop-blur">
      <div className="border-b border-cyan-400/15 px-3 py-2.5">
        <div className="font-mono text-[9px] uppercase tracking-[0.34em] text-cyan-300/80">Operator Tab</div>
        <div className="mt-0.5 font-sans text-sm font-semibold text-slate-100">Flight Instruments</div>
      </div>
      <div className="operator-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        <div className="rounded-xl border border-cyan-400/20 bg-slate-900/55 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase tracking-wider text-cyan-300">Primary Flight Display</span>
            <span className="font-mono text-[9px] uppercase text-slate-500">PFD</span>
          </div>
          <div className="flex flex-col items-center gap-2">
            <AttitudeIndicator pitch={pitch} roll={roll} />
            <CompassRose heading={yaw} />
            <div className="grid w-full grid-cols-3 gap-1 font-mono text-[9px] uppercase text-slate-400">
              <div className="rounded bg-slate-900/60 p-1 text-center">
                <div>HDG</div>
                <div className="font-sans text-sm font-semibold tabular-nums text-slate-100">{yaw.toFixed(0)}°</div>
              </div>
              <div className="rounded bg-slate-900/60 p-1 text-center">
                <div>TGT</div>
                <div className="font-sans text-sm font-semibold tabular-nums text-emerald-200">{targetHeading.toFixed(0)}°</div>
              </div>
              <div className="rounded bg-slate-900/60 p-1 text-center">
                <div>ROLL</div>
                <div className="font-sans text-sm font-semibold tabular-nums text-slate-100">{roll.toFixed(1)}°</div>
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-cyan-400/20 bg-slate-900/55 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
          <div className="mb-2 font-mono text-[10px] uppercase tracking-wider text-cyan-300">Tapes</div>
          <div className="flex justify-center gap-2">
            <Tape label="Spd" value={airspeed} unit="m/s" target={targetAirspeed} min={0} max={220} tickStep={20} accent="#fbbf24" fmt={(v) => v.toFixed(1)} />
            <Tape label="Alt" value={altitude} unit="m" target={targetAltitude} min={altMin} max={altMin + 120} tickStep={20} accent="#38bdf8" fmt={(v) => v.toFixed(0)} />
          </div>
        </div>

        <div className="rounded-xl border border-cyan-400/20 bg-slate-900/55 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
          <div className="mb-2 font-mono text-[10px] uppercase tracking-wider text-cyan-300">Control Surfaces</div>
          <div className="space-y-1.5">
            <SurfaceBar label="L Aileron" value={latest?.leftAileron ?? 0} min={-25} max={25} />
            <SurfaceBar label="R Aileron" value={latest?.rightAileron ?? 0} min={-25} max={25} />
            <SurfaceBar label="Elevator" value={latest?.elevator ?? 0} min={-25} max={25} />
            <SurfaceBar label="Rudder" value={latest?.rudder ?? 0} min={-30} max={30} />
            <ThrottleGauge value={latest?.throttle ?? 0} />
          </div>
        </div>
      </div>
    </aside>
  );
}
