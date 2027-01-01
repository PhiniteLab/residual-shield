import { create } from 'zustand';
import { TelemetryPoint, TelemetryStream } from '../simulation/contracts/telemetryTypes';
import { ControllerMode, ControllerMetrics } from '../simulation/contracts/controllerTypes';
import { Scenario, ExperimentConfig, ExperimentState } from '../simulation/contracts/experimentTypes';

export type BackendEffectMode = 'calm' | 'headwind' | 'tailwind' | 'crosswind' | 'turbulence' | 'gust';
export type BackendController = 'fixed_matlab_autopilot' | 'online_q_learning' | 'sharq_hjb';
export type BackendTrajectoryProfile = 'runway_takeoff_accel_200' | 'takeoff_climbout_200' | 'high_speed_climb_s_turn_200' | 'straight_climb_altitude_hold' | 'figure_eight' | 'racetrack' | 'loiter_orbit' | 'fight_mode'
  | 'route_circle' | 'route_figure_eight' | 'route_racetrack' | 'route_square' | 'route_survey' | 'route_spiral' | 'route_custom';
export type FlightUiMode = 'cinematic' | 'operator';

/** Point of a route that is known in advance; metres. */
export type RoutePoint = { north: number; east: number; altitude: number };

/** A route drawn by the user: [north, east] of its points, and one height for all; metres. */
export type DrawnRoute = { points: [number, number][]; height: number };

export type RecordedTrack = { controller: BackendController; points: TelemetryPoint[] };

interface SimulationState {
  // Experiment / Physics configs
  experiment: ExperimentState;

  // Controller
  controllerMode: ControllerMode;
  controllerMetrics: ControllerMetrics;

  // Data
  telemetry: TelemetryStream;
  latestTelemetry?: TelemetryPoint;
  backendActive: boolean;
  /** The backend is connected, but has sent no frame for some seconds. */
  backendStalled: boolean;
  backendEffectMode: BackendEffectMode;
  backendController: BackendController;
  backendTrajectoryProfile: BackendTrajectoryProfile;
  backendResetNonce: number;
  uiMode: FlightUiMode;
  /** The whole route, when it is known before the flight; the live backend reports only its current reference point. */
  plannedRoute: RoutePoint[] | null;
  /** The route that the live backend announced for a `route_*` profile; null for the other profiles. */
  routePoints: RoutePoint[] | null;
  /** The last point of `routePoints` leads back to the first. */
  routeClosed: boolean;
  /** What the profile `route_custom` flies. */
  drawnRoute: DrawnRoute | null;
  /** Complete recorded flights to compare, one per controller; null while live. The views draw each up to the current time. */
  recordedTracks: RecordedTrack[] | null;

  // Actions
  setControllerMode: (mode: ControllerMode) => void;
  setExperimentConfig: (partial: Partial<ExperimentConfig>) => void;
  toggleSimulation: () => void;
  addTelemetry: (point: Omit<TelemetryPoint, 'time'>) => void;
  /** Replace the history by a stretch of a recording; its last point becomes the current one. */
  showTelemetry: (points: TelemetryPoint[]) => void;
  setRecording: (plannedRoute: RoutePoint[], recordedTracks: RecordedTrack[]) => void;
  resetTelemetry: () => void;
  incrementTime: (dt: number) => void;
  setTime: (t: number) => void;
  setBackendActive: (active: boolean) => void;
  setBackendStalled: (stalled: boolean) => void;
  setBackendEffectMode: (mode: BackendEffectMode) => void;
  setBackendController: (controller: BackendController) => void;
  setBackendTrajectoryProfile: (profile: BackendTrajectoryProfile) => void;
  /** Fly a drawn route from the runway, also when another drawn route is being flown. */
  flyDrawnRoute: (route: DrawnRoute) => void;
  setRoute: (points: RoutePoint[], closed: boolean) => void;
  requestBackendReset: () => void;
  setUiMode: (mode: FlightUiMode) => void;
  toggleUiMode: () => void;
}

const MAX_TELEMETRY_POINTS = 480;

export const useSimulationStore = create<SimulationState>((set) => ({
  experiment: {
    isRunning: true,
    time: 0,
    currentConfig: {
      scenario: 'steady',
      windSpeed: 25,
      crosswind: 0,
      turbulenceIntensity: 0.2,
      angleOfAttack: 2.5,
      wingStiffness: 1.0,
      payloadMass: 5.0,
      sensorNoiseLevel: 0,
    }
  },

  controllerMode: 'passive',
  controllerMetrics: {
    controlEffort: 0,
    saturationLimit: 100,
    active: false,
  },

  telemetry: {
    history: [],
    maxPoints: MAX_TELEMETRY_POINTS,
  },
  latestTelemetry: undefined,
  backendActive: false,
  backendStalled: false,
  backendEffectMode: 'calm',
  backendController: 'fixed_matlab_autopilot',
  backendTrajectoryProfile: 'runway_takeoff_accel_200',
  backendResetNonce: 0,
  uiMode: 'cinematic',
  plannedRoute: null,
  routePoints: null,
  routeClosed: false,
  drawnRoute: null,
  recordedTracks: null,

  setControllerMode: (mode) => set((state) => ({
    controllerMode: mode,
    telemetry: { ...state.telemetry, history: [] },
    latestTelemetry: undefined,
    experiment: { ...state.experiment, time: 0 }
  })),

  setExperimentConfig: (partial) => set((state) => {
    const isNewScenario = partial.scenario && partial.scenario !== state.experiment.currentConfig.scenario;
    return {
      experiment: {
        ...state.experiment,
        time: isNewScenario ? 0 : state.experiment.time,
        currentConfig: { ...state.experiment.currentConfig, ...partial }
      },
      telemetry: {
        ...state.telemetry,
        history: isNewScenario ? [] : state.telemetry.history
      },
      latestTelemetry: isNewScenario ? undefined : state.latestTelemetry
    };
  }),

  toggleSimulation: () => set((state) => ({
    experiment: { ...state.experiment, isRunning: !state.experiment.isRunning }
  })),

  addTelemetry: (point) => set((state) => {
    const newPoint: TelemetryPoint = { ...point, time: state.experiment.time };
    const newHistory = [...state.telemetry.history, newPoint].slice(-state.telemetry.maxPoints);
    return {
      telemetry: { ...state.telemetry, history: newHistory },
      latestTelemetry: newPoint,
      controllerMetrics: { ...state.controllerMetrics, controlEffort: point.controlEffort }
    };
  }),

  showTelemetry: (points) => set((state) => {
    const history = points.slice(-state.telemetry.maxPoints);
    const latest = history[history.length - 1];
    return {
      telemetry: { ...state.telemetry, history },
      latestTelemetry: latest,
      experiment: { ...state.experiment, time: latest?.time ?? 0 },
    };
  }),

  setRecording: (plannedRoute, recordedTracks) => set({ plannedRoute, recordedTracks }),

  resetTelemetry: () => set((state) => ({
    telemetry: { ...state.telemetry, history: [] },
    latestTelemetry: undefined,
    experiment: { ...state.experiment, time: 0 }
  })),

  incrementTime: (dt) => set((state) => ({
    experiment: { ...state.experiment, time: state.experiment.time + dt }
  })),

  setTime: (t) => set((state) => ({
    experiment: { ...state.experiment, time: t }
  })),

  // A connection that opens or closes starts without a stall.
  setBackendActive: (active) => set({ backendActive: active, backendStalled: false }),
  setBackendStalled: (stalled) => set({ backendStalled: stalled }),
  setBackendEffectMode: (mode) => set({ backendEffectMode: mode }),
  setBackendController: (controller) => set({ backendController: controller }),
  // Changing the trajectory profile already triggers the bridge's
  // ``[trajectoryProfile]`` effect, which resets telemetry and sends a reset
  // command. We must not also bump ``backendResetNonce`` here or the bridge
  // fires two reset commands back-to-back on every profile switch.
  // The route of the old profile goes at once; the backend announces the new one.
  setBackendTrajectoryProfile: (profile) => set((state) => (profile === state.backendTrajectoryProfile ? state : { backendTrajectoryProfile: profile, routePoints: null, routeClosed: false })),
  flyDrawnRoute: (route) => set((state) => ({
    drawnRoute: route,
    routePoints: null,
    routeClosed: false,
    backendTrajectoryProfile: 'route_custom',
    // The same profile again is no change that the bridge would notice.
    backendResetNonce: state.backendResetNonce + (state.backendTrajectoryProfile === 'route_custom' ? 1 : 0),
  })),
  setRoute: (points, closed) => set({ routePoints: points, routeClosed: closed }),
  requestBackendReset: () => set((state) => ({ backendResetNonce: state.backendResetNonce + 1 })),
  setUiMode: (mode) => set({ uiMode: mode }),
  toggleUiMode: () => set((state) => ({ uiMode: state.uiMode === 'cinematic' ? 'operator' : 'cinematic' }))
}));

/** Number of points of a recorded flight up to a time; the samples are evenly spaced and the first lies one interval after the start. */
export function flownCount({ points }: RecordedTrack, time: number) {
  return Math.min(Math.round(time / points[0].time), points.length);
}
