import * as THREE from 'three';

/** Name on the left wing, read from behind. */
function makeDecal() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D context unavailable');
  context.fillStyle = '#fff';
  context.font = '700 92px B612, sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText('RS 01', 256, 68);
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  return texture;
}

/** Painted foam under clear lacquer, with the seams of its panels and a registration. */
export function makeAircraftMaterial() {
  const material = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.5, metalness: 0, clearcoat: 0.55, clearcoatRoughness: 0.22, side: THREE.DoubleSide, envMapIntensity: 0.85,
  });
  const decal = { value: makeDecal() };
  material.addEventListener('dispose', () => decal.value.dispose());
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDecal = decal;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPart;\nvarying vec3 vPartNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = position;\nvPartNormal = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPart;\nvarying vec3 vPartNormal;\nuniform sampler2D uDecal;')
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        {
          float x = abs(vPart.x), pixel = fwidth(vPart.x) + fwidth(vPart.z);
          // Seams between body, inner wing and outer wing, and along the spar.
          float seam = min(min(abs(x - 0.118), abs(x - 0.42)), x > 0.13 && x < 0.69 ? abs(vPart.z - (0.082 - 0.545 * (x - 0.16))) : 1.0);
          float line = (1.0 - smoothstep(0.0006, 0.0006 + max(pixel, 0.0006), seam)) * min(1.0, 0.0022 / max(pixel, 0.0005));
          diffuseColor.rgb *= 1.0 - 0.5 * line;
          // Slight wear, so that large white areas do not look empty.
          float wear = sin(vPart.x * 61.0 + sin(vPart.z * 37.0) * 2.0) * sin(vPart.z * 83.0 + vPart.x * 19.0);
          diffuseColor.rgb *= 0.975 + 0.025 * wear;
          // The wing is swept; the letters follow it.
          vec2 place = vec2((0.45 - vPart.x) / 0.2, (vPart.z + 0.55 * (vPart.x - 0.35) + 0.055) / 0.05 + 0.5);
          if (vPartNormal.y > 0.3 && vPart.x > 0.24 && place.x > 0.0 && place.x < 1.0 && place.y > 0.0 && place.y < 1.0) {
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.045, 0.09), texture2D(uDecal, place).a * 0.92);
          }
        }`);
  };
  return material;
}
