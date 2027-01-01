import { type ReactNode } from 'react';
import { type BackendLifecycle } from '../../simulation/backend/useBackendLifecycle';
import { useSimulationStore } from '../../state/simulationStore';

/** What stands between the user and a running flight. */
export type Link = 'live' | 'waiting' | 'connecting' | 'stopped' | 'missing' | 'error' | 'unavailable';

export type Session = {
  link: Link;
  lifecycle: BackendLifecycle;
  start: () => void;
  stop: () => void;
  reset: () => void;
};

export function linkState(engaged: boolean, { backendActive, busy, status }: BackendLifecycle, stalled: boolean): Link {
  if (!engaged) return 'stopped';
  if (backendActive) return stalled ? 'waiting' : 'live';
  if (busy || status.state === 'starting' || status.state === 'running') return 'connecting';
  if (status.state === 'error' || status.state === 'unavailable') return status.state;
  return 'missing';
}

const PILLS: Record<Link, { label: string; dot: string }> = {
  live: { label: 'Live', dot: 'bg-go' },
  waiting: { label: 'No data', dot: 'bg-alert pulse' },
  connecting: { label: 'Connecting', dot: 'bg-alert pulse' },
  stopped: { label: 'Stopped', dot: 'bg-haze' },
  missing: { label: 'Not running', dot: 'bg-haze' },
  error: { label: 'Error', dot: 'bg-fault' },
  unavailable: { label: 'Not found', dot: 'bg-fault' },
};

export const linkLabel = (link: Link) => PILLS[link].label;

export function LinkPill({ link }: { link: Link }) {
  const { label, dot } = PILLS[link];
  return (
    <span role="status" aria-label={`Simulator: ${label}`} className="flex items-center gap-2 whitespace-nowrap text-[0.8125rem]">
      <span className={`h-2 w-2 rounded-full ${dot}`} />
      {label}
    </span>
  );
}

/** Says over the 3D view why nothing moves, and what to do about it. */
export function StateCard({ session }: { session: Session }) {
  const { link, lifecycle, start } = session;
  const stoppedAt = useSimulationStore(state => state.latestTelemetry?.time);
  if (link === 'live') return null;
  const startButton = <button type="button" className="button button-go mt-4" onClick={start}>Start the simulator</button>;
  const cards: Record<Exclude<Link, 'live'>, { title: string; body: ReactNode; action?: ReactNode }> = {
    waiting: { title: 'Waiting for the simulator', body: 'No new data for 3 seconds. The view goes on as soon as data arrives.' },
    connecting: { title: 'Connecting to the simulator', body: 'The flight appears with the first data.' },
    stopped: {
      title: stoppedAt === undefined ? 'Stopped' : `Stopped at ${stoppedAt.toFixed(1)} s`,
      body: 'Your choices are kept. The next flight begins on the runway.',
      action: startButton,
    },
    missing: { title: 'The simulator is not running', body: 'Start it on this computer. The flight begins on the runway.', action: startButton },
    error: { title: 'The simulator ended with an error', body: lifecycle.status.message ?? 'Its last output is under System in the operator view.', action: startButton },
    unavailable: {
      title: 'No simulator found',
      body: (
        <>
          This page cannot start it. Run this in a terminal; the page connects by itself.
          <code className="mt-3 block select-all rounded-md bg-dusk px-3 py-2 font-sans text-ice">uavsim serve</code>
        </>
      ),
    },
  };
  const { title, body, action } = cards[link];
  return (
    <div role="status" className={`state-card panel pointer-events-auto w-[min(22rem,calc(100%-2rem))] px-5 py-4 text-center ${link === 'waiting' ? '' : 'late'}`}>
      <div className="text-lg font-bold leading-snug">{title}</div>
      <div className="mt-1 text-[0.8125rem] leading-relaxed text-haze">{body}</div>
      {action}
    </div>
  );
}
