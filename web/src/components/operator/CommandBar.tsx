import { useRef } from 'react';
import { type FlightUiMode, useSimulationStore } from '../../state/simulationStore';
import { LinkPill, type Session } from './connection';

const VIEWS: { mode: FlightUiMode; label: string }[] = [
  { mode: 'cinematic', label: 'Cinematic' },
  { mode: 'operator', label: 'Operator' },
];

const KEYS: [string, string][] = [
  ['Space', 'Start or stop'],
  ['R', 'Reset to the runway'],
  ['V', 'Switch the view'],
  ['1', 'Fixed autopilot'],
  ['2', 'Q-learning'],
  ['3', 'SHARQ-HJB'],
  ['?', 'Show these keys'],
];

/** Title, view switch, clock and the commands of the flight. */
export function CommandBar({ session }: { session: Session }) {
  const { link, start, stop, reset, lifecycle } = session;
  const time = useSimulationStore(state => state.experiment.time);
  const uiMode = useSimulationStore(state => state.uiMode);
  const setUiMode = useSimulationStore(state => state.setUiMode);
  const canStop = link === 'live' || link === 'waiting' || link === 'connecting';
  return (
    <header className="z-20 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-night px-3 py-2 sm:px-4">
      <div className="flex items-center gap-3 md:flex-1">
        <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="h-8 w-8" />
        <div className="leading-tight">
          <div className="whitespace-nowrap text-[0.9375rem] font-bold">Residual Shield</div>
          <div className="hidden whitespace-nowrap text-xs text-haze sm:block">UAV flight console</div>
        </div>
      </div>

      <div role="group" aria-label="View" className="switch order-last sm:order-none">
        {VIEWS.map(({ mode, label }) => (
          <button key={mode} type="button" aria-pressed={uiMode === mode} aria-keyshortcuts="v" onClick={() => setUiMode(mode)}>{label}</button>
        ))}
      </div>

      <div className="contents items-center justify-end gap-3 sm:flex md:flex-1 md:gap-4">
        <div className="flex items-center gap-4">
          <LinkPill link={link} />
          <span title="Flight time" className="min-w-[4.5rem] whitespace-nowrap text-right text-lg tabular-nums leading-none">{time.toFixed(2)} s</span>
        </div>
        <div className="order-last flex items-center gap-1.5 sm:order-none">
          <button
            type="button"
            aria-keyshortcuts="Space"
            onClick={canStop ? stop : start}
            className={`button w-16 !px-0 ${canStop ? '' : 'button-go'}`}
          >
            {canStop ? 'Stop' : 'Start'}
          </button>
          <button type="button" aria-keyshortcuts="r" disabled={!lifecycle.backendActive} onClick={reset} className="button">Reset</button>
          <KeyHelp />
        </div>
      </div>
    </header>
  );
}

export const KEY_HELP_ID = 'key-help';

function KeyHelp() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" aria-label="Keyboard shortcuts" title="Keyboard shortcuts" className="button !px-3" onClick={() => dialogRef.current?.showModal()}>?</button>
      <dialog
        ref={dialogRef}
        id={KEY_HELP_ID}
        aria-labelledby="key-help-title"
        className="panel m-auto w-72 p-5 text-ice"
        // A click beside the content closes it, like Escape.
        onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
      >
        <h2 id="key-help-title" className="text-base font-bold">Keyboard</h2>
        <dl className="mt-3 grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-sm">
          {KEYS.map(([key, action]) => (
            <div key={key} className="contents">
              <dt><kbd className="key">{key}</kbd></dt>
              <dd>{action}</dd>
            </div>
          ))}
        </dl>
        <form method="dialog" className="mt-4"><button className="button w-full">Close</button></form>
      </dialog>
    </>
  );
}
