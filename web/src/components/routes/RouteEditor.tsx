import { type KeyboardEvent, type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { clamp } from '../../simulation/aero/flightVisualizationModel';
import { type DrawnRoute, useSimulationStore } from '../../state/simulationStore';
import { loadDrawing, saveDrawing } from './drawing';
import { LIMITS, RUNWAY_LENGTH_M } from './geometry';

type Place = [number, number];
type Aerial = { image: string; north: [number, number]; east: [number, number] };

const [SOUTH, NORTH] = LIMITS.north;
const [WEST, EAST] = LIMITS.east;
const [FEWEST, MOST] = LIMITS.points;
const GRID_M = 500;
const STEP_M = 50;
const DRAG_FROM_PX = 4;

const onMap = (north: number, east: number): Place => [Math.round(clamp(north, SOUTH, NORTH)), Math.round(clamp(east, WEST, EAST))];
const multiples = (low: number, high: number) => Array.from({ length: Math.floor(high / GRID_M) - Math.ceil(low / GRID_M) + 1 }, (_, index) => (Math.ceil(low / GRID_M) + index) * GRID_M);

/** The aerial photo of the land, if this installation has one: `world/aerial.json` names it and the metres of its edges. */
function useAerial() {
  const [aerial, setAerial] = useState<Aerial | null>(null);
  useEffect(() => {
    let current = true;
    fetch(`${import.meta.env.BASE_URL}world/aerial.json`)
      .then(response => (response.ok ? response.json() : null))
      .then((found: Aerial | null) => { if (current && found?.image && found.north?.length === 2 && found.east?.length === 2) setAerial(found); })
      .catch(() => undefined);
    return () => { current = false; };
  }, []);
  return aerial;
}

function advice({ points }: DrawnRoute) {
  const missing = FEWEST - points.length;
  if (points.length === 0) return 'Click the map to set the first point. The runway is the white line.';
  if (missing > 0) return `${missing} more ${missing === 1 ? 'point' : 'points'} and the route can be flown.`;
  if (points.length === MOST) return `${MOST} points are the most a route can have. Remove one to add another.`;
  return 'Click the map for another point, or the line to put one in between. Drag a point to move it.';
}

/** A map to draw a route on. The drawing stays in this browser. */
export function RouteEditor({ onBack, onFly }: { onBack: () => void; onFly: () => void }) {
  const [drawing, setDrawing] = useState(loadDrawing);
  const [selected, setSelected] = useState<number | null>(null);
  const flyDrawnRoute = useSimulationStore(state => state.flyDrawnRoute);
  const aerial = useAerial();
  const { points, height } = drawing;
  useEffect(() => saveDrawing(drawing), [drawing]);

  const svgRef = useRef<SVGSVGElement>(null);
  // Metres per pixel, so that points and letters keep their size on every screen.
  const [unit, setUnit] = useState(8);
  useLayoutEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const observer = new ResizeObserver(() => setUnit((EAST - WEST) / Math.max(svg.clientWidth, 1)));
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);

  const placeOf = (event: PointerEvent<SVGElement>): Place => {
    const box = svgRef.current!.getBoundingClientRect();
    return onMap(NORTH - (event.clientY - box.top) / box.height * (NORTH - SOUTH), WEST + (event.clientX - box.left) / box.width * (EAST - WEST));
  };
  const insert = (place: Place, index = points.length) => {
    if (points.length >= MOST) return;
    setDrawing({ ...drawing, points: [...points.slice(0, index), place, ...points.slice(index)] });
    setSelected(index);
  };
  const move = (index: number, place: Place) => setDrawing(current => ({ ...current, points: current.points.map((point, order) => (order === index ? place : point)) }));
  const remove = (index: number) => {
    setDrawing({ ...drawing, points: points.filter((_, place) => place !== index) });
    setSelected(null);
  };

  // Every press holds a point, also one that it has just added; it follows the pointer once that has clearly moved.
  const dragRef = useRef<{ index: number; x: number; y: number; moved: boolean } | null>(null);
  const press = (event: PointerEvent<SVGElement>, index: number) => {
    event.stopPropagation();
    svgRef.current?.setPointerCapture(event.pointerId);
    dragRef.current = { index, x: event.clientX, y: event.clientY, moved: false };
    setSelected(index);
  };
  const drag = (event: PointerEvent<SVGElement>) => {
    const held = dragRef.current;
    if (!held) return;
    held.moved ||= Math.hypot(event.clientX - held.x, event.clientY - held.y) > DRAG_FROM_PX;
    if (held.moved) move(held.index, placeOf(event));
  };
  const onPointKey = (event: KeyboardEvent, index: number) => {
    const steps: Record<string, Place> = { ArrowUp: [STEP_M, 0], ArrowDown: [-STEP_M, 0], ArrowRight: [0, STEP_M], ArrowLeft: [0, -STEP_M] };
    const step = steps[event.key];
    if (step) move(index, onMap(points[index][0] + step[0], points[index][1] + step[1]));
    else if (event.key === 'Delete' || event.key === 'Backspace') remove(index);
    else return;
    event.preventDefault();
  };

  const at = ([north, east]: Place) => `${east} ${-north}`;
  const length = points.reduce((sum, point, index) => {
    const next = points[(index + 1) % points.length];
    return sum + Math.hypot(next[0] - point[0], next[1] - point[1]);
  }, 0);
  const last = points[points.length - 1];

  return (
    <div className="grid gap-4 p-4 sm:p-5 md:grid-cols-[auto_15rem]">
      <svg
        ref={svgRef}
        viewBox={`${WEST} ${-NORTH} ${EAST - WEST} ${NORTH - SOUTH}`}
        className="route-map cursor-crosshair select-none rounded-lg bg-[#16233f]"
        role="group"
        aria-label="Map of the area, north up"
        fontSize={11 * unit}
        onPointerDown={(event) => {
          if (event.button !== 0 || points.length >= MOST) return;
          insert(placeOf(event));
          press(event, points.length);
        }}
        onPointerMove={drag}
        onPointerUp={() => { dragRef.current = null; }}
        onPointerCancel={() => { dragRef.current = null; }}
      >
        {aerial && (
          <image
            href={`${import.meta.env.BASE_URL}world/${aerial.image}`}
            x={aerial.east[0]} y={-aerial.north[1]} width={aerial.east[1] - aerial.east[0]} height={aerial.north[1] - aerial.north[0]}
            preserveAspectRatio="none" opacity={0.7}
          />
        )}
        <g stroke="var(--color-ice)" strokeOpacity={aerial ? 0.3 : 0.14} strokeWidth={unit}>
          {multiples(SOUTH, NORTH).map(north => <path key={`n${north}`} d={`M${WEST} ${-north}H${EAST}`} />)}
          {multiples(WEST, EAST).map(east => <path key={`e${east}`} d={`M${east} ${-NORTH}V${-SOUTH}`} />)}
        </g>
        <g fill="var(--color-ice)" stroke="var(--color-night)" strokeWidth={3 * unit} paintOrder="stroke" strokeLinejoin="round">
          {[1000, 2000, 3000].map(north => <text key={north} x={WEST + 6 * unit} y={-north - 4 * unit}>{north / 1000} km</text>)}
          <path d={`M${EAST - 16 * unit} ${-NORTH + 30 * unit}v${-18 * unit}m${-5 * unit} ${6 * unit}l${5 * unit} ${-6 * unit}l${5 * unit} ${6 * unit}`} fill="none" stroke="var(--color-ice)" strokeWidth={1.5 * unit} />
          <text x={EAST - 16 * unit} y={-NORTH + 44 * unit} textAnchor="middle">N</text>
          {aerial && <text x={EAST - 6 * unit} y={-SOUTH - 6 * unit} textAnchor="end" fontSize={10 * unit}>Imagery: USGS</text>}
        </g>
        <path d={`M0 0V${-RUNWAY_LENGTH_M}`} stroke="var(--color-night)" strokeWidth={Math.max(50, 5 * unit) + 4 * unit} />
        <path d={`M0 0V${-RUNWAY_LENGTH_M}`} stroke="var(--color-ice)" strokeWidth={Math.max(50, 5 * unit)} />

        {/* A dark edge keeps the route readable on the red land of the photo. */}
        {points.length > 1 && <path d={`M${points.map(at).join('L')}${points.length > 2 ? 'Z' : ''}`} fill="none" stroke="var(--color-night)" strokeOpacity={0.75} strokeWidth={6 * unit} strokeLinejoin="round" />}

        {points.length > 2 && <path d={`M${at(last)}L${at(points[0])}`} stroke="var(--color-route)" strokeWidth={1.5 * unit} strokeDasharray={`${3 * unit} ${5 * unit}`} />}
        {points.slice(1).map((point, index) => (
          <g key={index}>
            <path d={`M${at(points[index])}L${at(point)}`} stroke="var(--color-route)" strokeWidth={2.5 * unit} strokeLinecap="round" />
            <path
              d={`M${at(points[index])}L${at(point)}`}
              stroke="transparent"
              strokeWidth={14 * unit}
              className="cursor-copy"
              onPointerDown={(event) => {
                if (points.length < MOST) insert(placeOf(event), index + 1);
                press(event, index + (points.length < MOST ? 1 : 0));
              }}
            />
          </g>
        ))}
        {points.map((point, index) => (
          <g
            key={index}
            transform={`translate(${at(point)}) scale(${unit})`}
            tabIndex={0}
            role="button"
            aria-label={`Point ${index + 1}: ${point[0]} m north, ${point[1]} m east`}
            className="route-point cursor-move"
            onPointerDown={event => press(event, index)}
            onFocus={() => setSelected(index)}
            onKeyDown={event => onPointKey(event, index)}
          >
            <circle r={18} fill="transparent" />
            <circle r={9} fill={selected === index ? 'var(--color-ice)' : 'var(--color-route)'} stroke="var(--color-night)" strokeWidth={2} />
            <text y={4} textAnchor="middle" fontSize={11} fontWeight={700} fill="var(--color-night)">{index + 1}</text>
          </g>
        ))}
      </svg>

      <div className="flex min-w-0 flex-col gap-4">
        <div>
          <h2 className="text-lg font-bold leading-tight">Draw your own route</h2>
          <p role="status" className={`mt-2 min-h-[3.75rem] text-[0.8125rem] leading-relaxed ${points.length === MOST ? 'text-alert' : 'text-haze'}`}>{advice(drawing)}</p>
        </div>
        <div>
          <label htmlFor="route-height" className="flex items-baseline justify-between text-[0.8125rem]">Height <span className="text-base tabular-nums">{height} m</span></label>
          <input
            id="route-height" type="range" min={LIMITS.height[0]} max={LIMITS.height[1]} step={10} value={height} className="mt-1 w-full"
            onChange={event => setDrawing({ ...drawing, height: Number(event.target.value) })}
          />
          <div className="flex justify-between text-xs text-haze"><span>{LIMITS.height[0]} m</span><span>{LIMITS.height[1]} m</span></div>
        </div>
        <dl className="flex gap-6 text-[0.8125rem]">
          <div><dt className="text-xs text-haze">Points</dt><dd className="tabular-nums">{points.length} of {MOST}</dd></div>
          <div><dt className="text-xs text-haze">Once around</dt><dd className="tabular-nums">{(length / 1000).toFixed(1)} km</dd></div>
        </dl>
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" className="button" disabled={points.length >= MOST} onClick={() => insert(last ? onMap(last[0] + 300, last[1]) : [2000, 0])}>Add point</button>
          <button type="button" className="button" disabled={selected === null || !points[selected]} onClick={() => { if (selected !== null) remove(selected); }}>Remove point</button>
          <button type="button" className="button col-span-2" disabled={points.length === 0} onClick={() => { setDrawing({ ...drawing, points: [] }); setSelected(null); }}>Clear the map</button>
        </div>
        <div className="mt-auto grid grid-cols-2 gap-1.5">
          <button type="button" className="button" onClick={onBack}>All routes</button>
          <button type="button" className="button button-go" disabled={points.length < FEWEST} onClick={() => { flyDrawnRoute(drawing); onFly(); }}>Fly it</button>
        </div>
      </div>
    </div>
  );
}
