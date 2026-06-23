/**
 * Ring geometry → smoothed SVG path.
 *
 * The WASM core returns contour rings as polylines (a marching-squares walk).
 * Drawn directly they read as faceted polygons. This module smooths each closed
 * ring into cubic Béziers using a centripetal-style Catmull-Rom→Bézier
 * conversion, producing the soft, organic silhouette the painterly look needs
 * before the SVG filter pass perturbs the edge.
 *
 * Pure functions only: ring points in, `d` string out. No DOM, no WASM.
 */

import type { Geometry } from "./wasm.js";

/** A single ring as `(x, y)` pairs. */
type Point = readonly [number, number];

/** Split a flat `[x0,y0,x1,y1,...]` array into per-ring point lists. */
export function splitRings(geometry: Geometry): Point[][] {
  const pts = geometry.points;
  const lengths = geometry.ringLengths;
  const rings: Point[][] = [];
  let offset = 0;
  for (let r = 0; r < lengths.length; r++) {
    const n = Number(lengths[r]);
    const ring: Point[] = [];
    for (let i = 0; i < n; i++) {
      ring.push([Number(pts[(offset + i) * 2]), Number(pts[(offset + i) * 2 + 1])]);
    }
    rings.push(ring);
    offset += n;
  }
  return rings;
}

/**
 * Convert one closed ring of points into a smooth cubic-Bézier subpath.
 *
 * For each segment between p[i] and p[i+1], control points are derived from the
 * neighbouring points (Catmull-Rom), giving C1 continuity. The ring is treated
 * as closed, so neighbours wrap around. `tension` in `[0,1]` scales how far the
 * control points reach; 1/6 reproduces the standard uniform Catmull-Rom.
 */
export function ringToSubpath(ring: Point[], tension = 1 / 6): string {
  const n = ring.length;
  if (n < 3) return "";

  const at = (i: number): Point => ring[((i % n) + n) % n];

  let d = `M ${fmt(ring[0][0])} ${fmt(ring[0][1])}`;

  for (let i = 0; i < n; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);

    const c1x = p1[0] + (p2[0] - p0[0]) * tension;
    const c1y = p1[1] + (p2[1] - p0[1]) * tension;
    const c2x = p2[0] - (p3[0] - p1[0]) * tension;
    const c2y = p2[1] - (p3[1] - p1[1]) * tension;

    d += ` C ${fmt(c1x)} ${fmt(c1y)} ${fmt(c2x)} ${fmt(c2y)} ${fmt(p2[0])} ${fmt(p2[1])}`;
  }

  return d + " Z";
}

/**
 * Build the full SVG `d` string for a generated cloud — every ring as a smoothed
 * closed subpath, concatenated. Returns `""` for empty geometry (no rings), so
 * callers can detect the degenerate case without a throw.
 */
export function geometryToPath(geometry: Geometry, tension = 1 / 6): string {
  const rings = splitRings(geometry);
  return rings
    .map((ring) => ringToSubpath(ring, tension))
    .filter((sub) => sub.length > 0)
    .join(" ");
}

/** Format a coordinate compactly and deterministically (3 decimal places). */
function fmt(n: number): string {
  // toFixed then strip trailing zeros — keeps the d string stable for a given
  // input (no locale or float-formatting drift) and reasonably compact.
  return parseFloat(n.toFixed(3)).toString();
}
