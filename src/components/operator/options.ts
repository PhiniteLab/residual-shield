import { BackendController, BackendEffectMode, BackendTrajectoryProfile } from '../../state/simulationStore';

export const EFFECT_OPTIONS: { mode: BackendEffectMode; label: string; description: string }[] = [
  { mode: 'calm', label: 'Calm', description: 'No wind, no turbulence' },
  { mode: 'headwind', label: 'Headwind', description: 'Nose wind, higher relative Va' },
  { mode: 'tailwind', label: 'Tailwind', description: 'Tail wind, lower relative Va' },
  { mode: 'crosswind', label: 'Crosswind', description: 'Lateral steady wind' },
  { mode: 'turbulence', label: 'Turbulence', description: 'Random vertical gusts' },
  { mode: 'gust', label: 'Gust', description: 'Step-like body vertical gust' },
];

export const CONTROLLER_OPTIONS: { controller: BackendController; label: string; description: string }[] = [
  { controller: 'fixed_matlab_autopilot', label: 'Fixed autopilot', description: 'No residual supervisor' },
  { controller: 'online_q_learning', label: 'Q-learning', description: 'Tabular residual' },
  { controller: 'sharq_hjb', label: 'SHARQ-HJB', description: 'HJB-shielded residual' },
];

export const TRAJECTORY_OPTIONS: { profile: BackendTrajectoryProfile; label: string; description: string }[] = [
  { profile: 'fight_mode', label: 'Fight Mode', description: 'Cinematic dogfight reference with high-energy S-turns, climbs and visual inverted rolls' },
  // The one button for the compact circle: the backend flies the same mission under its other profile names.
  { profile: 'runway_takeoff_accel_200', label: '200m Circle', description: 'Climb to 200 m, 200 m straight, then a 200 m circle' },
];
