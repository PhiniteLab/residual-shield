import { useEffect, useRef } from 'react';
import { useSimulationStore } from '../../state/simulationStore';
import { backendCommandForEffect } from './commands';
import { type BackendFrame, mapBackendFrameToTelemetry, toFinite } from './frameMapper';

const UI_TELEMETRY_SAMPLE_INTERVAL_S = 0.10;
const BACKEND_FRAME_SCHEMA_VERSION = 1;

function safeWebSocketSend(socket: WebSocket | null | undefined, payload: unknown): boolean {
  // Guards against InvalidStateError thrown when ``send`` is called while the
  // socket is still CONNECTING or has been CLOSING/CLOSED. Returns false if
  // the message was dropped so callers can fall back to the next reconnect.
  if (!socket || socket.readyState !== WebSocket.OPEN) return false;
  try {
    socket.send(typeof payload === 'string' ? payload : JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function BackendTelemetryBridge() {
  const effectMode = useSimulationStore(state => state.backendEffectMode);
  const controller = useSimulationStore(state => state.backendController);
  const trajectoryProfile = useSimulationStore(state => state.backendTrajectoryProfile);
  const resetNonce = useSimulationStore(state => state.backendResetNonce);
  const socketRef = useRef<WebSocket | null>(null);
  const lastUiTelemetryTimestampRef = useRef(-Infinity);
  const effectModeRef = useRef(effectMode);
  const trajectoryProfileRef = useRef(trajectoryProfile);

  useEffect(() => {
    effectModeRef.current = effectMode;
    safeWebSocketSend(socketRef.current, backendCommandForEffect(effectMode, 'configure', trajectoryProfileRef.current));
  }, [effectMode, controller]);

  useEffect(() => {
    trajectoryProfileRef.current = trajectoryProfile;
    lastUiTelemetryTimestampRef.current = -Infinity;
    useSimulationStore.getState().resetTelemetry();
    safeWebSocketSend(socketRef.current, backendCommandForEffect(effectModeRef.current, 'reset', trajectoryProfile));
  }, [trajectoryProfile]);

  useEffect(() => {
    if (resetNonce === 0) return;
    lastUiTelemetryTimestampRef.current = -Infinity;
    useSimulationStore.getState().resetTelemetry();
    safeWebSocketSend(socketRef.current, backendCommandForEffect(effectModeRef.current, 'reset', trajectoryProfileRef.current));
  }, [resetNonce]);

  useEffect(() => {
    const viteEnv = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
    const wsUrl = viteEnv?.VITE_BACKEND_WS_URL ?? viteEnv?.VITE_UAV_BACKEND_WS ?? 'ws://localhost:8000/ws/uav-digital-twin';
    let closed = false;
    let socket: WebSocket | undefined;

    const connect = () => {
      if (closed) return;
      socket = new WebSocket(wsUrl);
      socketRef.current = socket;
      socket.onopen = () => {
        const store = useSimulationStore.getState();
        lastUiTelemetryTimestampRef.current = -Infinity;
        store.resetTelemetry();
        store.setBackendActive(true);
        safeWebSocketSend(socket, backendCommandForEffect(effectModeRef.current, 'start', trajectoryProfileRef.current));
      };
      socket.onmessage = (event) => {
        let frame: BackendFrame;
        try {
          frame = JSON.parse(event.data) as BackendFrame;
        } catch {
          // Backend should always emit valid JSON; if not, drop the frame
          // instead of crashing the listener and tearing down the bridge.
          return;
        }
        if (frame.type !== 'simulation_frame' || toFinite(frame.schema_version, -1) !== BACKEND_FRAME_SCHEMA_VERSION) return;
        const store = useSimulationStore.getState();
        if (!store.backendActive) store.setBackendActive(true);
        const timestamp = toFinite(frame.timestamp, store.experiment.time);
        const mode = String(frame.uav_state?.flight_mode ?? '');
        const isTerminalFrame = mode === 'landed' || mode === 'failed';
        if (!isTerminalFrame && timestamp - lastUiTelemetryTimestampRef.current < UI_TELEMETRY_SAMPLE_INTERVAL_S) return;
        lastUiTelemetryTimestampRef.current = timestamp;
        store.setTime(timestamp);
        store.addTelemetry(mapBackendFrameToTelemetry(frame));
      };
      socket.onclose = () => {
        if (socketRef.current === socket) socketRef.current = null;
        useSimulationStore.getState().setBackendActive(false);
        if (!closed) window.setTimeout(connect, 2000);
      };
      socket.onerror = () => {
        useSimulationStore.getState().setBackendActive(false);
        socket?.close();
      };
    };

    connect();
    return () => {
      closed = true;
      useSimulationStore.getState().setBackendActive(false);
      socketRef.current = null;
      socket?.close();
    };
  }, []);

  return null;
}
