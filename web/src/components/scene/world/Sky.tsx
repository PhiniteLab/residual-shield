import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useQuality } from '../quality';
import { viewPose } from '../viewPose';
import { airUniforms, makeSkyMaterial, SUN_COLOR, SUN_DIRECTION } from './air';
import { useWorldStatus } from './files';
import { useSkyTexture } from './materials';

/** Sky, the light of its sun, and the ambient light that it gives. It turns with the heading. */
export function EveningSky() {
  const quality = useQuality();
  const renderer = useThree(state => state.gl);
  const scene = useThree(state => state.scene);
  const sky = useSkyTexture();
  const groupRef = useRef<THREE.Group>(null);
  const material = useMemo(() => makeSkyMaterial(false), []);
  useEffect(() => () => material.dispose(), [material]);

  useLayoutEffect(() => {
    airUniforms.uSky.value = sky;
    airUniforms.uSkySize.value = (sky.image as { width: number }).width;
    const heading = airUniforms.uYaw.value;
    airUniforms.uYaw.value = 0;
    const source = new THREE.Scene();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), makeSkyMaterial(true));
    source.add(dome);
    const generator = new THREE.PMREMGenerator(renderer);
    const ambient = generator.fromScene(source, 0.01);
    scene.environment = ambient.texture;
    airUniforms.uYaw.value = heading;
    useWorldStatus.getState().markReady('sky');
    return () => {
      scene.environment = null;
      ambient.dispose();
      generator.dispose();
      dome.geometry.dispose();
      dome.material.dispose();
    };
  }, [sky, renderer, scene]);

  useFrame(() => {
    const yaw = THREE.MathUtils.degToRad(viewPose.yaw);
    airUniforms.uYaw.value = yaw;
    scene.environmentRotation.set(0, yaw, 0);
    groupRef.current?.rotation.set(0, yaw, 0);
  }, -1);

  const shadowSize = quality === 'high' ? 2048 : 1024;
  return (
    <group ref={groupRef}>
      <mesh material={material} renderOrder={-1} frustumCulled={false}><sphereGeometry args={[5200, 48, 32]} /></mesh>
      <directionalLight
        position={SUN_DIRECTION.clone().multiplyScalar(30)}
        intensity={4.1}
        color={SUN_COLOR}
        castShadow
        shadow-mapSize-width={shadowSize}
        shadow-mapSize-height={shadowSize}
        shadow-camera-left={-2.4}
        shadow-camera-right={2.4}
        shadow-camera-top={2.4}
        shadow-camera-bottom={-2.4}
        shadow-camera-near={10}
        shadow-camera-far={95}
        shadow-bias={-0.0004}
        shadow-normalBias={0.012}
      />
    </group>
  );
}
