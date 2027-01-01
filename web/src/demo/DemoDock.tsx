import { type ReactNode } from 'react';
import { Readouts } from '../components/hud/Readouts';
import { CONTROLLER_OPTIONS } from '../components/operator/options';
import { useSimulationStore } from '../state/simulationStore';
import { AboutDemo } from './AboutDemo';
import { DemoRoutePicker } from './DemoRoutePicker';
import { type AirId, type Flight, type FlightSet, type PhaseId, sampleIndex } from './recording';
import { type DemoPlayer } from './useDemoPlayer';

const AIR_OPTIONS: { id: AirId; label: string; title: string }[] = [
  { id: 'calm', label: 'Calm', title: 'No wind' },
  { id: 'crosswind', label: 'Crosswind', title: '4 m/s from the west; the autopilot corrects its heading' },
  { id: 'crosswind-uncorrected', label: 'Uncorrected', title: '4 m/s from the west, without the heading correction' },
];

const PHASE_NAMES: Record<PhaseId, string> = { takeoff: 'Take-off', climb: 'Climb', approach: 'Approach', route: 'Route', straight: 'Straight', circle: 'Circle' };

const errorAt = (flight: Flight, time: number) => flight.pathError[sampleIndex(flight, time)];

function oneSentence({ gap }: FlightSet, air: AirId) {
  if (air === 'crosswind-uncorrected') return 'Without the heading correction the wind pushes every flight aside.';
  return gap < 0.1 ? 'On this route all three fly the same path.' : 'Each flight lays its own circle.';
}

/** Controls of the demo: the route, who flies, in which wind, and where in the flight. */
export function DemoDock({ player }: { player: DemoPlayer }) {
  const latest = useSimulationStore(state => state.latestTelemetry);
  const { set, flights, flight, playing } = player;
  const time = latest?.time ?? 0;
  if (player.error) {
    return (
      <div className="panel flex flex-wrap items-center gap-4 p-4 text-sm">
        <span>The recorded flights did not load ({player.error}). Check the connection and try again.</span>
        <button type="button" className="button" onClick={player.retry}>Load again</button>
      </div>
    );
  }
  const duration = flight ? flight.points.length * flight.interval : 100;
  const phases = flight?.phases ?? [{ id: 'takeoff' as const, begin: 0 }];
  const phase = [...phases].reverse().find(({ begin }) => time >= begin)?.id;
  const airs = AIR_OPTIONS.filter(({ id }) => id !== 'crosswind-uncorrected' || player.route === 'runway_takeoff_accel_200');
  // Three winds need a whole row of a narrow panel.
  const rowEach = airs.length > 2 ? '@max-4xl:col-span-2' : '';
  return (
    <div className="panel @container p-2.5 sm:p-3.5">
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] gap-1.5 sm:gap-x-5 @4xl:grid-cols-[13rem_minmax(0,1fr)_19rem]">
        <DemoRoutePicker route={player.route} onChoose={player.chooseRoute} className={rowEach} />
        <Choices legend="Controller" columns="repeat(3, minmax(0, 1fr))" className="order-last col-span-2 @4xl:order-none @4xl:col-span-1">
          {CONTROLLER_OPTIONS.map(({ controller, label, description, color }) => (
            <Choice key={controller} name="controller" value={controller} checked={player.controller === controller} onSelect={() => player.setController(controller)} title={description}>
              <span className="block truncate font-bold">{label}</span>
              <span className="mt-0.5 flex items-center gap-1.5 text-xs tabular-nums">
                <span className="h-1.5 w-4 shrink-0 rounded-full ring-1 ring-night/40" style={{ backgroundColor: color }} />
                {flights ? `${errorAt(flights[controller], time).toFixed(1)} m off` : ' '}
              </span>
            </Choice>
          ))}
        </Choices>
        <Choices legend="Wind" columns={airs.length > 2 ? 'repeat(3, auto)' : 'repeat(2, minmax(0, 1fr))'} className={rowEach}>
          {airs.map(({ id, label, title }) => (
            <Choice key={id} name="air" value={id} checked={player.air === id} onSelect={() => player.setAir(id)} title={title}>
              <span className="grid h-full place-items-center truncate">{label}</span>
            </Choice>
          ))}
        </Choices>
      </div>
      <div className="mt-2 flex items-end gap-1.5 sm:mt-3 sm:gap-2">
        <IconButton label={playing ? 'Pause' : 'Play'} onClick={player.togglePlaying} path={playing ? 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z' : 'M8 5l11 7-11 7z'} />
        <IconButton label="Restart from take-off" onClick={player.restart} path="M12 5a7 7 0 1 1-6.6 4.7l1.9.7A5 5 0 1 0 12 7v3L7.5 6 12 2z" />
        <div className="min-w-0 flex-1">
          <div className="flex text-xs">
            {phases.map(({ id, begin }, index) => (
              <button
                key={id}
                type="button"
                aria-current={phase === id ? 'step' : undefined}
                title={`Go to: ${PHASE_NAMES[id]}`}
                onClick={() => player.seek(begin + 0.01)}
                // Short phases keep enough width for their name.
                style={{ flexGrow: (phases[index + 1]?.begin ?? duration) - begin }}
                className={`cursor-pointer whitespace-nowrap border-l-2 py-0.5 pl-1 pr-1 text-left sm:pl-1.5 ${phase === id ? 'border-ice font-bold text-ice' : 'border-seam text-haze hover:text-ice'}`}
              >
                {PHASE_NAMES[id]}
              </button>
            ))}
          </div>
          <input
            type="range"
            aria-label="Time in the flight"
            aria-valuetext={`${time.toFixed(0)} seconds`}
            min={0}
            max={duration}
            step={0.1}
            value={time}
            onChange={event => player.seek(Number(event.target.value))}
            className="block w-full"
          />
        </div>
        <span className="whitespace-nowrap pb-0.5 text-right text-sm tabular-nums sm:w-24">{time.toFixed(0)} s<span className="hidden text-haze sm:inline"> / {duration.toFixed(0)}</span></span>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5 sm:mt-2.5">
        <Readouts latest={latest} className="order-last w-full sm:order-none sm:w-auto" />
        <div className="flex min-w-0 flex-1 items-center justify-between gap-4 text-xs text-haze sm:justify-end"><p>{set && oneSentence(set, player.air)}</p><AboutDemo /></div>
      </div>
    </div>
  );
}

function Choices({ legend, columns, className = '', children }: { legend: string; columns: string; className?: string; children: ReactNode }) {
  return (
    <fieldset className={`min-w-0 ${className}`}>
      <legend className="sr-only">{legend}</legend>
      <div className="grid h-full gap-1.5" style={{ gridTemplateColumns: columns }}>{children}</div>
    </fieldset>
  );
}

function Choice({ name, value, checked, onSelect, title, children }: { name: string; value: string; checked: boolean; onSelect: () => void; title?: string; children: ReactNode }) {
  return (
    <label className="choice block px-2 py-1.5 text-xs leading-snug sm:px-3 sm:text-sm" title={title}>
      <input type="radio" name={name} value={value} checked={checked} onChange={onSelect} className="sr-only" />
      {children}
    </label>
  );
}

function IconButton({ label, onClick, path }: { label: string; onClick: () => void; path: string }) {
  return (
    <button type="button" className="button !p-2" aria-label={label} title={label} onClick={onClick}>
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden><path d={path} /></svg>
    </button>
  );
}
