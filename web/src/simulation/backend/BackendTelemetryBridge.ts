import { useEffect, useRef } from 'react';
import { useWorldStatus } from '../../components/scene/world/files';
import { useSimulationStore } from '../../state/simulationStore';
import { backendCommandForEffect } from './commands';
import { type BackendFrame, mapBackendFrameToTelemetry, toFinite } from './frameMapper';
import { readRoute } from './routeMessage';

const UI_TELEMETRY_SAMPLE_INTERVAL_S = 0.10;
// Frame times are sums of 0.01 s steps; without this margin rounding would drop every second frame.
const SAMPLE_TOLERANCE_S = 0.005;
const STALL_CHECK_MS = 500;
const STALL_AFTER_CHECKS = 6;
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
  const silentChecksRef = useRef(0);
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

  // The simulator can pause for seconds, and a stopped one leaves the socket open: say so instead of showing a frozen
  // picture. The next frame takes the message away.
  useEffect(() => {
    const check = window.setInterval(() => {
      // Counting checks instead of time leaves out the time in which the browser suspends a hidden page.
      silentChecksRef.current = document.hidden ? 0 : silentChecksRef.current + 1;
      if (silentChecksRef.current >= STALL_AFTER_CHECKS && socketRef.current?.readyState === WebSocket.OPEN) {
        useSimulationStore.getState().setBackendStalled(true);
      }
    }, STALL_CHECK_MS);
    return () => window.clearInterval(check);
  }, []);

  // The simulator begins its flight when it is connected; connecting waits until the runway can be seen.
  const sceneryReady = useWorldStatus(state => state.started);
  useEffect(() => {
    if (!sceneryReady) return;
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
        silentChecksRef.current = 0;
        store.resetTelemetry();
        store.setBackendActive(true);
        safeWebSocketSend(socket, backendCommandForEffect(effectModeRef.current, 'start', trajectoryProfileRef.current));
      };
      socket.onmessage = (event) => {
        let frame: BackendFrame;
        try {
          const message: unknown = JSON.parse(event.data);
          const route = readRoute(message);
          if (route) {
            // A route that was overtaken by another choice comes too late.
            const store = useSimulationStore.getState();
            if (route.profile === store.backendTrajectoryProfile) store.setRoute(route.points, route.closed);
            return;
          }
          frame = message as BackendFrame;
        } catch {
          // Backend should always emit valid JSON; if not, drop the frame
          // instead of crashing the listener and tearing down the bridge.
          return;
        }
        if (frame.type !== 'simulation_frame' || toFinite(frame.schema_version, -1) !== BACKEND_FRAME_SCHEMA_VERSION) return;
        const store = useSimulationStore.getState();
        if (!store.backendActive) store.setBackendActive(true);
        silentChecksRef.current = 0;
        if (store.backendStalled) store.setBackendStalled(false);
        const timestamp = toFinite(frame.timestamp, store.experiment.time);
        if (timestamp < lastUiTelemetryTimestampRef.current) {
          // Time never runs backwards within a flight, so this frame starts a new one. The last one shown may be a late
          // frame of the old flight that arrived after a reset.
          lastUiTelemetryTimestampRef.current = -Infinity;
          store.resetTelemetry();
        }
        const mode = String(frame.uav_state?.flight_mode ?? '');
        const isTerminalFrame = mode === 'landed' || mode === 'failed';
        if (!isTerminalFrame && timestamp - lastUiTelemetryTimestampRef.current < UI_TELEMETRY_SAMPLE_INTERVAL_S - SAMPLE_TOLERANCE_S) return;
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
  }, [sceneryReady]);

  return null;
}
