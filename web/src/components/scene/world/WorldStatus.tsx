import { useFrame, useThree } from '@react-three/fiber';
import { Component, type ReactNode, useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useQuality } from '../quality';
import { useWorldStatus } from './files';

const LONGEST_WAIT_S = 20;

/** Keeps the scene going without a part whose files did not load. */
export class WorldPart extends Component<{ name: string; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override componentDidCatch(error: unknown) {
    console.warn(`Surroundings without "${this.props.name}":`, error);
    useWorldStatus.setState({ note: 'Part of the scenery did not load.' });
    useWorldStatus.getState().markReady(`${this.props.name} first`);
    useWorldStatus.getState().markReady(this.props.name);
  }
  override render() { return this.state.failed ? null : this.props.children; }
}

/** Starts the flight once the whole picture has been drawn, and after a while in any case. */
export function FlightStart() {
  const renderer = useThree(state => state.gl);
  const quality = useQuality();
  const scene = useThree(state => state.scene);
  const camera = useThree(state => state.camera);
  const complete = useWorldStatus(state => state.ready.includes('land') && state.ready.includes('sky'));
  const compiled = useWorldStatus(state => state.compiled);
  const waited = useRef(0);
  const drawn = useRef({ quick: 0, time: 0 });
  useEffect(() => {
    if (!complete) return;
    let current = true;
    const go = () => { if (current) useWorldStatus.setState({ compiled: true }); };
    // Shaders are prepared beside the running page where the browser can do that, for the target that they will draw to.
    const target = quality === 'high' ? new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }) : null;
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    const prepared = renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(before);
    prepared.then(go, go);
    return () => { current = false; target?.dispose(); };
  }, [complete, quality, renderer, scene, camera]);
  // Animation frames pause in a hidden tab, so the flight begins when someone can see it.
  useFrame((_, delta) => {
    if (useWorldStatus.getState().started) return;
    waited.current += Math.min(delta, 1);
    if (compiled) {
      if (quality !== 'high') renderer.render(scene, camera);
      // The first pictures still fill the memory of the graphics chip; the take-off should not stutter.
      drawn.current = { quick: delta < 0.07 ? drawn.current.quick + 1 : 0, time: drawn.current.time + delta };
    }
    if (drawn.current.quick >= 4 || drawn.current.time > 3) useWorldStatus.setState({ started: true });
    else if (waited.current > LONGEST_WAIT_S) useWorldStatus.setState({ started: true, note: 'The scenery is still loading.' });
    // A positive number takes over the drawing: nothing is drawn before the shaders are ready.
  }, 1);
  return null;
}

/** Covers the page until the flight can begin on a visible runway. */
export function WorldLoading() {
  const { started, read, expected } = useWorldStatus();
  const progress = expected > 0 ? Math.min(read / expected, 1) : 0;
  return (
    <div role="status" aria-label={started ? undefined : 'Loading the scenery'} className={`pointer-events-none fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-night transition-opacity duration-1000 ${started ? 'opacity-0' : ''}`}>
      {!started && (
        <>
          <svg viewBox="0 0 32 20" className="w-16" aria-hidden><path d="M16 1 30 14 27 15 16 11 5 15 2 14Z" fill="var(--color-ice)" /></svg>
          <div className="text-sm text-haze">{progress < 1 ? 'Loading Page, Arizona' : 'Preparing the view'}</div>
          <div className="h-0.5 w-40 overflow-hidden rounded-full bg-dusk"><div className="h-full rounded-full bg-ice transition-[width]" style={{ width: `${progress * 100}%` }} /></div>
        </>
      )}
    </div>
  );
}

export function WorldCredit() {
  const credit = useWorldStatus(state => state.credit);
  const note = useWorldStatus(state => state.note);
  const started = useWorldStatus(state => state.started);
  if (!started) return null;
  return <div className="pointer-events-none absolute bottom-0.5 right-2 z-10 text-[0.625rem] text-ice/75 [text-shadow:0_0_3px_rgb(0_0_0/0.8)]">{[note, credit].filter(Boolean).join('  ')}</div>;
}
