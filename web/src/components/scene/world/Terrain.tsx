import { useLoader, useThree } from '@react-three/fiber';
import { memo, Suspense, useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { useQuality } from '../quality';
import { addAir } from './air';
import { useDetails } from './materials';
import { type Bounds, isFirst, levelsFor, type LoadedLevel, type PhotoTile, spacingOf, tilesFor, useLevel, useWorld, worldFile } from './worldData';
import { PictureLoader, useWorldStatus } from './files';
import { WorldPart } from './WorldStatus';

const boundsVector = ({ n0, n1, e0, e1 }: Bounds) => new THREE.Vector4(n0, n1, e0, e1);
const NOWHERE = new THREE.Vector4(1, -1, 1, -1);

const PHOTO_GROUND = /* glsl */`#include <color_fragment>
  {
    vec2 place = vGround.xy;
    // The next finer level covers this part.
    if (place.x > uHole.x && place.x < uHole.y && place.y > uHole.z && place.y < uHole.w) discard;
    vec2 onLevel = vec2((place.y - uLevel.z) / (uLevel.w - uLevel.z), (uLevel.y - place.x) / (uLevel.y - uLevel.x));
    if (texture2D(uLake, onLevel).r > 0.58) discard;
    vec2 uv = vec2((place.y - uTile.z) / (uTile.w - uTile.z), (place.x - uTile.x) / (uTile.y - uTile.x));
    vec3 photo = texture2D(uPhoto, uv).rgb;
    float away = length(vAway) * METRES;
    float pixel = max(length(fwidth(place)), 0.0005);

    // Steep walls are stretched in a photo from above: keep its colour, take the structure from a photo of a cliff.
    float steep = smoothstep(0.55, 1.05, length(vLandNormal.xz) / max(vLandNormal.y, 0.05));
    if (steep > 0.0) {
      vec3 wall = textureLod(uPhoto, uv, 4.0).rgb;
      vec2 side = abs(vLandNormal.x) > abs(vLandNormal.z) ? vec2(place.x, vGround.z) : vec2(place.y, vGround.z);
      vec3 layers = texture2D(uCliff, side / 46.0).rgb * 0.6 + texture2D(uCliff, side / 190.0 + 0.31).rgb * 0.4;
      photo = mix(photo, wall * clamp(dot(layers, vec3(0.4, 0.45, 0.15)) * 4.4, 0.25, 2.1), steep * 0.85);
    }
    #ifdef FINE_GROUND
      // Close to the camera the photo runs out of detail; grain of a close-up takes over, in the photo's own colour.
      float nearby = (1.0 - smoothstep(25.0, 170.0, away)) * (1.0 - steep);
      if (nearby > 0.0) {
        float brightness = dot(photo, vec3(0.33));
        float paved = 1.0 - smoothstep(0.10, 0.24, (max(photo.r, max(photo.g, photo.b)) - min(photo.r, min(photo.g, photo.b))) / max(brightness, 0.02));
        float soil = dot(texture2D(uSoil, place / 3.1).rgb, vec3(0.33)) * 0.55 + dot(texture2D(uSoil, place.yx / 13.7).rgb, vec3(0.33)) * 0.45;
        float tar = dot(texture2D(uTar, place / 6.5).rgb, vec3(0.33));
        photo *= mix(1.0, mix(soil / 0.23, 0.25 + 0.75 * tar / 0.19, paved), nearby * 0.75);
      }
    #endif
    // The photos were taken under a high sun; warmer light and a little more contrast suit the afternoon.
    photo = pow(photo, vec3(1.30, 1.38, 1.44)) * vec3(1.34, 1.16, 1.02);
    diffuseColor.rgb = photo;
  }`;

function useTileMaterial(level: LoadedLevel, tile: PhotoTile, hole: Bounds | null) {
  const quality = useQuality();
  const details = useDetails();
  const anisotropy = useThree(state => state.gl.capabilities.getMaxAnisotropy());
  const photo = useLoader(PictureLoader, worldFile(tile.file));
  const uniforms = useMemo(() => {
    photo.colorSpace = THREE.SRGBColorSpace;
    photo.anisotropy = Math.min(anisotropy, quality === 'high' ? 16 : 4);
    photo.needsUpdate = true;
    return {
      uPhoto: { value: photo }, uTile: { value: boundsVector(tile) }, uLevel: { value: boundsVector(level) }, uHole: { value: NOWHERE },
      uLake: { value: level.lake }, uCliff: { value: details['cliff-color'] }, uSoil: { value: details['ground-color'] }, uTar: { value: details['asphalt-color'] },
    };
  }, [photo, tile, level, details, anisotropy, quality]);
  // The hole opens only once the finer level is there.
  uniforms.uHole.value = hole ? boundsVector(hole) : NOWHERE;
  const material = useMemo(() => {
    const ground = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
    // A wider level lies a little behind a finer one, until it gets its hole.
    const behind = { runway: 0, near: 2, mid: 5, far: 9 }[level.name] ?? 9;
    Object.assign(ground, { polygonOffset: true, polygonOffsetFactor: behind, polygonOffsetUnits: 4 * behind });
    ground.defines = { ...ground.defines, ...(quality === 'high' ? { FINE_GROUND: '' } : {}) };
    ground.onBeforeCompile = (shader) => {
      addAir(shader);
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 ground;\nvarying vec3 vGround;\nvarying vec3 vLandNormal;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = ground;\nvLandNormal = normal;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGround;\nvarying vec3 vLandNormal;\nuniform sampler2D uPhoto, uLake, uCliff, uSoil, uTar;\nuniform vec4 uTile, uLevel, uHole;')
        .replace('#include <color_fragment>', PHOTO_GROUND);
    };
    return ground;
  }, [uniforms, quality, level.name]);
  useEffect(() => () => material.dispose(), [material]);
  return material;
}

function Tile({ level, index, hole }: { level: LoadedLevel; index: number; hole: Bounds | null }) {
  const material = useTileMaterial(level, level.tiles[index], hole);
  return <mesh geometry={level.geometries[index]} material={material} receiveShadow dispose={null} />;
}

function LevelGround({ name, inner }: { name: string; inner: Bounds & { name: string } | null }) {
  const quality = useQuality();
  const level = useLevel(name, quality);
  const ready = useWorldStatus(state => state.ready);
  const turn = useWorldStatus(state => state.turn);
  // Number of tiles on the screen: first those around the runway, then one more at each turn.
  const order = useMemo(() => level.tiles.map((tile, index) => ({ index, first: isFirst(level, tile) })).sort((a, b) => Number(b.first) - Number(a.first)), [level]);
  const [shown, setShown] = useState(() => order.filter(({ first }) => first).length);
  const complete = shown >= order.length;
  useEffect(() => useWorldStatus.getState().markReady(`${name} first`), [name]);
  useEffect(() => { if (complete) useWorldStatus.getState().markReady(name); }, [complete, name]);
  useEffect(() => {
    if (turn === 0 || complete || turn % 2 !== (name === 'near' ? 1 : 0)) return;
    setShown(count => count + 1);
  }, [turn, complete, name]);
  const hole = inner && ready.includes(inner.name) ? inset(inner, 1.2 * spacingOf(inner, quality)) : null;
  return (
    <>
      {order.slice(0, shown).map(({ index }) => (
        <WorldPart key={level.tiles[index].file} name={level.tiles[index].file}>
          <Suspense fallback={null}><Tile level={level} index={index} hole={hole} /></Suspense>
        </WorldPart>
      ))}
    </>
  );
}

/** Calls up the remaining tiles, one at a time so that the flight does not stutter. */
function FurtherTiles() {
  const started = useWorldStatus(state => state.started);
  useEffect(() => {
    if (!started) return;
    let turns = 0;
    const timer = window.setInterval(() => {
      turns += 1;
      if (turns > 60) window.clearInterval(timer);
      // The take-off comes first.
      else if (turns > 8) useWorldStatus.setState(({ turn }) => ({ turn: turn + 1 }));
    }, 450);
    return () => window.clearInterval(timer);
  }, [started]);
  return null;
}

const inset = ({ n0, n1, e0, e1 }: Bounds, by: number): Bounds => ({ n0: n0 + by, n1: n1 - by, e0: e0 + by, e1: e1 - by });
const FURTHER_FILES = 6; // description, sky and close-up materials

/** The land, from the widest level to the finest. */
export const Terrain = memo(function Terrain() {
  const { levels } = useWorld();
  const quality = useQuality();
  const ordered = useMemo(() => levelsFor(levels, quality), [levels, quality]);
  const complete = useWorldStatus(state => ordered.every(level => state.ready.includes(`${level.name} first`)));
  useEffect(() => {
    useWorldStatus.setState({ expected: FURTHER_FILES + ordered.reduce((sum, level) => sum + 2 + tilesFor(level, quality).filter(tile => isFirst(level, tile)).length, 0) });
  }, [ordered, quality]);
  useEffect(() => { if (complete) useWorldStatus.getState().markReady('land'); }, [complete]);
  return (
    <>
      <FurtherTiles />
      {ordered.map((level, index) => {
        const inner = ordered[index + 1];
        // Where a phone leaves out tiles, the level below stays whole.
        const covered = inner && tilesFor(inner, quality).length === inner.tiles.length ? inner : null;
        return (
          <WorldPart key={level.name} name={level.name}>
            <Suspense fallback={null}><LevelGround name={level.name} inner={covered} /></Suspense>
          </WorldPart>
        );
      })}
    </>
  );
});
