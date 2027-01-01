import { useFrame } from '@react-three/fiber';
import { memo, useEffect, useLayoutEffect, useMemo } from 'react';
import * as THREE from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { TelemetryPoint } from '../../simulation/contracts/telemetryTypes';
import { type BackendController, flownCount, type RoutePoint, useSimulationStore } from '../../state/simulationStore';
import { CONTROLLER_OPTIONS, controllerOf } from '../operator/options';
import { ROUTE_COLOR } from './constants';
import { useQuality } from './quality';
import { worldPoint } from './coordinates';
import { viewPose } from './viewPose';

/** Route and flown paths, drawn inside the world group. */
export function FlightTraces() {
  const history = useSimulationStore(state => state.telemetry.history);
  const time = useSimulationStore(state => state.latestTelemetry?.time ?? 0);
  const controller = useSimulationStore(state => state.backendController);
  const plannedRoute = useSimulationStore(state => state.plannedRoute);
  const tracks = useSimulationStore(state => state.recordedTracks);
  const routePoints = useSimulationStore(state => state.routePoints);
  const routeClosed = useSimulationStore(state => state.routeClosed);
  const known = useMemo<RoutePoint[] | null>(() => (
    routePoints && routePoints.length > 1 ? [...routePoints, ...(routeClosed ? [routePoints[0]] : [])] : plannedRoute
  ), [routePoints, routeClosed, plannedRoute]);
  const route = useMemo<RoutePoint[]>(() => known ?? history.map(point => ({
    north: point.referenceForwardPosition ?? point.forwardPosition,
    east: point.referenceEastPosition ?? point.eastPosition,
    altitude: point.referenceAltitude ?? point.targetAltitude ?? point.altitude,
  })), [known, history]);
  const gain = useLineGain();
  const routeColor = useMemo(() => new THREE.Color(ROUTE_COLOR).multiplyScalar(gain), [gain]);
  const routeLine = useMemo(() => route.map(({ north, east, altitude }) => worldPoint(north, east, altitude)), [route]);
  return (
    <>
      {routeLine.length > 1 && <RouteLine points={routeLine} color={routeColor} />}
      {tracks
        ? tracks.map(track => (
          <FlownPath key={track.controller} points={track.points} count={flownCount(track, time)} controller={track.controller} width={track.controller === controller ? 4 : 1.6} attached={track.controller === controller} />
        ))
        : <FlownPath points={history} count={history.length} controller={controller} width={3.2} attached />}
    </>
  );
}

/** Brightness of a line before tone mapping; the detailed picture is toned as a whole, which would dull the lines. */
const useLineGain = () => (useQuality() === 'high' ? 1.3 : 1);

/** The reference line; it changes only with the route. */
const RouteLine = memo(function RouteLine({ points, color }: { points: [number, number, number][]; color: THREE.Color }) {
  const material = useMemo(() => new LineMaterial({ linewidth: 3, toneMapped: false }), []);
  const line = useMemo(() => {
    const geometry = new LineGeometry();
    geometry.setPositions(points.flat());
    const route = new Line2(geometry, material);
    route.frustumCulled = false;
    return route;
  }, [points, material]);
  useLayoutEffect(() => { material.color.copy(color); }, [material, color]);
  useEffect(() => () => line.geometry.dispose(), [line]);
  useEffect(() => () => material.dispose(), [material]);
  return <primitive object={line} />;
});

const TRAIL_POINTS = 240;
/** Newest points that the smoothed live view may not have reached yet. */
const LATE_POINTS = 12;

type TrailPoint = Pick<TelemetryPoint, 'forwardPosition' | 'eastPosition' | 'altitude' | 'autopilot'>;

/** Write the segments between the points `from` and `to` into the buffers of the trail, each in the colour of its end. */
function writeTrail({ geometry }: { geometry: LineGeometry }, points: TrailPoint[], from: number, to: number, colorOf: (point: TrailPoint) => THREE.Color) {
  const ends = (geometry.getAttribute('instanceStart') as THREE.InterleavedBufferAttribute).data;
  const colors = (geometry.getAttribute('instanceColorStart') as THREE.InterleavedBufferAttribute).data;
  for (let i = from; i + 1 < to; i += 1) {
    for (const [offset, point] of [[0, points[i]], [3, points[i + 1]]] as const) {
      ends.array.set(worldPoint(point.forwardPosition, point.eastPosition, point.altitude), 6 * i + offset);
    }
    const { r, g, b } = colorOf(points[i + 1]);
    colors.array.set([r, g, b, r, g, b], 6 * i);
  }
  ends.needsUpdate = true;
  colors.needsUpdate = true;
}

/**
 * The last stretch of the flown path; it thins out with age, so that old loops do not fill the picture. Each part keeps
 * the colour of the controller that flew it; `controller` stands in where the telemetry names none.
 */
function FlownPath({ points, count, controller, width, attached }: { points: TelemetryPoint[]; count: number; controller: BackendController; width: number; attached: boolean }) {
  const gain = useLineGain();
  const colorOf = useMemo(() => {
    const colors = new Map(CONTROLLER_OPTIONS.map(option => [option.controller, new THREE.Color(option.color).multiplyScalar(gain)]));
    return (point: TrailPoint) => colors.get(controllerOf(point.autopilot) ?? controller) ?? new THREE.Color(gain, gain, gain);
  }, [controller, gain]);
  // One buffer and one material for the whole flight: ten updates a second must not build anything new.
  const line = useMemo(() => {
    const geometry = new LineGeometry();
    geometry.setPositions(new Float32Array((TRAIL_POINTS + 1) * 3));
    geometry.setColors(new Float32Array((TRAIL_POINTS + 1) * 3));
    const material = new LineMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false });
    const segments = { value: 1 };
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uSegments = segments;
      shader.vertexShader = shader.vertexShader.replace('void main() {', 'uniform float uSegments;\nvarying float vAge;\nvoid main() {\nvAge = float(gl_InstanceID + 1) / uSegments;');
      shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'varying float vAge;\nvoid main() {').replace('#include <tonemapping_fragment>', 'gl_FragColor.a *= pow(vAge, 1.5);\n#include <tonemapping_fragment>');
    };
    const trail = new Line2(geometry, material);
    trail.frustumCulled = false;
    const show = (count: number) => {
      geometry.instanceCount = Math.max(count, 0);
      segments.value = Math.max(count, 1);
    };
    return { trail, geometry, material, show };
  }, []);
  useEffect(() => () => { line.geometry.dispose(); line.material.dispose(); }, [line]);
  useLayoutEffect(() => {
    line.material.linewidth = width;
  }, [line, width]);
  const recent = useMemo(() => points.slice(Math.max(count - TRAIL_POINTS, 0), count), [points, count]);
  useLayoutEffect(() => {
    writeTrail(line, recent, 0, recent.length, colorOf);
    line.show(recent.length - 1);
  }, [line, recent, colorOf]);
  // The aircraft is drawn between two points of its path: its trail ends at the aircraft, not at the newest point.
  useFrame(() => {
    if (!attached || recent.length < 2) return;
    const [north, east] = [Math.cos(THREE.MathUtils.degToRad(viewPose.yaw)), Math.sin(THREE.MathUtils.degToRad(viewPose.yaw))];
    const ahead = (point: TelemetryPoint) => (point.forwardPosition - viewPose.north) * north + (point.eastPosition - viewPose.east) * east > 0;
    const first = Math.max(recent.length - LATE_POINTS, 1);
    let passed = recent.length;
    while (passed > first && ahead(recent[passed - 1])) passed -= 1;
    const aircraft = { forwardPosition: viewPose.north, eastPosition: viewPose.east, altitude: viewPose.altitude, autopilot: (recent[passed] ?? recent[passed - 1]).autopilot };
    writeTrail(line, [...recent.slice(0, passed), aircraft], first - 1, passed + 1, colorOf);
    line.show(passed);
  });
  return <primitive object={line.trail} />;
}
