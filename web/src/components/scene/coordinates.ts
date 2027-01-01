import * as THREE from 'three';
import { AIRCRAFT_GROUND_CLEARANCE, METRES_TO_SCENE } from './constants';

// The aircraft stays at the scene origin with its nose along +z and its belly along -y; the world
// moves and turns underneath it. Three.js is right-handed with y up, so seen from behind the right
// wing lies along -x and, at heading north, east does too.

/** Position of an inertial point (north, east, altitude in metres) inside the world group. */
export function worldPoint(north: number, east: number, altitude: number): [number, number, number] {
  return [-east * METRES_TO_SCENE, altitude * METRES_TO_SCENE + AIRCRAFT_GROUND_CLEARANCE, north * METRES_TO_SCENE];
}

/** Move and turn the world group so that the given aircraft position and heading end up at the origin, nose along +z. */
export function placeWorld(group: THREE.Object3D, north: number, east: number, altitude: number, headingDeg: number) {
  const heading = THREE.MathUtils.degToRad(headingDeg);
  const [x, y, z] = worldPoint(north, east, altitude);
  group.rotation.set(0, heading, 0);
  group.position.set(
    -(x * Math.cos(heading) + z * Math.sin(heading)),
    -y,
    x * Math.sin(heading) - z * Math.cos(heading),
  );
}
