import { useEffect, useRef, useState } from 'react';
import { useSimulationStore } from '../../state/simulationStore';
import { CONTROLLER_OPTIONS, EFFECT_OPTIONS, TRAJECTORY_OPTIONS } from './options';

const SHOWN_MS = 2800;

/** Confirms each choice in words for a moment, whether it was made with the mouse or a key. */
export function Notice() {
  const [notice, setNotice] = useState<{ id: number; text: string; color?: string } | null>(null);
  const idRef = useRef(0);

  useEffect(() => {
    let timer = 0;
    const say = (text: string, color?: string) => {
      idRef.current += 1;
      setNotice({ id: idRef.current, text, color });
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setNotice(null), SHOWN_MS);
    };
    const unsubscribe = useSimulationStore.subscribe((state, before) => {
      const flying = state.backendActive && state.latestTelemetry !== undefined;
      if (state.backendTrajectoryProfile !== before.backendTrajectoryProfile || state.drawnRoute !== before.drawnRoute) {
        const mission = TRAJECTORY_OPTIONS.find(option => option.profile === state.backendTrajectoryProfile);
        say(`${state.backendTrajectoryProfile === 'route_custom' ? 'Your own route' : mission?.label}: new flight from the runway`);
      } else if (state.backendController !== before.backendController) {
        const controller = CONTROLLER_OPTIONS.find(option => option.controller === state.backendController);
        if (controller) say(flying ? `${controller.label} takes over at ${state.experiment.time.toFixed(0)} s` : `${controller.label} selected`, controller.color);
      } else if (state.backendEffectMode !== before.backendEffectMode) {
        const effect = EFFECT_OPTIONS.find(option => option.mode === state.backendEffectMode);
        if (effect) say(`${effect.label}: ${effect.description}`);
      } else if (state.backendResetNonce !== before.backendResetNonce) {
        say('Back on the runway');
      }
    });
    return () => {
      unsubscribe();
      window.clearTimeout(timer);
    };
  }, []);

  return (
    <div aria-live="polite" className="pointer-events-none">
      {notice && (
        <div key={notice.id} className="notice panel flex items-center gap-2.5 px-4 py-2 text-sm">
          {notice.color && <span className="h-1.5 w-5 rounded-full" style={{ backgroundColor: notice.color }} />}
          {notice.text}
        </div>
      )}
    </div>
  );
}
