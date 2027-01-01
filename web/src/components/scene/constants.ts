/** Scene units per metre, the same in all three directions. */
export const METRES_TO_SCENE = 0.12;
/** The aircraft model is built in metres and drawn larger than the land, or it would be a dot from the chase camera. */
export const AIRCRAFT_SCENE_SCALE = 1.15;
/** Height of the model's origin above the ground at zero altitude, in scene units. */
export const AIRCRAFT_GROUND_CLEARANCE = 0.16;

/** Direction and height of the sun in degrees; the height is that of the sky picture. */
export const SUN_AZIMUTH_DEG = -128;
export const SUN_ELEVATION_DEG = 47.9;

/** The route is magenta, as on the navigation displays of real aircraft; keep in step with `styles/global.css`. */
export const ROUTE_COLOR = '#ff5fb7';
