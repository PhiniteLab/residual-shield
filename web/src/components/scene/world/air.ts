import * as THREE from 'three';
import { METRES_TO_SCENE, SUN_AZIMUTH_DEG, SUN_ELEVATION_DEG } from '../constants';

// Sky and air. The sky is a photograph (see scripts/make_scenery.py); haze, reflections and ambient light are read from
// it too, so that they always fit.

const azimuth = THREE.MathUtils.degToRad(SUN_AZIMUTH_DEG);
const elevation = THREE.MathUtils.degToRad(SUN_ELEVATION_DEG);
/** Direction to the sun in the world group: -x is east, z is north. */
export const SUN_DIRECTION = new THREE.Vector3(-Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));
export const SUN_COLOR = new THREE.Color(1, 0.84, 0.64);

/** Even light blue, until the picture is there or in case it does not load. */
const PLAIN_SKY = new THREE.DataTexture(new Uint8Array([140, 158, 178, 255]), 1, 1);
PLAIN_SKY.needsUpdate = true;

/** Shared by every material: the sky picture, and the heading by which the world group is turned. */
export const airUniforms = { uSky: { value: PLAIN_SKY as THREE.Texture }, uSkySize: { value: 8192 }, uYaw: { value: 0 } };

const number = (value: number) => value.toFixed(6);

export const AIR_GLSL = /* glsl */`
  uniform sampler2D uSky;
  uniform float uSkySize;
  uniform float uYaw;
  const vec3 TO_SUN = vec3(${SUN_DIRECTION.toArray().map(number).join(', ')});
  const float METRES = ${number(1 / METRES_TO_SCENE)};

  /** From the frame of the camera to that of the world group. */
  vec3 toLand(vec3 v) { float c = cos(uYaw), s = sin(uYaw); return vec3(c * v.x - s * v.z, v.y, s * v.x + c * v.z); }

  /** Light from a direction of the world group; \`blur\` is the width of the average in degrees. */
  vec3 skyLight(vec3 direction, float blur) {
    float east = atan(-direction.x, direction.z) / 6.2831853;
    float height = asin(clamp(direction.y, -1.0, 1.0)) / 3.1415927;
    // The picture reaches from straight up to six degrees below the horizon.
    vec2 uv = vec2(east - ${number(SUN_AZIMUTH_DEG / 360)} + SKY_SUN_COLUMN, 1.0 - (0.5 - height) / (96.0 / 180.0));
    vec3 stored = textureLod(uSky, vec2(uv.x, clamp(uv.y, 0.004, 0.998)), max(log2(blur * uSkySize / 360.0), 0.0)).rgb;
    stored *= stored;
    vec3 light = stored / max(1.0 - stored, 0.02);
    // A little more colour than the camera kept.
    return max(mix(vec3(dot(light, vec3(0.3, 0.55, 0.15))), light, 1.85), 0.0) * vec3(0.94, 1.08, 1.16);
  }

  /** What distance does to a colour: some of its light is lost, and light of the air behind it is added. */
  vec3 throughAir(vec3 color, vec3 away) {
    float distance = length(away) * METRES;
    vec3 direction = away / max(length(away), 1e-4);
    vec3 glow = skyLight(normalize(vec3(direction.x, 0.06, direction.z)), 14.0) * vec3(0.95, 1.06, 1.08);
    // Blue light is scattered first, so far land turns bluish before it fades.
    vec3 clear = exp(-pow(distance / vec3(36000.0, 29000.0, 22000.0), vec3(1.15)));
    return mix(glow, color, clear);
  }`.replace('SKY_SUN_COLUMN', '0.5951');

const AWAY_VERTEX = /* glsl */`
  vec4 placeInScene = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    placeInScene = instanceMatrix * placeInScene;
  #endif
  vAway = (modelMatrix * placeInScene).xyz - cameraPosition;`;

type Shader = Parameters<THREE.Material['onBeforeCompile']>[0];

/** Give a built-in material the distance haze of the sky picture. */
export function addAir(shader: Shader) {
  Object.assign(shader.uniforms, airUniforms);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vAway;')
    .replace('#include <project_vertex>', `#include <project_vertex>\n${AWAY_VERTEX}`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\nvarying vec3 vAway;\n${AIR_GLSL}`)
    .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb = throughAir(gl_FragColor.rgb, toLand(vAway));');
}

/** Standard material in the evening air. */
export function airMaterial(parameters: THREE.MeshStandardMaterialParameters) {
  const material = new THREE.MeshStandardMaterial(parameters);
  material.onBeforeCompile = addAir;
  return material;
}

/** The sky itself; \`ground\` is the light that comes from below, for the ambient light only. */
export function makeSkyMaterial(withGround: boolean) {
  return new THREE.ShaderMaterial({
    uniforms: airUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: 'varying vec3 vDirection; void main() { vDirection = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */`
      varying vec3 vDirection;
      ${AIR_GLSL}
      void main() {
        vec3 direction = normalize(vDirection);
        vec3 color = skyLight(direction, 0.0);
        ${withGround
    ? 'color = mix(vec3(0.42, 0.27, 0.18), min(color, 6.0), smoothstep(-0.12, 0.0, direction.y));'
    : `float toSun = dot(direction, TO_SUN);
        color += vec3(1.0, 0.72, 0.42) * (smoothstep(0.99990, 0.99996, toSun) * 22.0 + pow(max(toSun, 0.0), 1800.0) * 1.2);
        color = mix(skyLight(normalize(vec3(direction.x, 0.06, direction.z)), 14.0), color, smoothstep(0.0, 0.09, direction.y));`}
        gl_FragColor = vec4(color, 1.0);
        ${withGround ? '' : '#include <tonemapping_fragment>\n#include <colorspace_fragment>'}
      }`,
  });
}
