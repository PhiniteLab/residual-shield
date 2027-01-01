import { type TelemetryPoint } from '../../simulation/contracts/telemetryTypes';
import { headingErrorDegrees } from '../../simulation/math/angles';

/** One measured quantity over time, with its reference where there is one. */
export type Signal = {
  label: string;
  unit: string;
  digits: number;
  /** Without it the chart shows the distance to the route, which is kept for every controller. */
  value?: (point: TelemetryPoint) => number;
  reference?: (point: TelemetryPoint) => number | undefined;
  /** The axis never shows less than this, so that noise does not look like an event. */
  minSpan: number;
  /** A size without sign: the axis begins at zero. */
  fromZero?: boolean;
};

const absolute = (value?: number) => Math.abs(value ?? 0);

/** Every chart has one unit; the four of a group share their time axis. */
export const SIGNAL_GROUPS: { label: string; signals: Signal[] }[] = [
  {
    label: 'Tracking',
    signals: [
      { label: 'Distance to route', unit: 'm', digits: 1, minSpan: 5, fromZero: true },
      { label: 'Altitude', unit: 'm', digits: 0, value: point => point.altitude, reference: point => point.targetAltitude, minSpan: 20 },
      { label: 'Airspeed', unit: 'm/s', digits: 1, value: point => point.airspeed, reference: point => point.targetAirspeed, minSpan: 10 },
      { label: 'Bank', unit: '°', digits: 1, value: point => point.rollAngle, reference: point => point.targetRoll, minSpan: 20 },
    ],
  },
  {
    label: 'Attitude, power',
    signals: [
      { label: 'Pitch', unit: '°', digits: 1, value: point => point.pitchAngle, reference: point => point.targetPitch, minSpan: 10 },
      { label: 'Angle of attack', unit: '°', digits: 1, value: point => point.angleOfAttack, minSpan: 10 },
      { label: 'Sideslip', unit: '°', digits: 1, value: point => point.sideslipAngle, minSpan: 10 },
      { label: 'Throttle', unit: '%', digits: 0, value: point => point.throttle * 100, minSpan: 100, fromZero: true },
    ],
  },
  {
    label: 'Errors, load',
    signals: [
      { label: 'Altitude error', unit: 'm', digits: 1, value: point => absolute(point.altitudeError), minSpan: 5, fromZero: true },
      { label: 'Airspeed error', unit: 'm/s', digits: 1, value: point => absolute(point.airspeedError), minSpan: 5, fromZero: true },
      { label: 'Heading error', unit: '°', digits: 1, value: point => absolute(headingErrorDegrees(point.yawAngle, point.targetHeading ?? point.yawAngle)), minSpan: 10, fromZero: true },
      { label: 'Load factor', unit: 'g', digits: 2, value: point => point.loadFactorNz, minSpan: 1 },
    ],
  },
];

/** Round axis marks around the values, 1, 2, 2.5 or 5 times a power of ten apart. A value may pass the last mark by a little. */
export function roundTicks(low: number, high: number, minSpan: number): number[] {
  const center = (low + high) / 2;
  const half = Math.max(high - low, minSpan) / 2;
  const [from, to] = high - low >= minSpan ? [low, high] : low >= 0 && center - half < 0 ? [0, minSpan] : [center - half, center + half];
  const rough = (to - from) / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map(factor => factor * power).find(candidate => candidate >= rough * 0.999) ?? 10 * power;
  const first = Math.floor(from / step + 0.1);
  const last = Math.ceil(to / step - 0.1);
  return Array.from({ length: last - first + 1 }, (_, index) => Number(((first + index) * step).toPrecision(12)));
}
