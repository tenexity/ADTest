// Albers equal-area conic projection tuned for the contiguous United States.
//
// This is the single source of truth for turning (lon, lat) into SVG pixel
// space. Both the build-time map generator (build-assets/gen-map.ts) and the
// runtime map component import from here, so a scan event geocoded at runtime
// lands on exactly the same coastline that was baked into the outline path.
// No external tile server, no d3 at runtime — satisfies FR-8 (works offline,
// works inside locked-down portal environments).

// Standard USA_Contiguous_Albers_Equal_Area parameters.
const PHI1 = deg(29.5); // first standard parallel
const PHI2 = deg(45.5); // second standard parallel
const LAT0 = deg(23); // reference latitude
const LON0 = deg(-96); // reference longitude

const N = (Math.sin(PHI1) + Math.sin(PHI2)) / 2;
const C = Math.cos(PHI1) ** 2 + 2 * N * Math.sin(PHI1);
const RHO0 = Math.sqrt(C - 2 * N * Math.sin(LAT0)) / N;

function deg(d: number): number {
  return (d * Math.PI) / 180;
}

/** Raw Albers plane coordinates. Y already flipped so north is up (smaller y). */
export function rawAlbers(lon: number, lat: number): [x: number, y: number] {
  const theta = N * (deg(lon) - LON0);
  const rho = Math.sqrt(C - 2 * N * Math.sin(deg(lat))) / N;
  const x = rho * Math.sin(theta);
  const y = RHO0 - rho * Math.cos(theta);
  // Flip Y so screen-down maps to south.
  return [x, -y];
}

export interface Fit {
  k: number; // scale
  tx: number; // x translate
  ty: number; // y translate
  width: number;
  height: number;
}

/** Compute a scale+translate that fits raw-projected points into width×height. */
export function fitToBox(
  points: Array<[number, number]>,
  width: number,
  height: number,
  pad: number,
): Fit {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  const k = Math.min(
    (width - 2 * pad) / (maxX - minX),
    (height - 2 * pad) / (maxY - minY),
  );
  // Center the shape within the box.
  const tx = pad - minX * k + (width - 2 * pad - (maxX - minX) * k) / 2;
  const ty = pad - minY * k + (height - 2 * pad - (maxY - minY) * k) / 2;
  return { k, tx, ty, width, height };
}

/** Build a projector from a Fit. Returns pixel coordinates. */
export function makeProjector(fit: Fit) {
  return (lon: number, lat: number): [number, number] => {
    const [x, y] = rawAlbers(lon, lat);
    return [x * fit.k + fit.tx, y * fit.k + fit.ty];
  };
}
