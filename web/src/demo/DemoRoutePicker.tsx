import { useRef } from 'react';
import { TRAJECTORY_OPTIONS } from '../components/operator/options';
import { RoutePicture } from '../components/routes/RoutePicture';
import { type DemoRoute } from './recording';

const ROUTES: DemoRoute[] = ['route_figure_eight', 'route_racetrack', 'route_survey', 'route_spiral', 'runway_takeoff_accel_200'];
const nameOf = (route: DemoRoute) => TRAJECTORY_OPTIONS.find(option => option.profile === route)?.label ?? route;

/** Shows the route of the recording and opens the choice of all recorded ones. */
export function DemoRoutePicker({ route, onChoose, className = '' }: { route: DemoRoute; onChoose: (route: DemoRoute) => void; className?: string }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const close = () => dialogRef.current?.close();
  return (
    <>
      <button type="button" aria-label={`Route: ${nameOf(route)}. Change`} aria-haspopup="dialog" className={`choice flex w-full items-center gap-2 px-2 py-1.5 text-left sm:px-2.5 ${className}`} onClick={() => dialogRef.current?.showModal()}>
        <RoutePicture profile={route} className="h-8 w-6 shrink-0 sm:w-11" />
        <span className="min-w-0 flex-1 truncate text-[0.8125rem] font-bold sm:text-sm">{nameOf(route)}</span>
        <svg viewBox="0 0 12 12" className="h-3 w-3 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M2.5 4.5L6 8l3.5-3.5" /></svg>
      </button>
      <dialog ref={dialogRef} aria-label="Choose a route" className="route-dialog operator-scrollbar panel m-auto text-ice" onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
        <div className="p-4 sm:p-5">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-lg font-bold leading-tight">Choose a route</h2>
            <button type="button" className="button" onClick={close}>Close</button>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {ROUTES.map(id => (
              <button key={id} type="button" aria-pressed={route === id} className="choice flex flex-col p-2 text-left" onClick={() => { onChoose(id); close(); }}>
                <span className="grid place-items-center self-stretch rounded-md bg-night py-2"><RoutePicture profile={id} className="h-16 sm:h-20" /></span>
                <span className="mt-2 px-1 text-sm font-bold leading-tight">{nameOf(id)}</span>
                <span className="secondary mt-0.5 px-1 pb-1 text-xs leading-snug">{TRAJECTORY_OPTIONS.find(option => option.profile === id)?.description}</span>
              </button>
            ))}
          </div>
        </div>
      </dialog>
    </>
  );
}
