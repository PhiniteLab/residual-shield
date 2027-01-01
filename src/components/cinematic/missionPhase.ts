import { clamp } from '../../simulation/aero/flightVisualizationModel';
import { TelemetryPoint } from '../../simulation/contracts/telemetryTypes';

export function missionPhase(latest?: TelemetryPoint) {
  if (!latest) return { label: 'PRE-FLIGHT', detail: 'awaiting backend telemetry', progress: 0 };
  if (latest.trajectoryProfile === 'fight_mode') {
    const fightElapsed = Math.max(0, latest.time - 18);
    if (latest.altitude < 35) return { label: 'FIGHT MODE · TAKEOFF', detail: 'combat climb from runway 36', progress: clamp(latest.airspeed / 90, 0, 0.3) };
    if (latest.altitude < 210) return { label: 'FIGHT MODE · CLIMB', detail: 'arming maneuver corridor', progress: clamp(0.3 + latest.altitude / 240 * 0.35, 0.3, 0.65) };
    return {
      label: 'FIGHT MODE · DOGFIGHT',
      detail: 'S-turn reference · visual inverted roll package',
      progress: clamp(0.68 + (fightElapsed % 24) / 75, 0.68, 1),
    };
  }
  const targetAltitude = latest.targetAltitude ?? 200;
  const circleStart = latest.circleStartTime ?? 0;
  if ((latest.time ?? 0) > 0 && circleStart > 0 && latest.time >= circleStart) {
    return { label: 'ORBIT CAPTURE', detail: `${(latest.circleDiameter ?? 200).toFixed(0)} m reference circle`, progress: 1 };
  }
  if (latest.altitude < 8) {
    return { label: 'RUNWAY ROLL', detail: 'accelerating from threshold 36', progress: clamp(latest.airspeed / 90, 0, 0.32) };
  }
  if (latest.altitude < targetAltitude - 12) {
    return { label: 'CLIMB-OUT', detail: `target ${targetAltitude.toFixed(0)} m`, progress: clamp(0.32 + latest.altitude / targetAltitude * 0.38, 0.32, 0.7) };
  }
  return { label: 'WAYPOINT LEG', detail: 'stabilising before orbit entry', progress: 0.82 };
}
