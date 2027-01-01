import { type CSSProperties, type ReactNode, useId, useRef } from 'react';
import { clamp } from '../../simulation/aero/flightVisualizationModel';
import { type TelemetryPoint } from '../../simulation/contracts/telemetryTypes';
import { headingErrorDegrees } from '../../simulation/math/angles';
import { CONTROLLER_OPTIONS } from './options';

// The layout of an airliner's primary flight display, in units of the drawing: airspeed on the left, attitude in the
// middle, altitude on the right, heading below. Magenta marks are the reference, as everywhere in the console.
const TOP = 20;
const BOTTOM = 208;
const MIDDLE = (TOP + BOTTOM) / 2;
const CENTER = 150;
const ATTITUDE = { left: 54, right: 246 };
const PITCH_SCALE = 4.4;
const BANK_RADIUS = 76;
const ROSE = { y: 326, radius: 96 };

const INK = 'var(--color-ice)';
const QUIET = 'var(--color-haze)';
const REFERENCE = 'var(--color-route)';
const OWN = '#ffd34d';
const GLASS = '#0b1228';

const range = (from: number, to: number, step: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, index) => from + index * step);
const moved = (transform: string): CSSProperties => ({ transform });

/** The same angle without the jump at 180 degrees, so that it turns the short way round. */
function useContinuousAngle(degrees: number) {
  const angle = useRef(degrees);
  angle.current += headingErrorDegrees(angle.current, degrees);
  return angle.current;
}

export function PrimaryFlightDisplay({ latest, flag }: { latest?: TelemetryPoint; flag?: string }) {
  const id = useId();
  const pitch = clamp(latest?.pitchAngle ?? 0, -60, 60);
  const bank = useContinuousAngle(latest?.rollAngle ?? 0);
  const heading = useContinuousAngle(latest?.yawAngle ?? 0);
  const targetBank = useContinuousAngle(latest?.targetRoll ?? 0);
  const compass = ((Math.round(latest?.yawAngle ?? 0) % 360) + 360) % 360;
  const bankText = Math.round(latest?.rollAngle ?? 0);
  const controller = CONTROLLER_OPTIONS.find(option => option.controller === latest?.autopilot);
  const throttle = clamp(latest?.throttle ?? 0, 0, 1);
  const spoken = latest
    ? `Airspeed ${latest.airspeed.toFixed(0)} metres per second, altitude ${latest.altitude.toFixed(0)} metres, pitch ${pitch.toFixed(0)}, bank ${bankText}, heading ${compass} degrees`
    : 'no data';

  return (
    <svg viewBox="0 0 300 296" role="img" aria-label={`Primary flight display: ${spoken}`} className="pfd block w-full tabular-nums" fontSize={12} fill={INK}>
      <defs>
        <clipPath id={`${id}a`}><rect x={ATTITUDE.left} y={TOP} width={ATTITUDE.right - ATTITUDE.left} height={BOTTOM - TOP} rx={8} /></clipPath>
        <clipPath id={`${id}h`}><rect x={ATTITUDE.left} y={BOTTOM + 8} width={ATTITUDE.right - ATTITUDE.left} height={80} /></clipPath>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1"><stop offset="0.75" stopColor="#2458a0" /><stop offset="1" stopColor="#5b94cf" /></linearGradient>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#7a5a48" /><stop offset="0.25" stopColor="#4a3732" /></linearGradient>
      </defs>

      <text x={2} y={12} fill={QUIET}>m/s</text>
      <text x={298} y={12} fill={QUIET} textAnchor="end">m</text>
      {controller && (
        <text x={CENTER} y={12} textAnchor="middle"><tspan fill={controller.color}>● </tspan>{controller.label}</text>
      )}

      <g clipPath={`url(#${id}a)`}>
        <g style={moved(`translate(${CENTER}px, ${MIDDLE}px) rotate(${-bank}deg)`)}>
          <g style={moved(`translateY(${pitch * PITCH_SCALE}px)`)}>
            <rect x={-260} y={-520} width={520} height={520} fill={`url(#${id}s)`} />
            <rect x={-260} y={0} width={520} height={520} fill={`url(#${id}g)`} />
            <path d="M-260 0H260" stroke={INK} strokeWidth={1.5} />
            {range(-60, 60, 5).filter(mark => mark !== 0 && Math.abs(mark - pitch) < 18).map((mark) => {
              const half = mark % 10 === 0 ? 27 : 12;
              return (
                <g key={mark} transform={`translate(0 ${-mark * PITCH_SCALE})`}>
                  <path d={`M${-half} 0H${half}`} stroke={INK} strokeWidth={1.2} />
                  {mark % 10 === 0 && [-half - 5, half + 5].map(x => <text key={x} x={x} y={4} fontSize={11} textAnchor={x < 0 ? 'end' : 'start'}>{Math.abs(mark)}</text>)}
                </g>
              );
            })}
          </g>
        </g>

        {/* The reference attitude: on the yellow wings when the aircraft does what is asked of it. */}
        {latest?.targetPitch !== undefined && (
          <g style={moved(`translate(${CENTER}px, ${MIDDLE}px) rotate(${targetBank - bank}deg) translateY(${clamp((pitch - latest.targetPitch) * PITCH_SCALE, -80, 80)}px)`)}>
            <path d="M-50 0H-14M14 0H50" stroke={GLASS} strokeWidth={4.5} strokeLinecap="round" />
            <path d="M-50 0H-14M14 0H50" stroke={REFERENCE} strokeWidth={2.5} strokeLinecap="round" />
          </g>
        )}

        <g transform={`translate(${CENTER} ${MIDDLE})`} fill="none" stroke={INK} strokeWidth={1.2}>
          {[-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60].map(mark => (
            <path key={mark} d={`M0 ${-BANK_RADIUS}v${mark % 30 === 0 ? -10 : -6}`} transform={`rotate(${mark})`} />
          ))}
          <path d={`M0 ${-BANK_RADIUS + 1}l-5 9h10z`} fill={OWN} stroke="none" style={moved(`rotate(${-clamp(headingErrorDegrees(0, bank), -66, 66)}deg)`)} />
        </g>

        <g transform={`translate(${CENTER} ${MIDDLE})`} strokeLinejoin="round" strokeLinecap="round" fill="none">
          <path d="M-62 0H-34V7M62 0H34V7M-3 0H3" stroke={GLASS} strokeWidth={6.5} />
          <path d="M-62 0H-34V7M62 0H34V7M-3 0H3" stroke={OWN} strokeWidth={3.2} />
        </g>
        {flag && (
          <g>
            <rect x={CENTER - 48} y={BOTTOM - 34} width={96} height={22} rx={5} fill={GLASS} stroke="var(--color-alert)" />
            <text x={CENTER} y={BOTTOM - 19} textAnchor="middle" fill="var(--color-alert)" fontSize={13}>{flag}</text>
          </g>
        )}
      </g>

      <Tape side="left" value={latest?.airspeed ?? 0} target={latest?.targetAirspeed} scale={3.4} tick={5} label={10} clip={`${id}l`} />
      <Tape side="right" value={latest?.altitude ?? 0} target={latest?.targetAltitude} scale={1.7} tick={10} label={20} clip={`${id}r`} />

      <g clipPath={`url(#${id}h)`}>
        <circle cx={CENTER} cy={ROSE.y} r={ROSE.radius} fill={GLASS} />
        <g style={moved(`translate(${CENTER}px, ${ROSE.y}px) rotate(${-heading}deg)`)}>
          {range(0, 350, 10).map((mark) => {
            const cardinal = mark % 90 === 0;
            return (
              <g key={mark} transform={`rotate(${mark})`}>
                <path d={`M0 ${-ROSE.radius}v${mark % 30 === 0 ? 9 : 5}`} stroke={QUIET} strokeWidth={1.2} />
                {mark % 30 === 0 && <text y={-ROSE.radius + 22} textAnchor="middle" fontSize={cardinal ? 14 : 11} fill={cardinal ? INK : QUIET}>{cardinal ? 'NESW'[mark / 90] : mark}</text>}
              </g>
            );
          })}
          {latest?.targetHeading !== undefined && (
            <path d={`M-6 ${-ROSE.radius - 1}h12v7h-3l-3-4-3 4h-3z`} fill={REFERENCE} transform={`rotate(${latest.targetHeading})`} />
          )}
        </g>
      </g>
      <ValueBox x={CENTER - 21} y={BOTTOM + 4} width={42} height={19}>{String(compass).padStart(3, '0')}°</ValueBox>

      <g>
        <text x={0} y={250} fill={QUIET} fontSize={11}>Throttle</text>
        <text x={0} y={267} fontSize={14}>{Math.round(throttle * 100)} %</text>
        <rect x={0} y={274} width={44} height={4} rx={2} fill="var(--color-seam)" />
        <rect x={0} y={274} width={44 * throttle} height={4} rx={2} fill={INK} />
        <text x={300} y={250} fill={QUIET} fontSize={11} textAnchor="end">Bank</text>
        <text x={300} y={267} fontSize={14} textAnchor="end">{Math.abs(bankText)}°{bankText > 0 ? ' R' : bankText < 0 ? ' L' : ''}</text>
      </g>
    </svg>
  );
}

/** A scale that moves behind a fixed box with the value. Out of sight, the reference waits at the edge. */
function Tape({ side, value, target, scale, tick, label, clip }: { side: 'left' | 'right'; value: number; target?: number; scale: number; tick: number; label: number; clip: string }) {
  const left = side === 'left';
  const x = left ? 0 : 254;
  const reach = (BOTTOM - TOP) / 2;
  const inner = left ? 46 : 0;
  const inward = left ? -1 : 1;
  const first = Math.max(0, Math.floor((value - reach / scale) / tick - 1) * tick);
  const last = Math.ceil((value + reach / scale) / tick + 1) * tick;
  return (
    <g transform={`translate(${x} ${MIDDLE})`}>
      <clipPath id={clip}><rect x={0} y={-reach} width={46} height={2 * reach} rx={6} /></clipPath>
      <rect y={-reach} width={46} height={2 * reach} rx={6} fill={GLASS} />
      <g clipPath={`url(#${clip})`}>
        <g style={moved(`translateY(${value * scale}px)`)}>
          {range(first, last, tick).map(mark => (
            <g key={mark} transform={`translate(0 ${-mark * scale})`}>
              <path d={`M${inner} 0h${inward * (mark % label === 0 ? 8 : 5)}`} stroke={QUIET} strokeWidth={1.2} />
              {mark % label === 0 && <text x={left ? 33 : 13} y={4} textAnchor={left ? 'end' : 'start'}>{mark}</text>}
            </g>
          ))}
        </g>
      </g>
      <ValueBox x={left ? -1 : 3} y={-12} width={44} height={24}>{value.toFixed(0)}</ValueBox>
      {target !== undefined && (
        <path
          d={left ? 'M46 0l-8-6v12z' : 'M0 0l8-6v12z'}
          fill={REFERENCE}
          stroke={GLASS}
          style={moved(`translateY(${clamp((value - target) * scale, -reach + 6, reach - 6)}px)`)}
        />
      )}
    </g>
  );
}

function ValueBox({ x, y, width, height, children }: { x: number; y: number; width: number; height: number; children: ReactNode }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect width={width} height={height} rx={4} fill={GLASS} stroke={QUIET} />
      <text x={width / 2} y={height / 2 + 5.5} textAnchor="middle" fontSize={15} fontWeight={700}>{children}</text>
    </g>
  );
}
