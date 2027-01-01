import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useSimulationStore } from '../../state/simulationStore';
import { ControllerPanel, WindEffectsPanel, WindGlyph } from '../operator/MissionPanels';
import { CONTROLLER_OPTIONS, EFFECT_OPTIONS } from '../operator/options';
import { Chevron, RoutePicker } from '../routes/RoutePicker';

/** Route, controller and wind in three lines; each opens its choices. */
export function FlightChooser() {
  const controller = useSimulationStore(state => state.backendController);
  const effect = useSimulationStore(state => state.backendEffectMode);
  const flying = CONTROLLER_OPTIONS.find(option => option.controller === controller);
  const wind = EFFECT_OPTIONS.find(option => option.mode === effect);
  return (
    <div className="pointer-events-auto flex flex-col gap-1">
      <RoutePicker compact />
      <Dropdown
        label={`Controller: ${flying?.label}`}
        shown={<><span className="mx-1 h-1.5 w-5 rounded-full" style={{ backgroundColor: flying?.color }} /><span>{flying?.label}</span></>}
      >
        <ControllerPanel />
      </Dropdown>
      <Dropdown
        label={`Wind: ${wind?.label}`}
        shown={wind && <><span className="grid w-7 place-items-center"><WindGlyph mode={wind.mode} blowsToward={wind.blowsToward} /></span><span>{wind.label}</span><span className="hidden text-haze sm:inline">{wind.description}</span></>}
      >
        <WindEffectsPanel />
      </Dropdown>
    </div>
  );
}

/** A button that opens a panel below it until a press elsewhere or Escape. */
function Dropdown({ label, shown, children }: { label: string; shown: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => { if (!boxRef.current?.contains(event.target as Node)) setOpen(false); };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);
  return (
    <div ref={boxRef} className="relative">
      <button type="button" aria-label={label} aria-expanded={open} className="chooser" onClick={() => setOpen(!open)}>{shown}<Chevron /></button>
      {open && <div className="chooser-panel panel absolute left-0 top-full z-30 mt-1 w-[min(20rem,calc(100vw-2rem))] p-3">{children}</div>}
    </div>
  );
}
