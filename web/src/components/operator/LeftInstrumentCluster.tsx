import { type TelemetryPoint } from '../../simulation/contracts/telemetryTypes';
import { ControlSurfaces } from './instruments';
import { PrimaryFlightDisplay } from './PrimaryFlightDisplay';

/** The instruments as one column beside the 3D view. */
export function LeftInstrumentCluster({ latest }: { latest?: TelemetryPoint }) {
  return (
    <aside className="operator-scrollbar z-10 flex min-h-0 w-[19rem] shrink-0 flex-col gap-4 overflow-y-auto bg-night p-3" aria-label="Flight instruments">
      <PrimaryFlightDisplay latest={latest} />
      <ControlSurfaces latest={latest} />
    </aside>
  );
}
