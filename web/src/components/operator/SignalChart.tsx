import { type PointerEvent, useLayoutEffect, useRef, useState } from 'react';
import { type TelemetryPoint } from '../../simulation/contracts/telemetryTypes';
import { type BackendController } from '../../state/simulationStore';
import { sampleAt, type Traces } from './controllerTraces';
import { controllerColor, controllerNumber, controllerOf } from './options';
import { roundTicks, type Signal } from './signals';

const MARGIN = { top: 9, right: 14, bottom: 18, left: 34 };
const TIME_STEP_S = 10;
const DOT_SPACING = 14;

/** Without the minus that rounding leaves before a zero. */
const fixed = (level: number, digits: number) => level.toFixed(digits).replace(/^-(?=[0.]*$)/, '');

type Sample = { time: number; level: number };
type Line = { controller: BackendController; samples: Sample[]; thin?: boolean };

type Props = {
  signal: Signal;
  /** Samples inside the window, oldest first; at least one. */
  points: TelemetryPoint[];
  traces: Traces;
  controller: BackendController;
  /** Flight times at the two ends of the axis. */
  window: [number, number];
  /** The time under the pointer in any chart of the group; the values beside the title belong to it. */
  hovered: number | null;
  onHover: (time: number | null) => void;
};

/** One line for each stretch that a controller flew; a stretch begins where the one before ends. */
function stretches(points: TelemetryPoint[], value: (point: TelemetryPoint) => number, selected: BackendController) {
  const lines: Line[] = [];
  for (const point of points) {
    const controller = controllerOf(point.autopilot) ?? selected;
    const sample = { time: point.time, level: value(point) };
    const line = lines[lines.length - 1];
    if (line?.controller === controller) line.samples.push(sample);
    else lines.push({ controller, samples: line ? [line.samples[line.samples.length - 1], sample] : [sample] });
  }
  return lines;
}

const nearest = (points: TelemetryPoint[], time: number) =>
  points.reduce((near, point) => (Math.abs(point.time - time) < Math.abs(near.time - time) ? point : near));

/** A strip chart of one quantity: measured in the colour of the controller that flew, the reference dashed in magenta. */
export function SignalChart({ signal, points, traces, controller, window: [start, end], hovered, onHover }: Props) {
  const plotRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 300, height: 110 });
  useLayoutEffect(() => {
    const plot = plotRef.current;
    if (!plot) return;
    const observer = new ResizeObserver(() => setSize({ width: plot.clientWidth, height: plot.clientHeight }));
    observer.observe(plot);
    return () => observer.disconnect();
  }, []);

  const { value, reference, unit, digits } = signal;
  const latest = points[points.length - 1];
  const read = hovered === null ? latest : nearest(points, hovered);
  const flying = controllerOf(read.autopilot) ?? controller;

  const lines: Line[] = value
    ? stretches(points, value, controller)
    : (Object.entries(traces) as [BackendController, NonNullable<Traces[BackendController]>][])
      .map(([id, trace]) => ({
        controller: id,
        thin: id !== (controllerOf(latest.autopilot) ?? controller),
        samples: trace.filter(({ time }) => time >= start && time <= end).map(({ time, distance }) => ({ time, level: distance })),
      }))
      .filter(({ samples }) => samples.length > 0)
      .sort((a, b) => Number(b.thin) - Number(a.thin));
  const references: Sample[] = reference ? points.map(point => ({ time: point.time, level: reference(point) ?? NaN })).filter(({ level }) => Number.isFinite(level)) : [];

  const levels = [...lines.flatMap(({ samples }) => samples), ...references].map(({ level }) => level).filter(Number.isFinite);
  const lowest = signal.fromZero ? 0 : Math.min(...levels);
  const highest = Math.max(lowest, ...levels);
  const ticks = levels.length > 0 ? roundTicks(lowest, highest, signal.minSpan) : roundTicks(0, signal.minSpan, signal.minSpan);
  const [low, high] = [Math.min(ticks[0], lowest), Math.max(ticks[ticks.length - 1], highest)];

  const x = (time: number) => MARGIN.left + (time - start) / (end - start) * (size.width - MARGIN.left - MARGIN.right);
  const y = (level: number) => size.height - MARGIN.bottom - (level - low) / (high - low) * (size.height - MARGIN.top - MARGIN.bottom);
  const path = (samples: Sample[]) => samples.map(({ time, level }, index) => `${index === 0 || time - samples[index - 1].time > 1 ? 'M' : 'L'}${x(time).toFixed(1)} ${y(level).toFixed(1)}`).join('');

  // Where lines end together, their numbers stand side by side.
  const dots: { controller: BackendController; x: number; y: number }[] = [];
  for (const { controller: id, samples } of [...lines].reverse()) {
    const last = samples[samples.length - 1];
    const dot = { controller: id, x: x(last.time), y: y(last.level) };
    while (dots.some(other => Math.hypot(other.x - dot.x, other.y - dot.y) < DOT_SPACING)) dot.x -= DOT_SPACING;
    dots.push(dot);
  }

  const levelNow = value ? value(read) : sampleAt(traces[flying], read.time)?.distance;
  const referenceNow = reference?.(read);
  const seconds = Array.from({ length: Math.floor(end / TIME_STEP_S) - Math.ceil(start / TIME_STEP_S) + 1 }, (_, index) => (Math.ceil(start / TIME_STEP_S) + index) * TIME_STEP_S);

  const hover = (event: PointerEvent<SVGSVGElement>) => {
    const left = event.currentTarget.getBoundingClientRect().left;
    onHover(start + (event.clientX - left - MARGIN.left) / (size.width - MARGIN.left - MARGIN.right) * (end - start));
  };

  return (
    <figure className="flex min-h-0 min-w-0 flex-col" aria-label={`${signal.label} over time`}>
      <figcaption className="flex items-baseline justify-between gap-2 whitespace-nowrap text-xs">
        <span>{signal.label}</span>
        <span className="flex items-baseline gap-2.5 tabular-nums">
          {!value && hovered !== null && lines.filter(line => line.controller !== flying).map(({ controller: id }) => {
            const sample = sampleAt(traces[id], read.time);
            return sample && <Reading key={id} color={controllerColor(id)} text={sample.distance.toFixed(digits)} />;
          })}
          {referenceNow !== undefined && <Reading color="var(--color-route)" dashed text={fixed(referenceNow, digits)} />}
          {levelNow !== undefined && <Reading color={controllerColor(flying)} text={`${fixed(levelNow, digits)}${unit === '°' ? '' : ' '}${unit}`} strong />}
        </span>
      </figcaption>
      <div ref={plotRef} className="relative min-h-0 flex-1">
        <svg width={size.width} height={size.height} className="absolute inset-0 block tabular-nums" fontSize={11} fill="var(--color-haze)" aria-hidden onPointerMove={hover} onPointerLeave={() => onHover(null)}>
          <rect width={size.width} height={size.height} fill="transparent" />
          {ticks.map(tick => (
            <g key={tick}>
              <path d={`M${MARGIN.left} ${y(tick)}H${size.width - MARGIN.right}`} stroke="var(--color-seam)" strokeOpacity={tick === 0 ? 1 : 0.5} />
              <text x={MARGIN.left - 6} y={y(tick) + 4} textAnchor="end">{tick}</text>
            </g>
          ))}
          {seconds.map(time => <text key={time} x={x(time)} y={size.height - 3} textAnchor="middle">{time}{time === seconds[0] ? ' s' : ''}</text>)}

          {references.length > 1 && <path d={path(references)} fill="none" stroke="var(--color-route)" strokeWidth={1.75} strokeDasharray="6 4" />}
          {lines.map(line => <path key={`${line.controller}${line.samples[0].time}`} d={path(line.samples)} fill="none" stroke={controllerColor(line.controller)} strokeWidth={line.thin ? 1.25 : 2} strokeLinejoin="round" strokeLinecap="round" />)}

          {hovered !== null && <path d={`M${x(read.time)} ${MARGIN.top}V${size.height - MARGIN.bottom}`} stroke="var(--color-haze)" />}
          {value || hovered !== null
            ? levelNow !== undefined && <circle cx={x(read.time)} cy={y(levelNow)} r={4} fill={controllerColor(flying)} stroke="var(--color-night)" strokeWidth={2} />
            : dots.map(dot => <NumberDot key={dot.controller} {...dot} />)}
        </svg>
      </div>
    </figure>
  );
}

/** The end of a line, named by the number of its controller. */
function NumberDot({ x, y, controller }: { x: number; y: number; controller: BackendController }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r={7} fill={controllerColor(controller)} stroke="var(--color-night)" strokeWidth={2} />
      <text y={3.6} textAnchor="middle" fontSize={10} fontWeight={700} fill="var(--color-night)">{controllerNumber(controller)}</text>
    </g>
  );
}

function Reading({ color, text, dashed = false, strong = false }: { color: string; text: string; dashed?: boolean; strong?: boolean }) {
  return (
    <span className={strong ? 'text-sm' : 'text-haze'}>
      <svg viewBox="0 0 14 4" className="mr-1.5 inline h-1 w-3.5 align-middle" aria-hidden><path d="M1 2h12" stroke={color} strokeWidth={2.5} strokeDasharray={dashed ? '4 3' : undefined} /></svg>
      {text}
    </span>
  );
}
