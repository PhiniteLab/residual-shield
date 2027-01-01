import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Shape of a flying wing with the size of the simulated aircraft: 1.42 m span, elevons, a rudder in each
// winglet and a pusher propeller. Metres; nose along +z, up +y, left wing along +x. Visual only.

export const FOAM = '#dcdedc';
export const ORANGE = '#f4570f';
export const CARBON = '#2b3140';

/** A cut through the wing at distance `x` from the centre line. */
type Section = { x: number; leadingEdge: number; chord: number; y: number; thickness: number };

const SECTIONS: Section[] = [
  { x: 0, leadingEdge: 0.37, chord: 0.6, y: 0.008, thickness: 0.118 },
  { x: 0.035, leadingEdge: 0.352, chord: 0.578, y: 0.008, thickness: 0.112 },
  { x: 0.068, leadingEdge: 0.285, chord: 0.5, y: 0.006, thickness: 0.088 },
  { x: 0.105, leadingEdge: 0.215, chord: 0.415, y: 0.003, thickness: 0.06 },
  { x: 0.16, leadingEdge: 0.165, chord: 0.35, y: 0, thickness: 0.041 },
  { x: 0.23, leadingEdge: 0.125, chord: 0.315, y: 0.001, thickness: 0.034 },
  { x: 0.42, leadingEdge: 0.018, chord: 0.256, y: 0.009, thickness: 0.026 },
  { x: 0.6, leadingEdge: -0.083, chord: 0.2, y: 0.018, thickness: 0.019 },
  { x: 0.685, leadingEdge: -0.131, chord: 0.174, y: 0.022, thickness: 0.016 },
  { x: 0.711, leadingEdge: -0.16, chord: 0.14, y: 0.024, thickness: 0.011 },
];
const CHORD_STATIONS = [0, 0.025, 0.09, 0.2, 0.34, 0.5, 0.64];
const HINGE = 0.77;
export const ELEVON_SPAN: [number, number] = [0.23, 0.6];
const TIP_BAND_X = 0.6;

function sectionAt(x: number): Section {
  const next = Math.max(1, SECTIONS.findIndex(section => section.x >= x));
  const [a, b] = [SECTIONS[next - 1], SECTIONS[next]];
  const share = (x - a.x) / (b.x - a.x);
  const mix = (key: keyof Section) => a[key] + (b[key] - a[key]) * share;
  return { x, leadingEdge: mix('leadingEdge'), chord: mix('chord'), y: mix('y'), thickness: mix('thickness') };
}

/** Half thickness of a NACA 00xx profile at chord share `c`, per unit of its full thickness. */
function halfThickness(c: number) {
  return 5 * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c ** 2 + 0.2843 * c ** 3 - 0.1036 * c ** 4);
}

/** Closed ring around a section between two chord shares, upper side first. */
function ring(section: Section, stations: number[], side: number): THREE.Vector3[] {
  const point = (c: number, upper: boolean) => {
    const camber = 0.16 * section.thickness * (4 * c * (1 - c));
    const half = halfThickness(c) * section.thickness * (upper ? 1.12 : 0.88);
    return new THREE.Vector3(side * section.x, section.y + camber + (upper ? half : -half), section.leadingEdge - c * section.chord);
  };
  return [...stations.map(c => point(c, true)), ...[...stations].reverse().map(c => point(c, false))];
}

type Paint = (centre: THREE.Vector3, upper: boolean) => string;

/** Skin over a row of rings with the same number of points, closed at both ends; every facet has its own colour. */
function skin(rings: THREE.Vector3[][], paint: Paint): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const color = new THREE.Color();
  const facet = (corners: THREE.Vector3[], upper: boolean) => {
    const centre = corners.reduce((sum, corner) => sum.add(corner), new THREE.Vector3()).divideScalar(corners.length);
    color.set(paint(centre, upper));
    for (const vertex of corners.length === 4 ? [0, 1, 2, 1, 3, 2].map(index => corners[index]) : corners) {
      positions.push(vertex.x, vertex.y, vertex.z);
      colors.push(color.r, color.g, color.b);
    }
  };
  const count = rings[0].length;
  for (let r = 0; r + 1 < rings.length; r += 1) {
    for (let i = 0; i < count; i += 1) {
      const j = (i + 1) % count;
      const upper = i < count / 2 - 1;
      facet([rings[r][i], rings[r][j], rings[r + 1][i], rings[r + 1][j]], upper);
    }
  }
  for (const end of [rings[0], rings[rings.length - 1]]) {
    for (let i = 1; i + 1 < count; i += 1) facet([end[0], end[i], end[i + 1]], i < count / 2 - 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  // Smooth over the curved skin, sharp along the edges.
  return toCreasedNormals(geometry, 0.7);
}

const paintWing: Paint = (centre, upper) => {
  const x = Math.abs(centre.x);
  if (x > TIP_BAND_X) return ORANGE;
  if (!upper) return '#c9ced3';
  // Battery hatch on the back of the body.
  if (x < 0.05 && centre.z < 0.27 && centre.z > -0.07) return CARBON;
  return FOAM;
};

/** One half of the wing and body without its elevon; `side` is +1 for the left half, -1 for the right. */
export function halfWing(side: number): THREE.BufferGeometry[] {
  const full = [...CHORD_STATIONS, HINGE, 0.9, 1];
  const cut = [...CHORD_STATIONS, HINGE - 0.006];
  const [inner, outer] = ELEVON_SPAN;
  const between = (from: number, to: number) => SECTIONS.filter(section => section.x >= from && section.x <= to);
  return [
    skin(between(0, inner).map(section => ring(section, full, side)), paintWing),
    skin(between(inner, outer).map(section => ring(section, cut, side)), paintWing),
    skin(between(outer, 1).map(section => ring(section, full, side)), paintWing),
  ];
}

/** A moving surface: geometry relative to its pivot, the pivot, and the axis that a positive angle turns around. */
export type MovingSurface = { geometry: THREE.BufferGeometry; pivot: THREE.Vector3; axis: THREE.Vector3 };

/** Elevon; turning by a negative angle around the axis lowers the trailing edge. */
export function elevon(side: number): MovingSurface {
  const gap = 0.004;
  const sections = [ELEVON_SPAN[0] + gap, 0.42, ELEVON_SPAN[1] - gap].map(sectionAt);
  const hinge = sections.map(section => new THREE.Vector3(side * section.x, section.y + 0.11 * section.thickness, section.leadingEdge - HINGE * section.chord));
  const rings = sections.map(section => ring(section, [HINGE + 0.006, 0.88, 1], side));
  const geometry = skin(rings, (_, upper) => (upper ? ORANGE : '#d9571a'));
  const pivot = hinge[0];
  geometry.translate(-pivot.x, -pivot.y, -pivot.z);
  const axis = hinge[2].clone().sub(pivot).normalize().multiplyScalar(side);
  return { geometry, pivot, axis };
}

const FIN = { rootZ: -0.135, rootChord: 0.185, tipZ: -0.262, tipChord: 0.095, height: 0.185, x: 0.708, lean: 0.022, y: 0.016 };

function finRing(height: number, side: number, from: number, to: number) {
  const share = height / FIN.height;
  const lead = FIN.rootZ + (FIN.tipZ - FIN.rootZ) * share;
  const chord = FIN.rootChord + (FIN.tipChord - FIN.rootChord) * share;
  const x = side * (FIN.x + FIN.lean * share);
  const half = (c: number) => Math.max(halfThickness(c) * 0.085 * chord, 0.0008);
  const stations = [from, from + (to - from) * 0.35, to];
  const at = (c: number, sign: number) => new THREE.Vector3(x + sign * half(c), FIN.y + height, lead - c * chord);
  return [...stations.map(c => at(c, 1)), ...[...stations].reverse().map(c => at(c, -1))];
}

const FIN_HINGE = 0.66;

/** Fixed front part of a winglet. */
export function fin(side: number): THREE.BufferGeometry {
  return skin([0, FIN.height * 0.62, FIN.height].map(height => finRing(height, side, 0, FIN_HINGE - 0.01)),
    centre => (centre.y > FIN.y + FIN.height * 0.62 ? ORANGE : FOAM));
}

/** Rudder of a winglet; turning by a negative angle around the axis moves the trailing edge to the left. */
export function rudder(side: number): MovingSurface {
  const geometry = skin([0.008, FIN.height * 0.94].map(height => finRing(height, side, FIN_HINGE + 0.01, 1)), () => ORANGE);
  const hingeAt = (height: number) => {
    const [front] = finRing(height, side, FIN_HINGE, 1);
    return new THREE.Vector3(side * (FIN.x + FIN.lean * height / FIN.height), front.y, front.z);
  };
  const pivot = hingeAt(0.008);
  geometry.translate(-pivot.x, -pivot.y, -pivot.z);
  return { geometry, pivot, axis: hingeAt(FIN.height).sub(pivot).normalize() };
}

/** One propeller blade along +y, twisted from hub to tip. */
export function blade(): THREE.BufferGeometry {
  const ringAt = (radius: number, width: number, twistDeg: number) => {
    const twist = THREE.MathUtils.degToRad(twistDeg);
    return [[-1, 0], [0, 1], [1, 0], [0, -1]].map(([across, through]) => {
      const a = across * width / 2;
      const b = through * 0.0022;
      return new THREE.Vector3(a * Math.cos(twist) - b * Math.sin(twist), radius, a * Math.sin(twist) + b * Math.cos(twist));
    });
  };
  return skin([ringAt(0.008, 0.016, 48), ringAt(0.045, 0.024, 34), ringAt(0.09, 0.019, 22), ringAt(0.118, 0.008, 16)], () => '#1c212c');
}
