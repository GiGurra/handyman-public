// Level JSON <-> model, the legacy format unchanged (storage/SerializationMappings.scala).

import { Polygon } from './polygon.js';
import { Shape } from './shape.js';
import { Level } from './level.js';

export function shapeFromJSON(s) {
  const pt = (p) => ({ x: p.x, y: p.y });
  const wee = new Polygon(s.untransformedTriggerPoints.map(pt), s.clockwise, s.untransformedTpArea);
  const woe = new Polygon(s.untransformedVertices.map(pt), s.clockwise, s.untransformedVertArea);
  if (s.transform.length !== 16) throw new Error('transform must have 16 elements');
  return new Shape(wee, woe, s.transform.slice(), s.material, s.id);
}

export function shapeToJSON(s) {
  return {
    untransformedTriggerPoints: s.wee.edge.map((p) => ({ x: p.x, y: p.y })),
    untransformedVertices: s.woe.edge.map((p) => ({ x: p.x, y: p.y })),
    clockwise: s.woe.clockwise,
    untransformedTpArea: s.wee.area,
    untransformedVertArea: s.woe.area,
    transform: s.transform.slice(),
    id: s.id,
    material: s.material,
  };
}

export function levelFromJSON(id, json) {
  return new Level(id, json.shapes.map(shapeFromJSON), json.puzzle.map(shapeFromJSON), json.floorMaterial);
}

export function levelToJSON(level) {
  return {
    shapes: level.originalShapes.map(shapeToJSON),
    puzzle: level.puzzleSource.map(shapeToJSON),
    floorMaterial: level.floorMaterial,
  };
}
