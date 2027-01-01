import { useFrame } from '@react-three/fiber';
import { TelemetryPoint } from '../../simulation/contracts/telemetryTypes';
import { headingErrorDegrees, normalizeDegrees } from '../../simulation/math/angles';
import { useSimulationStore } from '../../state/simulationStore';

/** What the scene draws in this animation frame. Angles in degrees, lengths in metres, throttle 0 to 1. */
export const viewPose = {
  north: 0, east: 0, altitude: 0, yaw: 0, pitch: 0, roll: 0, leftAileron: 0, rightAileron: 0, elevator: 0, rudder: 0, throttle: 0,
};

/** A recording knows the flight between two samples; it sets this to give the exact pose of every animation frame. */
export const poseSource: { current: (() => TelemetryPoint | undefined) | null } = { current: null };

/** Move the pose toward a telemetry point by the given shares; 1 takes the point as it is. */
function follow(latest: TelemetryPoint | undefined, position: number, attitude: number, surfaces: number) {
  const pose = viewPose;
  const linear = (from: number, to: number, share: number) => from + (to - from) * share;
  const angle = (from: number, to: number, share: number) => normalizeDegrees(from + headingErrorDegrees(from, to) * share);
  const pitch = latest?.pitchAngle ?? 0;
  pose.north = linear(pose.north, latest?.forwardPosition ?? 0, position);
  pose.east = linear(pose.east, latest?.eastPosition ?? 0, position);
  pose.altitude = linear(pose.altitude, Math.max(latest?.altitude ?? 0, 0), position);
  pose.yaw = angle(pose.yaw, latest?.yawAngle ?? 0, position);
  // The model trims nose-down at high speed, which would look like a dive in level flight:
  // the nose is never drawn below the flight path.
  pose.pitch = angle(pose.pitch, Math.max(pitch, latest?.flightPathAngle ?? pitch), attitude);
  // The model has no contact of the wing tips with the ground, and a crosswind rolls it at the moment of the lift-off:
  // near the ground the wing is drawn only as steep as its tips have room.
  const steepest = Math.asin(Math.min(0.12 + 0.07 * pose.altitude, 1)) * 180 / Math.PI;
  pose.roll = angle(pose.roll, Math.min(Math.max(latest?.rollAngle ?? 0, -steepest), steepest), attitude);
  pose.leftAileron = linear(pose.leftAileron, latest?.leftAileron ?? 0, surfaces);
  pose.rightAileron = linear(pose.rightAileron, latest?.rightAileron ?? 0, surfaces);
  pose.elevator = linear(pose.elevator, latest?.elevator ?? 0, surfaces);
  pose.rudder = linear(pose.rudder, latest?.rudder ?? 0, surfaces);
  pose.throttle = linear(pose.throttle, latest?.throttle ?? 0, surfaces);
}

/** Updates `viewPose` before the rest of the scene reads it: exactly from a recording, smoothed from live telemetry. */
export function ViewPoseDriver() {
  useFrame((_, delta) => {
    if (poseSource.current) {
      const exact = poseSource.current();
      if (exact) follow(exact, 1, 1, 1);
      return;
    }
    const { latestTelemetry, experiment } = useSimulationStore.getState();
    if (!latestTelemetry || experiment.time <= 0.12) {
      follow(latestTelemetry, 1, 1, 1);
      return;
    }
    const share = (rate: number) => 1 - Math.exp(-delta * rate);
    follow(latestTelemetry, share(latestTelemetry.trajectoryProfile === 'fight_mode' ? 5.2 : 6.4), share(4.2), share(12));
  }, -1);
  return null;
}
