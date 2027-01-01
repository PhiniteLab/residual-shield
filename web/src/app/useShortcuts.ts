import { useEffect, useRef } from 'react';
import { KEY_HELP_ID } from '../components/operator/CommandBar';
import { CONTROLLER_OPTIONS } from '../components/operator/options';
import { useSimulationStore } from '../state/simulationStore';

const TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/** Keys for the whole page. They rest while the user types or a dialog is open. */
export function useShortcuts(actions: { toggleFlight: () => void; reset: () => void }) {
  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (target?.closest(TYPING) || document.querySelector('dialog[open]')) return;
      const store = useSimulationStore.getState();
      const key = event.key.toLowerCase();
      const controller = /^[1-9]$/.test(key) ? CONTROLLER_OPTIONS[Number(key) - 1]?.controller : undefined;
      if (controller) store.setBackendController(controller);
      else if (key === 'v') store.toggleUiMode();
      else if (key === 'r') actionsRef.current.reset();
      else if (key === '?') (document.getElementById(KEY_HELP_ID) as HTMLDialogElement | null)?.showModal();
      // A focused button keeps the space bar for itself.
      else if (key === ' ' && !target?.closest('button, a, summary')) {
        event.preventDefault();
        actionsRef.current.toggleFlight();
      }
    };
    // A button that was clicked with the mouse gives the focus back, or the space bar would press it again.
    const onClick = (event: MouseEvent) => {
      if (event.detail > 0 && event.target instanceof Element) event.target.closest<HTMLElement>('button')?.blur();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('click', onClick);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('click', onClick);
    };
  }, []);
}
