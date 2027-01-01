import { clamp } from '../../simulation/aero/flightVisualizationModel';

export function AttitudeIndicator({ pitch, roll }: { pitch: number; roll: number }) {
  // Visual approximation of an artificial horizon. Sky/ground bisected,
  // pitched up/down by deg, rotated by roll. Pitch ladder shows 10° gradations.
  const pitchOffset = clamp(pitch, -45, 45) * 2.0; // px per deg, container is 180px tall
  return (
    <div className="relative h-44 w-44 overflow-hidden rounded-full border-2 border-cyan-400/30 bg-slate-950 shadow-[0_0_24px_rgba(8,145,178,0.25)]">
      <div className="absolute inset-0" style={{ transform: `rotate(${-roll}deg)` }}>
        <div className="absolute inset-0" style={{ transform: `translateY(${pitchOffset}px)` }}>
          <div className="absolute left-1/2 top-0 h-1/2 w-[300%] -translate-x-1/2 bg-gradient-to-b from-sky-700 via-sky-600 to-sky-500" />
          <div className="absolute left-1/2 top-1/2 h-1/2 w-[300%] -translate-x-1/2 bg-gradient-to-b from-amber-800 via-amber-900 to-stone-900" />
          <div className="absolute left-1/2 top-1/2 h-0.5 w-[300%] -translate-x-1/2 -translate-y-1/2 bg-white" />
          {[-30, -20, -10, 10, 20, 30].map(p => (
            <div
              key={p}
              className="absolute left-1/2 -translate-x-1/2 text-[8px] font-mono text-white"
              style={{ top: `calc(50% - ${p * 2.0}px)` }}
            >
              <div className="flex items-center gap-1">
                <span className="w-2">{Math.abs(p)}</span>
                <span className={`block h-0.5 ${Math.abs(p) === 10 ? 'w-6' : 'w-10'} bg-white/80`} />
                <span className="w-2">{Math.abs(p)}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
      {/* Fixed aircraft symbol */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <svg viewBox="0 0 120 40" className="h-10 w-32" fill="none" stroke="#fbbf24" strokeWidth="2.4" strokeLinecap="round">
          <line x1="10" y1="20" x2="40" y2="20" />
          <line x1="80" y1="20" x2="110" y2="20" />
          <line x1="40" y1="20" x2="48" y2="28" />
          <line x1="80" y1="20" x2="72" y2="28" />
          <circle cx="60" cy="20" r="2" fill="#fbbf24" />
        </svg>
      </div>
      {/* Roll scale */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute left-1/2 top-1.5 h-2 w-0.5 -translate-x-1/2 bg-amber-400" />
      </div>
    </div>
  );
}

export function CompassRose({ heading }: { heading: number }) {
  const normalized = ((heading % 360) + 360) % 360;
  return (
    <div className="relative h-32 w-32 overflow-hidden rounded-full border-2 border-cyan-400/30 bg-slate-950">
      <div className="absolute inset-0 flex items-center justify-center" style={{ transform: `rotate(${-normalized}deg)` }}>
        {Array.from({ length: 36 }).map((_, i) => {
          const deg = i * 10;
          const isCardinal = deg % 90 === 0;
          const label = deg === 0 ? 'N' : deg === 90 ? 'E' : deg === 180 ? 'S' : deg === 270 ? 'W' : '';
          return (
            <div
              key={i}
              className="absolute inset-0 flex items-start justify-center pt-1.5 font-mono text-[8px] text-slate-300"
              style={{ transform: `rotate(${deg}deg)` }}
            >
              <div className="flex flex-col items-center">
                <span className={`block ${isCardinal ? 'h-3 w-0.5 bg-cyan-300' : 'h-1.5 w-0.5 bg-slate-500'}`} />
                {label && <span className="mt-0.5 font-bold text-cyan-200">{label}</span>}
              </div>
            </div>
          );
        })}
      </div>
      <div className="pointer-events-none absolute inset-0 flex items-start justify-center">
        <svg viewBox="0 0 10 10" className="mt-0 h-3 w-3 text-amber-400" fill="currentColor"><polygon points="5,0 8,7 5,5 2,7" /></svg>
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-1 text-center font-mono text-[10px] tabular-nums text-cyan-200">
        {normalized.toFixed(0)}°
      </div>
    </div>
  );
}

export function Tape({ label, value, unit, target, min, max, fmt = (v: number) => v.toFixed(1), tickStep = 10, accent = '#38bdf8' }: {
  label: string;
  value: number;
  unit: string;
  target?: number;
  min: number;
  max: number;
  fmt?: (v: number) => string;
  tickStep?: number;
  accent?: string;
}) {
  const range = max - min;
  const ticks = Math.floor(range / tickStep) + 1;
  const valuePct = clamp(((value - min) / range) * 100, 0, 100);
  const targetPct = target !== undefined && Number.isFinite(target) ? clamp(((target - min) / range) * 100, 0, 100) : null;
  return (
    <div className="flex h-44 w-20 flex-col rounded-md border border-slate-700/80 bg-slate-950/85 p-1.5 font-mono text-[9px] uppercase text-slate-300">
      <div className="text-center text-cyan-300">{label}</div>
      <div className="relative my-1 flex-1 overflow-hidden rounded border border-slate-800 bg-slate-900/70">
        {Array.from({ length: ticks }).map((_, i) => (
          <div
            key={i}
            className="absolute left-0 right-0 border-t border-slate-700/60"
            style={{ bottom: `${(i / (ticks - 1)) * 100}%` }}
          />
        ))}
        {targetPct !== null && (
          <div className="absolute left-0 right-0 h-0.5 bg-emerald-300" style={{ bottom: `${targetPct}%` }}>
            <span className="absolute -right-0.5 -top-1 h-2 w-2 rotate-45 bg-emerald-300" />
          </div>
        )}
        <div className="absolute left-0 right-0 h-0.5" style={{ bottom: `${valuePct}%`, backgroundColor: accent, boxShadow: `0 0 8px ${accent}` }} />
        <div className="absolute left-1 right-1 bottom-1/2 translate-y-1/2 text-center font-sans text-base font-semibold tabular-nums" style={{ color: accent }}>
          {fmt(value)}
        </div>
      </div>
      <div className="text-center text-[8px] text-slate-500">{unit}</div>
    </div>
  );
}

export function SurfaceBar({ label, value, min, max, unit = '°' }: { label: string; value: number; min: number; max: number; unit?: string }) {
  const range = max - min;
  const zeroPct = ((0 - min) / range) * 100;
  const valuePct = clamp(((value - min) / range) * 100, 0, 100);
  const isPositive = value >= 0;
  return (
    <div className="flex items-center gap-2 font-mono text-[10px] uppercase">
      <span className="w-14 text-slate-400">{label}</span>
      <div className="relative h-2 flex-1 rounded-full bg-slate-800">
        <div className="absolute top-0 bottom-0 w-px bg-slate-500" style={{ left: `${zeroPct}%` }} />
        <div
          className="absolute top-0 bottom-0 rounded-full"
          style={{
            left: isPositive ? `${zeroPct}%` : `${valuePct}%`,
            width: `${Math.abs(valuePct - zeroPct)}%`,
            backgroundColor: isPositive ? '#38bdf8' : '#fb923c',
          }}
        />
      </div>
      <span className="w-12 text-right tabular-nums text-slate-100">{value.toFixed(1)}{unit}</span>
    </div>
  );
}

export function ThrottleGauge({ value }: { value: number }) {
  const pct = clamp(value * 100, 0, 100);
  const color = pct > 90 ? '#ef4444' : pct > 70 ? '#f97316' : '#22c55e';
  return (
    <div className="flex items-center gap-2 font-mono text-[10px] uppercase">
      <span className="w-14 text-slate-400">Throttle</span>
      <div className="relative h-2 flex-1 overflow-hidden rounded-full bg-slate-800">
        <div className="h-full transition-all" style={{ width: `${pct}%`, backgroundColor: color, boxShadow: `0 0 6px ${color}` }} />
      </div>
      <span className="w-12 text-right tabular-nums text-slate-100">{pct.toFixed(0)}%</span>
    </div>
  );
}
