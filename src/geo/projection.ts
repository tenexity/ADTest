// Runtime projector. Uses the exact same Fit the outline was baked with, so a
// geocoded scan location lands on the correct spot over the baked coastline.
import { makeProjector } from "./albers";
import { PROJECTION } from "./us-map.generated";

export const project = makeProjector(PROJECTION);

export interface Pt {
  x: number;
  y: number;
}

export function projectPt(lon: number, lat: number): Pt {
  const [x, y] = project(lon, lat);
  return { x, y };
}

/**
 * A quadratic Bézier arc between two projected points, bowed perpendicular to
 * the chord. Curvature scales with distance so cross-country routes bow more
 * than short hauls — reads as a flight-path arc, not a straight ruler line.
 */
export function arcPath(a: Pt, b: Pt, bow = 0.18): string {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  // Perpendicular unit vector, always bowing "up" (negative y) for a consistent look.
  let nx = -dy / (dist || 1);
  let ny = dx / (dist || 1);
  if (ny > 0) {
    nx = -nx;
    ny = -ny;
  }
  const cx = mx + nx * dist * bow;
  const cy = my + ny * dist * bow;
  return `M${a.x.toFixed(1)},${a.y.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${b.x.toFixed(1)},${b.y.toFixed(1)}`;
}

/** Point at parameter t (0..1) along the same quadratic arc. */
export function arcPointAt(a: Pt, b: Pt, t: number, bow = 0.18): Pt {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy) || 1;
  let nx = -dy / dist;
  let ny = dx / dist;
  if (ny > 0) {
    nx = -nx;
    ny = -ny;
  }
  const cx = mx + nx * dist * bow;
  const cy = my + ny * dist * bow;
  const u = 1 - t;
  return {
    x: u * u * a.x + 2 * u * t * cx + t * t * b.x,
    y: u * u * a.y + 2 * u * t * cy + t * t * b.y,
  };
}
