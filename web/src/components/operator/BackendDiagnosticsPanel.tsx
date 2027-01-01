import { type BackendLifecycle } from '../../simulation/backend/useBackendLifecycle';

export function BackendDiagnosticsPanel({ lifecycle }: { lifecycle: BackendLifecycle }) {
  const { status, backendActive } = lifecycle;
  return (
    <section>
      <h2 className="text-[0.8125rem]">Backend Diagnostics</h2>
      <dl className="mt-2 divide-y divide-seam/40 text-xs">
        <Row label="Process" value={status.pid ? `${status.state}, pid ${status.pid}` : status.state} />
        <Row label="Connection" value={backendActive ? 'open' : 'closed'} />
      </dl>
      <p className="mt-2 text-xs leading-relaxed text-haze">{status.message ?? 'No message'}</p>
      {status.state === 'unavailable' && (
        <p className="mt-2 text-xs leading-relaxed text-alert">Start and Stop work only while the page runs from its development server. Otherwise run <span className="select-all text-ice">uavsim serve</span> in a terminal.</p>
      )}
      <h3 className="mt-4 text-xs text-haze">Last output</h3>
      <pre className="operator-scrollbar mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md bg-dusk p-2 font-sans text-[0.6875rem] leading-relaxed">
        {status.lastLog?.trim() || 'None. A simulator that this page did not start keeps its output to itself.'}
      </pre>
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 py-1.5">
      <dt className="text-haze">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
