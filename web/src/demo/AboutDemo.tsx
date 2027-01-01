import { useRef } from 'react';
import { FAIR_COMPARISON_URL } from './links';

const LINK = 'underline decoration-seam underline-offset-4 hover:decoration-ice';

/** What the demo shows, for those who want to know more than the one sentence in the panel. */
export function AboutDemo() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className={`cursor-pointer whitespace-nowrap text-xs ${LINK}`} aria-haspopup="dialog" onClick={() => dialogRef.current?.showModal()}>About</button>
      <dialog ref={dialogRef} aria-label="About this demo" className="route-dialog operator-scrollbar panel m-auto max-w-[36rem] text-ice" onClick={(event) => { if (event.target === event.currentTarget) dialogRef.current?.close(); }}>
        <div className="space-y-3 p-5 text-sm leading-relaxed">
          <h2 className="text-lg font-bold leading-tight">About this demo</h2>
          <p>These are recorded flights of the simulator, one per controller, route and wind. The number on each controller is its distance to the route at this moment.</p>
          <p>The autopilot corrects its heading for the wind. "Uncorrected" shows the classic circle without that correction: the wind then carries every flight about 72 m off the runway line during the climb.</p>
          <p>The classic circle is laid where each flight ends its straight leg, so its flights lie apart. The other routes are fixed on the ground.</p>
          <p>Single flights are no ranking. Over <a className={LINK} href={FAIR_COMPARISON_URL}>2,400 flights</a> the HJB supervisor brings no meaningful gain; the heading correction does.</p>
          <p className="text-haze">The aircraft is drawn larger than the land.</p>
          <button type="button" className="button" onClick={() => dialogRef.current?.close()}>Close</button>
        </div>
      </dialog>
    </>
  );
}
