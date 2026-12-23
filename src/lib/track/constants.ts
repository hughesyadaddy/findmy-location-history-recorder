/** Max horizontal accuracy (m) for segmentation. */
export const MAX_ACCURACY_M = 100;

/** Stop cluster radius (m). */
export const STOP_RADIUS_M = 120;

/** Minimum dwell to emit a stop (s). */
export const STOP_MIN_DURATION_S = 12 * 60;

/** Consecutive points outside stop radius before travel breakout. */
export const TRAVEL_DEBOUNCE_POINTS = 2;

/** A→B→A spike: B must be at least this far from A (m). */
export const SPIKE_OUT_MIN_M = 50;

/** A→B→A spike: C must return within this distance of A (m). */
export const SPIKE_RETURN_MAX_M = 60;

/** A→B→A spike: max elapsed time A→C (s). */
export const SPIKE_WINDOW_S = 20 * 60;

/** Teleport rejection: jump distance (m). */
export const TELEPORT_JUMP_M = 500;

/** Teleport rejection: implied speed (km/h). */
export const TELEPORT_SPEED_KMH = 250;

/** Distance to confirm a teleport as real (next point near new location, m). */
export const TELEPORT_CONFIRM_M = 60;

/** Hotspot cluster radius (m). */
export const HOTSPOT_RADIUS_M = 60;

/** Long gap with no fixes — above 60 min stationary heartbeat (s). */
export const SIGNAL_GAP_S = 75 * 60;

/** Never label Walking when a good-accuracy segment exceeds this (km/h). */
export const WALK_MAX_GOOD_SEGMENT_KMH = 12;

/** Drift pass: path under this counts as a stationary excursion (m). */
export const DRIFT_MAX_PATH_M = 300;
/** Max distance from the place for a slow (>= 300 m path) return trip to still count as drift. */
export const DRIFT_MAX_EXCURSION_M = 500;

/** Drift pass: average speed under this counts as stationary (km/h). */
export const DRIFT_MAX_AVG_SPEED_KMH = 1;

/** Drift pass: a good-accuracy segment faster than this is real movement (km/h). */
export const DRIFT_MAX_GOOD_SEGMENT_KMH = 6;

/** Douglas–Peucker tolerance for trip polylines (m). */
export const TRIP_SIMPLIFY_TOLERANCE_M = 8;

/** Heat intensity range for hotspot bubbles. */
export const HEAT_MIN = 0.15;
export const HEAT_MAX = 1.0;

/** Base bubble radius (px logical) for map/UI consumers. */
export const BUBBLE_RADIUS_BASE = 12;
export const BUBBLE_RADIUS_MAX = 48;