import { BackendController, BackendEffectMode, BackendTrajectoryProfile } from '../../state/simulationStore';

/**
 * `blowsToward` is the compass direction in which a steady wind moves the air. Speeds and directions are those of the
 * presets in `simulation/backend/commands.ts`.
 */
export const EFFECT_OPTIONS: { mode: BackendEffectMode; label: string; description: string; blowsToward?: number }[] = [
  { mode: 'calm', label: 'Calm', description: 'no wind' },
  { mode: 'headwind', label: 'Headwind', description: '4 m/s from N', blowsToward: 180 },
  { mode: 'tailwind', label: 'Tailwind', description: '2 m/s from S', blowsToward: 0 },
  { mode: 'crosswind', label: 'Crosswind', description: '4 m/s from W', blowsToward: 90 },
  { mode: 'turbulence', label: 'Turbulence', description: 'random gusts' },
  { mode: 'gust', label: 'Gust', description: '0.2 m/s upward' },
];

/** `color` marks the flown path of a controller, in the scene, on the map, in the charts and on its button. */
export const CONTROLLER_OPTIONS: { controller: BackendController; label: string; description: string; color: string }[] = [
  { controller: 'fixed_matlab_autopilot', label: 'Fixed autopilot', description: 'The autopilot alone', color: '#8fe6ff' },
  { controller: 'online_q_learning', label: 'Q-learning', description: 'Adds learned corrections', color: '#ffcf4a' },
  { controller: 'sharq_hjb', label: 'SHARQ-HJB', description: 'HJB-shielded corrections', color: '#54e08a' },
];

/** What the aircraft can fly; the older profile names that the backend also knows fly the classic circle. */
export const TRAJECTORY_OPTIONS: { profile: BackendTrajectoryProfile; label: string; description: string }[] = [
  { profile: 'runway_takeoff_accel_200', label: 'Classic circle', description: 'Climb, straight leg, then a circle 200 m across' },
  { profile: 'route_circle', label: 'Circle', description: 'One steady turn' },
  { profile: 'route_figure_eight', label: 'Figure eight', description: 'Left and right turns in one loop' },
  { profile: 'route_racetrack', label: 'Racetrack', description: 'Two straights, two half circles' },
  { profile: 'route_square', label: 'Square', description: 'Four straights, four corners' },
  { profile: 'route_survey', label: 'Survey lines', description: 'Parallel lines, as for mapping' },
  { profile: 'route_spiral', label: 'Spiral', description: 'Circles that climb from 150 to 300 m' },
  { profile: 'fight_mode', label: 'Fight mode', description: 'Fast S-turns and climbs; the rolls are for show' },
  { profile: 'route_custom', label: 'Draw your own', description: 'Your points on the map' },
];

/** Colour of the path that a controller flies. */
export const controllerColor = (controller: BackendController) => CONTROLLER_OPTIONS.find(option => option.controller === controller)?.color ?? '#8fe6ff';

/** The number of a controller: its key on the keyboard, and its name where only a digit fits. */
export const controllerNumber = (controller: BackendController) => CONTROLLER_OPTIONS.findIndex(option => option.controller === controller) + 1;

/** The controller that flew a telemetry point, if the simulator named a known one. */
export const controllerOf = (autopilot?: string) => CONTROLLER_OPTIONS.find(option => option.controller === autopilot)?.controller;
