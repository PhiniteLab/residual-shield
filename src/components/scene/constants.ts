import { MISSION_AREA_SIZE_M } from '../../simulation/missionArea';

// Horizontal world-to-scene scale. 1 scene unit ~= 25 m of real world, which
// keeps a full runway/mission segment in view.
export const WORLD_SCALE = 0.04;
// Vertical scale is intentionally separated from horizontal scale. Real chase
// videos preserve aircraft size via camera distance, while altitude opens up
// much faster than the aircraft silhouette. 100 m therefore renders as 6.5
// scene units instead of only 4, avoiding the previous toy-like height ratio.
export const ALTITUDE_VISUAL_SCALE = 0.065;
// Moderate visual gain on the real world transform keeps motion readable while
// still leaving several kilometres of apparent terrain/runway coverage.
export const HORIZONTAL_MOTION_VISUAL_GAIN = 3.0;
// Natural near-ground optic-flow layer. This moves grass-toned mowing/soil
// bands only — no white debug bars — so speed reads faster without looking
// like synthetic indicators sliding under the aircraft.
export const SPEED_DECK_VISUAL_GAIN = 24.0;

export const SPEED_DECK_SPACING_M = 50;
export const SPEED_DECK_RANGE_M = MISSION_AREA_SIZE_M;
// Visual offset so the resized Gripen model rests on the runway (not buried)
// when inertial altitude is zero. Calibrated against the STL bounding box.
export const AIRCRAFT_WHEEL_OFFSET = 0.15;
