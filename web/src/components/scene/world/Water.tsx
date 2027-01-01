import { useFrame } from '@react-three/fiber';
import { memo, useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { METRES_TO_SCENE } from '../constants';
import { useQuality } from '../quality';
import { AIR_GLSL, airUniforms, SUN_COLOR } from './air';
import { levelsFor, useLevel, useWorld } from './worldData';
import { useWorldStatus } from './files';

const fragmentShader = /* glsl */`
  uniform float uTime;
  uniform sampler2D uLake[4];
  varying vec2 vOnLevel;
  varying float vLevel;
  uniform vec4 uHoles[4];
  #ifdef MIRROR
    uniform sampler2D tDiffuse;
    varying vec4 vMirrorUv;
  #endif
  varying vec3 vGround;
  varying vec3 vAway;
  ${AIR_GLSL}
  float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise2(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  // Slope of waves of one length, moving; it fades out before the waves get smaller than a pixel.
  vec2 waves(vec2 p, float size, vec2 drift, float pixel) {
    vec2 q = (p + drift * uTime) / size;
    const float d = 0.22;
    return vec2(noise2(q + vec2(d, 0.0)) - noise2(q - vec2(d, 0.0)), noise2(q + vec2(0.0, d)) - noise2(q - vec2(0.0, d)))
      * (1.0 - smoothstep(0.18, 0.75, pixel / size));
  }
  void main() {
    vec2 p = vGround.xy;
    int level = int(vLevel + 0.5);
    vec4 hole = level == 0 ? uHoles[0] : level == 1 ? uHoles[1] : level == 2 ? uHoles[2] : uHoles[3];
    if (p.x > hole.x && p.x < hole.y && p.y > hole.z && p.y < hole.w) discard;
    float lake = level == 0 ? texture2D(uLake[0], vOnLevel).r : level == 1 ? texture2D(uLake[1], vOnLevel).r : level == 2 ? texture2D(uLake[2], vOnLevel).r : texture2D(uLake[3], vOnLevel).r;
    if (lake < 0.42) discard;
    vec3 away = toLand(vAway);
    vec3 view = -normalize(away);
    float pixel = max(length(fwidth(p)), 0.001);
    vec2 turned = mat2(0.79, -0.61, 0.61, 0.79) * p;
    float gusts = noise2(p / 520.0 + uTime * 0.006) * 0.6 + noise2(turned / 130.0 - uTime * 0.012) * 0.4;
    vec2 slope = (waves(p, 31.0, vec2(1.9, 2.3), pixel) * 0.10 + waves(turned, 11.0, vec2(-1.5, 1.2), pixel) * 0.11
      + waves(p, 3.9, vec2(1.0, -1.3), pixel) * 0.12 + waves(turned, 1.3, vec2(0.7, 0.6), pixel) * 0.11) * (0.4 + 1.1 * gusts);
    // Slope along north and east; the world group has -x east and z north.
    vec3 normal = normalize(vec3(slope.y, 1.0, -slope.x));
    float facing = max(dot(view, normal), 0.03);
    float fresnel = 0.02 + 0.98 * pow(1.0 - facing, 5.0);
    vec3 mirrored = reflect(-view, normal);
    mirrored = normalize(vec3(mirrored.x, abs(mirrored.y) + 0.02, mirrored.z));
    vec3 reflection = skyLight(mirrored, 1.5 + 5.0 * smoothstep(0.5, 12.0, pixel));
    #ifdef MIRROR
      vec2 mirrorUv = vMirrorUv.xy / vMirrorUv.w + slope.yx * vec2(-0.35, 0.55);
      reflection = texture2D(tDiffuse, clamp(mirrorUv, 0.001, 0.999)).rgb;
    #endif
    // The mask falls off over a few metres at the shore, which gives a narrow band of shallow water.
    float shallow = 1.0 - smoothstep(0.5, 0.98, lake);
    vec3 body = mix(vec3(0.010, 0.060, 0.098), vec3(0.045, 0.190, 0.200), shallow) * (0.8 + 0.35 * gusts);
    vec3 color = mix(body, reflection, fresnel);
    // Glitter: the share of small wave facets that mirror the sun into the eye, for waves that are not resolved above.
    vec3 halfway = normalize(view + TO_SUN);
    vec2 needed = -halfway.xz / max(halfway.y, 0.04);
    vec2 missing = needed - vec2(-slope.y, slope.x);
    float roughness = 0.010 + 0.016 * gusts;
    float glitter = exp(-dot(missing, missing) / roughness) / (roughness * 60.0);
    float fine = noise2(turned / 1.7 + uTime * 0.9) * noise2(p / 2.3 - uTime * 0.7);
    float sparkle = mix(4.5 * smoothstep(0.38, 0.72, fine), 0.85, smoothstep(0.35, 1.6, pixel / 1.7));
    color += vec3(${SUN_COLOR.toArray().map(value => value.toFixed(3)).join(', ')}) * 7.0 * glitter * sparkle * (0.06 + fresnel);
    gl_FragColor = vec4(throughAir(color, away), smoothstep(0.42, 0.56, lake));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const vertexShader = /* glsl */`
  attribute vec3 ground;
  attribute vec3 onLevel;
  varying vec2 vOnLevel;
  varying float vLevel;
  varying vec3 vGround;
  varying vec3 vAway;
  #ifdef MIRROR
    uniform mat4 textureMatrix;
    varying vec4 vMirrorUv;
  #endif
  void main() {
    vGround = ground;
    vOnLevel = onLevel.xy;
    vLevel = onLevel.z;
    vAway = (modelMatrix * vec4(position, 1.0)).xyz - cameraPosition;
    #ifdef MIRROR
      vMirrorUv = textureMatrix * vec4(position, 1.0);
    #endif
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

/** The lake: mirror of land and sky, and glitter of the sun. Drawn where the water masks of the land say so. */
export const Water = memo(function Water() {
  const { levels, water_height: height } = useWorld();
  const quality = useQuality();
  const names = useMemo(() => levelsFor(levels, quality).slice(0, 4).map(level => level.name), [levels, quality]);
  const ready = useWorldStatus(state => state.ready);
  return height !== undefined && names.every(name => ready.includes(name)) ? <Lake names={names} height={height} /> : null;
});

function Lake({ names, height }: { names: string[]; height: number }) {
  const quality = useQuality();
  const last = names.length - 1;
  const loaded = [useLevel(names[0], quality), useLevel(names[Math.min(1, last)], quality), useLevel(names[Math.min(2, last)], quality), useLevel(names[Math.min(3, last)], quality)];
  const levels = useMemo(() => loaded.slice(0, names.length), [...loaded, names]);

  const geometry = useMemo(() => {
    const positions: number[] = [];
    const ground: number[] = [];
    const onLevel: number[] = [];
    levels.forEach(({ n0, n1, e0, e1 }, index) => {
      // The mirror of three.js lies in the plane z = 0 of its own frame.
      for (const [n, e] of [[n0, e0], [n1, e0], [n1, e1], [n0, e0], [n1, e1], [n0, e1]]) {
        positions.push(-e * METRES_TO_SCENE, -n * METRES_TO_SCENE, 0);
        ground.push(n, e, height);
        onLevel.push((e - e0) / (e1 - e0), (n1 - n) / (n1 - n0), index);
      }
    });
    const water = new THREE.BufferGeometry();
    water.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    water.setAttribute('ground', new THREE.Float32BufferAttribute(ground, 3));
    water.setAttribute('onLevel', new THREE.Float32BufferAttribute(onLevel, 3));
    return water;
  }, [levels, height]);

  const surface = useMemo(() => {
    const holes = [0, 1, 2, 3].map((index) => {
      const inner = levels[index + 1];
      return inner ? new THREE.Vector4(inner.n0, inner.n1, inner.e0, inner.e1) : new THREE.Vector4(1, -1, 1, -1);
    });
    const masks = [0, 1, 2, 3].map(index => levels[Math.min(index, levels.length - 1)].lake);
    const uniforms = { ...airUniforms, uTime: { value: 0 }, uLake: { value: masks }, uHoles: { value: holes } };
    const shore = { side: THREE.DoubleSide, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 };
    if (quality !== 'high') return new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, ...shore }));
    const mirror = new Reflector(geometry, {
      textureWidth: 1024,
      textureHeight: 576,
      multisample: 0,
      clipBias: 0.02,
      shader: {
        name: 'LakeWater',
        uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
        vertexShader: `#define MIRROR\n${vertexShader}`,
        fragmentShader: `#define MIRROR\n${fragmentShader}`,
      },
    });
    // The mirror copies its uniforms; these must stay shared with the other materials.
    const material = mirror.material as THREE.ShaderMaterial;
    Object.assign(material.uniforms, uniforms);
    Object.assign(material, shore);
    return mirror;
  }, [geometry, levels, quality]);

  useEffect(() => () => {
    geometry.dispose();
    (surface.material as THREE.Material).dispose();
    if (surface instanceof Reflector) surface.dispose();
  }, [geometry, surface]);
  useFrame((_, delta) => { (surface.material as THREE.ShaderMaterial).uniforms.uTime.value += delta; });

  return <primitive object={surface} rotation={[-Math.PI / 2, 0, 0]} position={[0, height * METRES_TO_SCENE, 0]} frustumCulled={false} />;
}
