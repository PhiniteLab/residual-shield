import { useEffect, useState } from 'react';
import { useSimulationStore } from '../../state/simulationStore';

type BackendProcessStatus = {
  state: 'stopped' | 'starting' | 'running' | 'stopping' | 'error' | 'unavailable';
  pid?: number | null;
  message?: string;
  lastLog?: string;
};

async function backendApi(path: 'start' | 'stop' | 'status'): Promise<BackendProcessStatus> {
  const response = await fetch(`/api/backend/${path}`, { method: path === 'status' ? 'GET' : 'POST' });
  if (!response.ok) throw new Error(`Backend API ${response.status}`);
  return response.json() as Promise<BackendProcessStatus>;
}

export function useBackendLifecycle() {
  const backendActive = useSimulationStore(state => state.backendActive);
  const reset = useSimulationStore(state => state.requestBackendReset);
  const [status, setStatus] = useState<BackendProcessStatus>({ state: 'stopped', message: 'Not checked yet' });
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    try {
      setStatus(await backendApi('status'));
    } catch (error) {
      setStatus({ state: 'unavailable', message: error instanceof Error ? error.message : 'Vite backend API unavailable' });
    }
  };

  const command = async (action: 'start' | 'stop') => {
    setBusy(true);
    try {
      setStatus(await backendApi(action));
      if (action === 'start') window.setTimeout(refresh, 900);
    } catch (error) {
      setStatus({ state: 'unavailable', message: error instanceof Error ? error.message : 'Backend API unavailable' });
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    refresh();
    const refreshIfVisible = () => {
      if (!document.hidden) void refresh();
    };
    const refreshOnVisible = () => {
      if (!document.hidden) void refresh();
    };
    const id = window.setInterval(refreshIfVisible, 2500);
    const stopOnClose = () => {
      navigator.sendBeacon?.('/api/backend/stop', new Blob(['{}'], { type: 'application/json' }));
    };
    document.addEventListener('visibilitychange', refreshOnVisible);
    window.addEventListener('beforeunload', stopOnClose);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', refreshOnVisible);
      window.removeEventListener('beforeunload', stopOnClose);
    };
  }, []);

  return { status, busy, backendActive, reset, command };
}

export type BackendLifecycle = ReturnType<typeof useBackendLifecycle>;
