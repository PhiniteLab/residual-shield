import { useEffect, useRef, useState } from 'react';
import { type DrawnRoute, useSimulationStore } from '../../state/simulationStore';
import { TRAJECTORY_OPTIONS } from '../operator/options';
import { RouteEditor } from './RouteEditor';
import { loadDrawing } from './drawing';
import { RoutePicture } from './RoutePicture';

const asRoute = ({ points }: DrawnRoute) => points.map(([north, east]) => ({ north, east }));

/** Shows the chosen route and opens the choice of all routes. */
export function RoutePicker({ compact = false }: { compact?: boolean }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [page, setPage] = useState<'closed' | 'gallery' | 'editor'>('closed');
  const profile = useSimulationStore(state => state.backendTrajectoryProfile);
  const points = useSimulationStore(state => state.routePoints);
  const closed = useSimulationStore(state => state.routeClosed);
  const option = TRAJECTORY_OPTIONS.find(({ profile: id }) => id === profile);
  const label = profile === 'route_custom' ? 'Your own route' : option?.label ?? profile;
  // A simulator that does not know a route flies on with the old one.
  const refused = useSimulationStore(state => (
    state.backendActive && state.latestTelemetry?.trajectoryProfile && state.latestTelemetry.trajectoryProfile !== profile ? state.latestTelemetry.trajectoryProfile : null
  ));

  useEffect(() => {
    if (page !== 'closed' && !dialogRef.current?.open) dialogRef.current?.showModal();
    if (page === 'closed') dialogRef.current?.close();
  }, [page]);

  return (
    <>
      {compact ? (
        <button type="button" aria-label={`Route: ${label}`} aria-haspopup="dialog" className="chooser" onClick={() => setPage('gallery')}>
          <RoutePicture profile={profile} points={points} closed={closed} className="h-5 w-7" />
          <span>{label}</span>
          <Chevron />
        </button>
      ) : (
        <>
          <button type="button" aria-label={`Route: ${label}. Change`} aria-haspopup="dialog" className="choice flex w-full items-center gap-3 px-3 py-1.5 text-left" onClick={() => setPage('gallery')}>
            <RoutePicture profile={profile} points={points} closed={closed} className="h-10 w-14 shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="block text-[0.8125rem] font-bold leading-tight">{label}</span>
              <span className="secondary block text-xs leading-tight">{option?.description}</span>
            </span>
            <span className="secondary text-xs">Change</span>
          </button>
          {refused && <p className="late mt-1.5 text-xs leading-snug text-alert">The simulator did not take this route and flies on with its old one.</p>}
        </>
      )}
      <dialog
        ref={dialogRef}
        aria-label={page === 'editor' ? 'Draw your own route' : 'Choose a route'}
        className="route-dialog operator-scrollbar panel m-auto text-ice"
        onClose={() => setPage('closed')}
        onClick={event => { if (event.target === event.currentTarget) setPage('closed'); }}
      >
        {page === 'gallery' && <Gallery onClose={() => setPage('closed')} onDraw={() => setPage('editor')} />}
        {page === 'editor' && <RouteEditor onBack={() => setPage('gallery')} onFly={() => setPage('closed')} />}
      </dialog>
    </>
  );
}

export const Chevron = () => (
  <svg viewBox="0 0 12 12" className="ml-auto h-3 w-3 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M2.5 4.5L6 8l3.5-3.5" /></svg>
);

function Gallery({ onClose, onDraw }: { onClose: () => void; onDraw: () => void }) {
  const profile = useSimulationStore(state => state.backendTrajectoryProfile);
  const setProfile = useSimulationStore(state => state.setBackendTrajectoryProfile);
  const [drawing] = useState(loadDrawing);
  return (
    <div className="p-4 sm:p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold leading-tight">Choose a route</h2>
          <p className="mt-1 text-[0.8125rem] text-haze">Each one starts a new flight from the runway.</p>
        </div>
        <button type="button" className="button" onClick={onClose}>Close</button>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {TRAJECTORY_OPTIONS.map((option) => {
          const own = option.profile === 'route_custom';
          return (
            <button
              key={option.profile}
              type="button"
              aria-pressed={profile === option.profile}
              className="choice group flex flex-col p-2 text-left"
              onClick={() => {
                if (own) {
                  onDraw();
                  return;
                }
                setProfile(option.profile);
                onClose();
              }}
            >
              <span className="grid place-items-center rounded-md bg-night py-2"><RoutePicture profile={option.profile} points={own ? asRoute(drawing) : null} closed={own} className="h-16 sm:h-20" /></span>
              <span className="mt-2 px-1 text-sm font-bold leading-tight">{option.label}</span>
              <span className="secondary mt-0.5 px-1 pb-1 text-xs leading-snug">{option.description}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
