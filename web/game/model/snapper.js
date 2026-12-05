// Snapping, from legacy model/Snapper.scala: a released piece whose trigger point is
// within SNAP_MAX_DISTANCE of a hole corner jumps onto it, then may rotate (up to
// SNAP_MAX_ANGLE_DEGREES around that point) to lie flat against a hole edge.

import { C } from './constants.js';
import {
  sub, distance, lineAngle, normPm180, lineCircleIntersect, pointWithinLine, pointsOnLine,
  shortestDistanceToLine, rotationAround, apply,
} from './geom.js';

/** snap: {sourceShape, sourcePoint, targetPoint, rotation: {pos, angle, absAngle}|null, targetShape} */
export class Snapper {
  constructor(level) { this.level = level; }

  findSnap(shapeId) {
    const shape = this.level.get(shapeId);
    if (!shape) return null;
    const candidates = [this.level.puzzleMerged];
    // The nearest dot-to-corner pairs (the legacy rule took only the nearest). Of those
    // that land the piece inside the hole, the smallest change wins (distance, plus a turn
    // costing a unit per 50 degrees, plus a little for lying over another piece). So a piece
    // turned just right but a little off its place no longer snaps to a neighbouring
    // corner and gets turned away again.
    const pairs = this.translationSnaps(shape, candidates).slice(0, 6);
    if (!pairs.length) return null;
    // If nothing lands inside, the nearest corner still catches the piece and lines it up
    // with the hole's edge, as in the original game: a plank too big for the hole can be
    // snapped against the edge, the excess sawn off, and the offcut moved on.
    let pick = null, pickCost = Infinity;
    for (const [snap, target, d] of pairs) {
      const moved = shape.translate(this.snapTranslation(shape, target, snap.sourcePoint, snap.targetPoint));
      snap.rotation = this.findSnapRotation(moved, snap.sourcePoint, candidates);
      const result = snap.rotation ? moved.rotate(snap.rotation.angle, moved.triggerPoints[snap.sourcePoint]) : moved;
      if (!pick) pick = snap; // the nearest pair (its rotation already found): the fallback
      if (!this.level.insidePuzzle(result)) continue;
      // Lying over another piece only ranks a snap down, never rules it out: two pieces each
      // a little off their places would otherwise block each other for good.
      const cost = d + (snap.rotation?.absAngle ?? 0) / 50 + (this.overlapsOthers(result) ? 0.3 : 0);
      if (pickCost === Infinity || cost < pickCost) { pick = snap; pickCost = cost; }
    }
    return pick;
  }

  /** The piece would lie over another piece (beyond a hair). */
  overlapsOthers(shape) {
    const me = shape.pad(-C.COMPLETE_SHRINK);
    for (const o of this.level.shapes.values()) {
      if (o.id !== shape.id && me.overlapsStrictly(o.pad(-C.COMPLETE_SHRINK))) return true;
    }
    return false;
  }

  /** Every (dot, hole corner) pair within snapping distance, nearest first. */
  translationSnaps(shape, candidates) {
    const out = [];
    for (const target of candidates) {
      const tps = shape.triggerPoints, tv = target.vertices;
      for (let si = 0; si < tps.length; si++) {
        for (let ti = 0; ti < tv.length; ti++) {
          const d = distance(tps[si], tv[ti]);
          if (d < C.SNAP_MAX_DISTANCE) out.push([d, { sourceShape: shape.id, sourcePoint: si, targetPoint: ti, rotation: null, targetShape: target.id }, target]);
        }
      }
    }
    return out.sort((a, b) => a[0] - b[0]).map(([d, snap, target]) => [snap, target, d]);
  }

  calcSnappedShape(snap, source, target) {
    const moved = source.translate(this.snapTranslation(source, target, snap.sourcePoint, snap.targetPoint));
    return snap.rotation ? moved.rotate(snap.rotation.angle, moved.triggerPoints[snap.sourcePoint]) : moved;
  }

  snapTranslation(source, target, iSource, iTarget) {
    return sub(target.vertices[iTarget], source.triggerPoints[iSource]);
  }

  findTranslationSnap(shape, candidates) {
    let best = Infinity, out = null;
    for (const target of candidates) {
      const tps = shape.triggerPoints, tv = target.vertices;
      for (let si = 0; si < tps.length; si++) {
        for (let ti = 0; ti < tv.length; ti++) {
          const d = distance(tps[si], tv[ti]);
          if (d < best && d < C.SNAP_MAX_DISTANCE) {
            best = d;
            out = [{ sourceShape: shape.id, sourcePoint: si, targetPoint: ti, rotation: null, targetShape: target.id }, target];
          }
        }
      }
    }
    return out;
  }

  findSnapRotation(shape, jointIndex, candidates) {
    let best = null, prevInside = false;
    const tps = shape.triggerPoints;
    const joint = tps[jointIndex];
    const n = tps.length;
    for (let ai = 0; ai < n; ai++) {
      if (ai === jointIndex) continue;
      const attach = tps[ai];
      const arm = distance(joint, attach);
      for (const cand of candidates) {
        const cv = cand.vertices;
        for (let k = 0; k < cv.length; k++) {
          const a = cv[k], b = cv[(k + 1) % cv.length];
          if (!(arm * 1.0001 > shortestDistanceToLine(joint, a, b))) continue;
          for (const pos of lineCircleIntersect(a, b, joint, arm)) {
            const diff = normPm180(lineAngle(joint, attach) - lineAngle(joint, pos));
            const snap = { pos, angle: -diff, absAngle: Math.abs(diff) };
            if (!(snap.absAngle < C.SNAP_MAX_ANGLE_DEGREES)) continue;
            if (!pointWithinLine(a, b, pos)) continue;
            const rot = rotationAround(snap.angle, joint);
            const own = (i) => apply(rot, tps[(i + n) % n]);
            const oa = own(ai - 1), ob = own(ai), oc = own(ai + 1);
            if (!(pointsOnLine(a, b, [oa, ob]) || pointsOnLine(a, b, [ob, oc]))) continue;
            const inside = this.level.insidePuzzle(shape.transformBy(rot));
            if (!(inside || !prevInside)) continue;
            if (!(best === null || snap.absAngle < best.absAngle || (inside && !prevInside))) continue;
            prevInside = inside;
            best = snap;
          }
        }
      }
    }
    return best;
  }
}
