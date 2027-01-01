import * as THREE from 'three';
import { TelemetryPoint } from '../../simulation/contracts/telemetryTypes';
import { headingErrorDegrees, normalizeDegrees } from '../../simulation/math/angles';
import { ALTITUDE_VISUAL_SCALE, AIRCRAFT_WHEEL_OFFSET, HORIZONTAL_MOTION_VISUAL_GAIN, WORLD_SCALE } from './constants';

export function worldFromBody(latest?: TelemetryPoint): {
  position: [number, number, number];
  rotation: [number, number, number];
} {
  // Flight-sim convention: the aircraft is anchored at the scene origin with
  // its nose along scene +z, right wing along +x, belly along -y. We express
  // the inertial world origin (0,0,0)_NED in the body frame and then map
  //   body x (nose)        → scene +z
  //   body y (right wing)  → scene +x
  //   body z (down)        → scene -y
  // so that as the aircraft pitches/rolls (handled by the aircraft mesh) the
  // world slides realistically underneath it, and as it yaws the world rotates
  // about scene +y by -ψ so its visual heading lines up with the cockpit view.
  const altitudeM = Math.max(latest?.altitude ?? 0, 0);
  const pn = latest?.forwardPosition ?? 0;
  const pe = latest?.eastPosition ?? 0;
  const psi = THREE.MathUtils.degToRad(normalizeDegrees(latest?.yawAngle ?? 0));
  const c = Math.cos(psi);
  const s = Math.sin(psi);
  // Aircraft inertial NED position is (pn, pe, -altitude); the inertial origin
  // relative to the aircraft is therefore (-pn, -pe, +altitude). Rotate this
  // into the body frame using the heading transform (pitch/roll already live
  // on the aircraft mesh).
  const dxBody = -pn * c - pe * s; // along nose
  const dyBody = pn * s - pe * c;  // along right wing
  return {
    position: [
      dyBody * WORLD_SCALE * HORIZONTAL_MOTION_VISUAL_GAIN,
      -(altitudeM * ALTITUDE_VISUAL_SCALE + AIRCRAFT_WHEEL_OFFSET),
      dxBody * WORLD_SCALE * HORIZONTAL_MOTION_VISUAL_GAIN,
    ],
    rotation: [0, -psi, 0],
  };
}

export type SmoothedFlightPose = {
  pn: number;
  pe: number;
  altitude: number;
  yaw: number;
};

export function poseFromTelemetry(latest?: TelemetryPoint): SmoothedFlightPose {
  return {
    pn: latest?.forwardPosition ?? 0,
    pe: latest?.eastPosition ?? 0,
    altitude: Math.max(latest?.altitude ?? 0, 0),
    yaw: normalizeDegrees(latest?.yawAngle ?? 0),
  };
}

export function smoothPoseTowards(
  pose: SmoothedFlightPose,
  target: SmoothedFlightPose,
  delta: number,
  response = 5.2,
) {
  const factor = 1 - Math.exp(-delta * response);
  pose.pn = THREE.MathUtils.lerp(pose.pn, target.pn, factor);
  pose.pe = THREE.MathUtils.lerp(pose.pe, target.pe, factor);
  pose.altitude = THREE.MathUtils.lerp(pose.altitude, target.altitude, factor);
  pose.yaw = normalizeDegrees(pose.yaw + headingErrorDegrees(pose.yaw, target.yaw) * factor);
}

export function worldFromPose(pose: SmoothedFlightPose): {
  position: [number, number, number];
  rotation: [number, number, number];
} {
  const psi = THREE.MathUtils.degToRad(normalizeDegrees(pose.yaw));
  const c = Math.cos(psi);
  const s = Math.sin(psi);
  const dxBody = -pose.pn * c - pose.pe * s;
  const dyBody = pose.pn * s - pose.pe * c;
  return {
    position: [
      dyBody * WORLD_SCALE * HORIZONTAL_MOTION_VISUAL_GAIN,
      -(pose.altitude * ALTITUDE_VISUAL_SCALE + AIRCRAFT_WHEEL_OFFSET),
      dxBody * WORLD_SCALE * HORIZONTAL_MOTION_VISUAL_GAIN,
    ],
    rotation: [0, -psi, 0],
  };
}
