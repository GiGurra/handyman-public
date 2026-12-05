// Tunables, from legacy Constants.scala (world units: the old screen was 12 units wide).

const UNIT = 1;
const TRIGGER_POINT_RADIUS = UNIT / 2;

export const C = Object.freeze({
  UNIT,
  MIN_LINE_DISTANCE: 2, // edges longer than this get a midpoint trigger point
  TRIGGER_POINT_RADIUS,
  TRIGGER_POINT_RADIUS_DESKTOP: UNIT / 4,
  SLICE_SNAP_RADIUS: UNIT,
  SNAP_DETECT_EPSILON: UNIT * 1e-3,
  TRIGGER_ATTACHED_EPSILON: TRIGGER_POINT_RADIUS / 10,
  SNAP_MAX_DISTANCE: UNIT,
  SNAP_MAX_ANGLE_DEGREES: 25,
  SLICE_SNAP_MAX_ANGLE: 30,
  SLICE_MIN_SLICE_THROUGH_FACTOR: 0.33,
  PUZZLE_GROW_INSIDE_TEST_PADDING: 0.005 * UNIT,
  COMPLETE_SHRINK: 0.01 * UNIT,
  NON_ZERO_DISTANCE: 0.0001,

  SNAP_ANIMATION_MS: 150,
  SLICE_SPREAD_ANIMATION_MS: 250,
  UNDO_REDO_ANIMATION_MS: 150,
  SLICING_MS_PER_UNIT: 120, // legacy: 300 per unit; snappier here
  SLICE_SPREAD_FACTOR: 0.2,
  RETURN_VISIBLE_FRACTION: 0.25, // dropped with less than this on screen: back to the plank
  RETURN_ANIMATION_MS: 450,
});

// Material paths the level JSON uses, mapped to procedural materials.
export const MATERIALS = Object.freeze({
  'materials/pl_shape_wood.png': 'plank',
  'materials/dirtground.jpg': 'hole',
  'materials/brightCartoonWood1.jpg': 'floor',
});

export const DEFAULT_SHAPE_MATERIAL = Object.freeze({ path: 'materials/pl_shape_wood.png', width: 12, pixelOffset: { x: 4, y: 4 } });
export const DEFAULT_FLOOR_MATERIAL = Object.freeze({ path: 'materials/brightCartoonWood1.jpg', width: 12, pixelOffset: { x: 0, y: 0 } });
export const HOLE_MATERIAL = Object.freeze({ path: 'materials/dirtground.jpg', width: 12, pixelOffset: { x: 4, y: 4 } });

export const materialKind = (m) => MATERIALS[m?.path] ?? 'plank';
