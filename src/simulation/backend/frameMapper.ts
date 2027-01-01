import { SimulationFrameMessage } from '../contracts/backendMessages';
import { TelemetryPoint } from '../contracts/telemetryTypes';
import { normalizeDegrees } from '../math/angles';
import { MISSION_AREA_SIZE_M } from '../missionArea';

type Unvalidated<T> = {
  [K in keyof T]?: T[K] extends readonly unknown[] ? T[K] : T[K] extends object ? Unvalidated<T[K]> : T[K];
};

/**
 * A parsed frame before validation: the bridge checks only `type` and
 * `schema_version`, so every field may be absent. `pitchRateDegS` is a
 * fallback spelling the mapper reads; the current backend does not emit it.
 */
export type BackendFrame = Unvalidated<SimulationFrameMessage> & { uav_state?: { pitchRateDegS?: number } };

export function toFinite(value: unknown, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function mapBackendFrameToTelemetry(frame: BackendFrame): Omit<TelemetryPoint, 'time'> {
  const uav = frame.uav_state ?? {};
  const wing = frame.wing_state ?? {};
  const aero = frame.aero_state ?? {};
  const control = frame.control_state ?? {};
  const metrics = frame.rl_metrics ?? {};
  const reference = frame.reference_state ?? {};
  const position = Array.isArray(uav.position) ? uav.position : [];
  const attitude = Array.isArray(uav.attitude) ? uav.attitude : [];
  const commands = Array.isArray(control.actuator_commands) ? control.actuator_commands : [];
  const ailerons = control.aileron_deflection ?? {};
  const flaps = control.flap_deflection ?? {};
  const spoilers = control.spoiler_deployment ?? {};
  const windDirection = Array.isArray(aero.wind_direction) ? aero.wind_direction : [];
  const windBody = Array.isArray(aero.wind_body) ? aero.wind_body : [];

  return {
    tipDeflection: toFinite(wing.tip_deflection),
    pitchRate: toFinite(uav.pitch_rate_deg_s ?? uav.pitchRateDegS),
    controlEffort: toFinite(control.control_energy),
    reward: toFinite(metrics.reward),
    strain: toFinite(wing.average_strain),
    forwardPosition: toFinite(position[0]),
    eastPosition: toFinite(position[1]),
    altitude: toFinite(position[2]),
    airspeed: toFinite(uav.airspeed),
    mach: toFinite(uav.mach),
    rollAngle: toFinite(attitude[0]),
    pitchAngle: toFinite(attitude[1]),
    yawAngle: normalizeDegrees(toFinite(attitude[2])),
    angleOfAttack: toFinite(aero.angle_of_attack_deg),
    sideslipAngle: toFinite(aero.sideslip_deg),
    flightPathAngle: toFinite(aero.flight_path_angle_deg),
    loadFactorNz: toFinite(aero.load_factor_nz, 1),
    leftAileron: toFinite(ailerons.left, toFinite(commands[0])),
    rightAileron: toFinite(ailerons.right, toFinite(commands[1])),
    elevator: toFinite(control.elevator_deflection, toFinite(commands[2])),
    rudder: toFinite(control.rudder_deflection, toFinite(commands[3])),
    flapLeft: toFinite(flaps.left),
    flapRight: toFinite(flaps.right),
    leftSpoiler: toFinite(spoilers.left),
    rightSpoiler: toFinite(spoilers.right),
    throttle: toFinite(control.throttle, toFinite(commands[4]) / 100),
    flightMode: String(uav.flight_mode ?? control.flight_phase ?? ''),
    autopilot: String(reference.autopilot ?? frame.controller ?? ''),
    trajectoryProfile: String(frame.profile ?? reference.trajectory_profile ?? ''),
    targetAltitude: toFinite(reference.target_altitude),
    altitudeError: toFinite(reference.altitude_error),
    targetAirspeed: toFinite(reference.target_airspeed),
    airspeedError: toFinite(reference.airspeed_error),
    distanceError: toFinite(reference.distance_error),
    distanceToReference: toFinite(reference.distance_to_reference),
    targetPitch: toFinite(reference.target_pitch_deg),
    targetRoll: toFinite(reference.target_roll_deg),
    targetHeading: normalizeDegrees(toFinite(reference.target_heading_deg)),
    targetLateralOffset: toFinite(reference.target_lateral_offset),
    referenceForwardPosition: toFinite(reference.reference_position_n),
    referenceEastPosition: toFinite(reference.reference_position_e),
    referenceAltitude: toFinite(reference.reference_altitude, toFinite(reference.target_altitude)),
    horizontalReferenceError: toFinite(reference.horizontal_reference_error),
    missionAreaSize: toFinite(reference.mission_area_size_m, MISSION_AREA_SIZE_M),
    circleDiameter: toFinite(reference.circle_diameter_m),
    circleRadius: toFinite(reference.circle_radius_m),
    circleAirspeed: toFinite(reference.circle_airspeed_mps),
    circleDirection: toFinite(reference.circle_direction, 1),
    circleStartTime: toFinite(reference.circle_start_time_s, 0),
    windSpeed: toFinite(aero.wind_speed),
    windDirectionX: toFinite(windDirection[0]),
    windDirectionY: toFinite(windDirection[1]),
    windDirectionZ: toFinite(windDirection[2]),
    windBodyX: toFinite(windBody[0]),
    windBodyY: toFinite(windBody[1]),
    windBodyZ: toFinite(windBody[2]),
    turbulenceIntensity: toFinite(aero.turbulence_intensity),
    gustLevel: toFinite(aero.gust_level),
  };
}
