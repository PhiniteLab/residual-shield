import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { AIRCRAFT_SCENE_SCALE } from '../constants';
import { viewPose } from '../viewPose';
import { makeGlowTexture, makePropellerTexture, makeTrailTexture } from '../world/textures';
import { makeAircraftMaterial } from './paint';
import { blade, CARBON, elevon, fin, halfWing, rudder, type MovingSurface } from './airframe';

const MOTOR_Z = -0.262;
const SIDES = [1, -1];

/** Small flying-wing aircraft, built in code. Elevons, rudders and propeller follow `viewPose`. */
export function FlyingWing() {
  const parts = useMemo(() => ({
    shell: SIDES.flatMap(side => [...halfWing(side), fin(side)]),
    elevons: SIDES.map(elevon),
    rudders: SIDES.map(rudder),
    blade: blade(),
    glow: makeGlowTexture(),
    paint: makeAircraftMaterial(),
    disc: makePropellerTexture(),
    trail: makeTrailTexture(),
  }), []);
  useEffect(() => () => {
    parts.shell.forEach(geometry => geometry.dispose());
    [...parts.elevons, ...parts.rudders].forEach(({ geometry }) => geometry.dispose());
    parts.blade.dispose();
    parts.glow.dispose();
    parts.paint.dispose();
    parts.disc.dispose();
    parts.trail.dispose();
  }, [parts]);
  const elevonRefs = useRef<(THREE.Group | null)[]>([]);
  const rudderRefs = useRef<(THREE.Group | null)[]>([]);
  const propellerRef = useRef<THREE.Group>(null);
  const discRef = useRef<THREE.MeshBasicMaterial>(null);
  const trailRefs = useRef<(THREE.MeshBasicMaterial | null)[]>([]);

  useFrame((_, delta) => {
    const turn = (group: THREE.Group | null, surface: MovingSurface, degrees: number) => {
      group?.quaternion.setFromAxisAngle(surface.axis, -THREE.MathUtils.degToRad(THREE.MathUtils.clamp(degrees, -35, 35)));
    };
    // An elevon is elevator and aileron in one surface.
    turn(elevonRefs.current[0], parts.elevons[0], viewPose.elevator + viewPose.leftAileron);
    turn(elevonRefs.current[1], parts.elevons[1], viewPose.elevator + viewPose.rightAileron);
    parts.rudders.forEach((surface, index) => turn(rudderRefs.current[index], surface, viewPose.rudder));
    // Far slower than a real propeller, which would stand still or run backwards on a screen.
    const turning = viewPose.throttle > 0.005;
    if (propellerRef.current) {
      propellerRef.current.rotation.z += delta * (turning ? 8 + 60 * viewPose.throttle : 0);
      // At speed the blades dissolve into the disc.
      propellerRef.current.scale.x = turning ? 0.55 : 1;
    }
    if (discRef.current) discRef.current.opacity = turning ? 0.42 : 0;
    // Vapour off the wing tips, stronger in a tight turn.
    const tight = THREE.MathUtils.clamp((Math.abs(viewPose.roll) - 12) / 40, 0, 1) * (viewPose.altitude > 8 ? 1 : 0);
    trailRefs.current.forEach((trail) => { if (trail) trail.opacity = THREE.MathUtils.lerp(trail.opacity, 0.18 * tight, 1 - Math.exp(-delta * 3)); });
  });

  const moving = (surfaces: MovingSurface[], refs: typeof elevonRefs) => surfaces.map((surface, index) => (
    <group key={SIDES[index]} ref={(group) => { refs.current[index] = group; }} position={surface.pivot}>
      <mesh geometry={surface.geometry} material={parts.paint} castShadow receiveShadow />
    </group>
  ));

  return (
    <group scale={AIRCRAFT_SCENE_SCALE}>
      {parts.shell.map(geometry => (
        <mesh key={geometry.uuid} geometry={geometry} material={parts.paint} castShadow receiveShadow />
      ))}
      {moving(parts.elevons, elevonRefs)}
      {moving(parts.rudders, rudderRefs)}

      {/* Camera in the nose, airspeed probe, GPS antenna */}
      <mesh position={[0, -0.018, 0.345]}><sphereGeometry args={[0.027, 16, 12]} /><meshStandardMaterial color="#0b0f18" roughness={0.12} metalness={0.3} /></mesh>
      <mesh position={[0.3, 0.012, 0.16]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.0028, 0.0028, 0.15, 6]} /><meshStandardMaterial color={CARBON} /></mesh>
      <mesh position={[0, 0.067, -0.1]}><cylinderGeometry args={[0.02, 0.022, 0.012, 14]} /><meshStandardMaterial color="#c6ccd4" roughness={0.5} /></mesh>

      {/* Pusher motor and propeller */}
      <mesh position={[0, 0.01, MOTOR_Z + 0.02]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.019, 0.023, 0.05, 14]} /><meshStandardMaterial color={CARBON} roughness={0.4} metalness={0.5} /></mesh>
      <group position={[0, 0.01, MOTOR_Z - 0.012]}>
        <group ref={propellerRef}>
          {[0, Math.PI].map(angle => <mesh key={angle} geometry={parts.blade} rotation={[0, 0, angle]}><PaintedFoam /></mesh>)}
        </group>
        <mesh><circleGeometry args={[0.12, 48]} /><meshBasicMaterial ref={discRef} map={parts.disc} transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} /></mesh>
        <mesh position={[0, 0, -0.008]} rotation={[-Math.PI / 2, 0, 0]}><coneGeometry args={[0.014, 0.03, 12]} /><meshStandardMaterial color={CARBON} /></mesh>
      </group>

      {SIDES.map((side, index) => (
        <mesh key={side} position={[side * 0.72, 0.022, -1.55]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.03, 2.6]} />
          <meshBasicMaterial ref={(material) => { trailRefs.current[index] = material; }} map={parts.trail} transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      ))}

      {/* Navigation lights: red left, green right, white aft */}
      <NavigationLight position={[0.722, 0.02, -0.165]} color="#ff2d3d" glow={parts.glow} />
      <NavigationLight position={[-0.722, 0.02, -0.165]} color="#2dff8e" glow={parts.glow} />
      <NavigationLight position={[0, 0.06, -0.215]} color="#f4f7ff" glow={parts.glow} size={0.045} />
    </group>
  );
}

function PaintedFoam() {
  return <meshStandardMaterial vertexColors roughness={0.45} metalness={0.05} side={THREE.DoubleSide} />;
}

function NavigationLight({ position, color, glow, size = 0.055 }: { position: [number, number, number]; color: string; glow: THREE.Texture; size?: number }) {
  return (
    <group position={position}>
      <mesh><sphereGeometry args={[0.0065, 8, 6]} /><meshBasicMaterial color={color} toneMapped={false} /></mesh>
      <sprite scale={size}><spriteMaterial map={glow} color={color} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} /></sprite>
    </group>
  );
}
