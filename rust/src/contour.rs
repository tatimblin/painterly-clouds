//! Iso-contour extraction via marching squares.
//!
//! Thresholds the fBm field into organic silhouette rings. Hand-rolled rather
//! than via the `contour` crate (a deviation from the plan's KTD): the noise is
//! already hand-rolled to own the determinism contract, and a third-party
//! marching-squares crate would put f32 edge-interpolation math *outside* the
//! golden-hash net and require confirming its coordinate type. Owning it keeps
//! the whole `seed → field → rings` path in `f32` we control and test.
//!
//! All coordinates are `f32` in field-grid space (0..width, 0..height). The
//! algorithm:
//! 1. Classify each grid sample as inside (`>= threshold`) or outside.
//! 2. For each cell, emit boundary segments using the 16-case marching-squares
//!    table, placing segment endpoints by linear interpolation along edges.
//! 3. Stitch segments into closed rings by matching endpoints.

use crate::noise::FbmParams;
use crate::rng::Permutation;
use crate::Field;

/// A single contour ring: a closed loop of `(x, y)` points in field space.
pub type Ring = Vec<(f32, f32)>;

/// Quantize a coordinate for endpoint matching. Segment endpoints that should
/// join are computed from the same edge interpolation, so they are bit-identical
/// in practice; quantizing to a fixed grid makes the match robust regardless.
#[inline]
fn key(x: f32, y: f32) -> (i32, i32) {
    // 1e4 units per field cell is far finer than any interpolation step.
    ((x * 10_000.0).round() as i32, (y * 10_000.0).round() as i32)
}

/// Linear interpolation of the crossing point between two samples along an edge.
/// Returns the fraction `t` in `[0,1]` where the field crosses `threshold`.
#[inline]
fn cross(a: f32, b: f32, threshold: f32) -> f32 {
    let d = b - a;
    if d.abs() < f32::EPSILON {
        0.5
    } else {
        ((threshold - a) / d).clamp(0.0, 1.0)
    }
}

/// Extract iso-contour rings from a row-major field at `threshold`.
///
/// `width`/`height` are the grid dimensions; `samples.len() == width * height`.
pub fn extract_rings(
    samples: &[f32],
    width: usize,
    height: usize,
    threshold: f32,
) -> Vec<Ring> {
    if width < 2 || height < 2 {
        return Vec::new();
    }

    let at = |x: usize, y: usize| samples[y * width + x];

    // Collect undirected segments as endpoint pairs, then stitch.
    let mut segments: Vec<((f32, f32), (f32, f32))> = Vec::new();

    for y in 0..height - 1 {
        for x in 0..width - 1 {
            let tl = at(x, y);
            let tr = at(x + 1, y);
            let br = at(x + 1, y + 1);
            let bl = at(x, y + 1);

            let mut code = 0u8;
            if tl >= threshold {
                code |= 1;
            }
            if tr >= threshold {
                code |= 2;
            }
            if br >= threshold {
                code |= 4;
            }
            if bl >= threshold {
                code |= 8;
            }

            if code == 0 || code == 15 {
                continue;
            }

            let fx = x as f32;
            let fy = y as f32;

            // Edge crossing points (top, right, bottom, left of the cell).
            let top = (fx + cross(tl, tr, threshold), fy);
            let right = (fx + 1.0, fy + cross(tr, br, threshold));
            let bottom = (fx + cross(bl, br, threshold), fy + 1.0);
            let left = (fx, fy + cross(tl, bl, threshold));

            // Marching-squares segments per case. Saddle cases (5, 10) split
            // into two segments; we resolve them consistently (no average-based
            // disambiguation, keeping it deterministic).
            match code {
                1 | 14 => segments.push((left, top)),
                2 | 13 => segments.push((top, right)),
                3 | 12 => segments.push((left, right)),
                4 | 11 => segments.push((right, bottom)),
                6 | 9 => segments.push((top, bottom)),
                7 | 8 => segments.push((left, bottom)),
                5 => {
                    // saddle: connect left-top and right-bottom
                    segments.push((left, top));
                    segments.push((right, bottom));
                }
                10 => {
                    // saddle: connect top-right and bottom-left
                    segments.push((top, right));
                    segments.push((bottom, left));
                }
                _ => {}
            }
        }
    }

    stitch(segments)
}

/// Stitch undirected segments into closed rings by endpoint matching.
fn stitch(segments: Vec<((f32, f32), (f32, f32))>) -> Vec<Ring> {
    use std::collections::HashMap;

    // Map each quantized endpoint to the segment indices touching it.
    let mut adjacency: HashMap<(i32, i32), Vec<usize>> = HashMap::new();
    for (i, (a, b)) in segments.iter().enumerate() {
        adjacency.entry(key(a.0, a.1)).or_default().push(i);
        adjacency.entry(key(b.0, b.1)).or_default().push(i);
    }

    let mut used = vec![false; segments.len()];
    let mut rings = Vec::new();

    for start in 0..segments.len() {
        if used[start] {
            continue;
        }

        let mut ring: Ring = Vec::new();
        let (first, mut cursor) = segments[start];
        used[start] = true;
        ring.push(first);
        ring.push(cursor);

        // Walk segments until we return to the ring's start or run dry.
        loop {
            let k = key(cursor.0, cursor.1);
            let next = adjacency.get(&k).and_then(|cands| {
                cands.iter().copied().find(|&si| !used[si])
            });

            let Some(si) = next else { break };
            used[si] = true;
            let (a, b) = segments[si];
            // Advance to whichever endpoint we did not arrive on.
            cursor = if key(a.0, a.1) == k { b } else { a };

            if key(cursor.0, cursor.1) == key(first.0, first.1) {
                break; // closed the ring
            }
            ring.push(cursor);
        }

        // Drop degenerate fragments; a real silhouette ring needs area.
        if ring.len() >= 3 {
            rings.push(ring);
        }
    }

    rings
}

/// The full generation result handed across the WASM boundary as structured
/// data. The TS layer builds the SVG `d` string and filter chain from this; no
/// SVG-specific formatting lives in Rust.
pub struct Geometry {
    /// Flat `[x0, y0, x1, y1, ...]` of all ring points concatenated.
    pub points: Vec<f32>,
    /// Number of points in each ring; prefix-sums index into `points`.
    pub ring_lengths: Vec<u32>,
    /// Field-space bounding box `[min_x, min_y, max_x, max_y]`.
    pub bbox: [f32; 4],
}

/// One ellipse in the base-mass envelope, in normalized `[-0.5, 0.5]` space.
struct Ellipse {
    cx: f32,
    cy: f32,
    rx: f32,
    ry: f32,
    weight: f32,
}

impl Ellipse {
    /// Bias contribution at a normalized point: `weight` at center, falling to 0
    /// at the ellipse edge, negative outside.
    #[inline]
    fn bias(&self, nx: f32, ny: f32) -> f32 {
        let dx = (nx - self.cx) / self.rx;
        let dy = (ny - self.cy) / self.ry;
        let d = (dx * dx + dy * dy).sqrt();
        (1.0 - d) * self.weight
    }
}

/// Build the base-mass envelope: a seeded union of overlapping ellipses (artist
/// step 1). One dominant wide ellipse forms the body; a few smaller seeded ones
/// add a tower, a dip, and a trailing side, so the silhouette reads as irregular
/// weather rather than a symmetric blob — while staying one connected mass. The
/// whole set is horizontally elongated and seated slightly high (flat-bottomed),
/// matching the reference clouds.
fn build_envelope(seed: u64) -> Vec<Ellipse> {
    let perm = Permutation::from_seed(seed ^ 0x5e6b_a5e6_b5e6_ba5e);
    let r = |i: i32| perm.seeded_f32(i);

    // Dominant body ellipse — wide, slightly high, always present.
    let mut ellipses = vec![Ellipse {
        cx: 0.0,
        cy: -0.06,
        rx: 0.40,
        ry: 0.22,
        weight: 0.62,
    }];

    // Three seeded satellites: each offset within the body so the union stays
    // connected, with varied size/weight to create towers/dips/wisps.
    for k in 0..3 {
        let b = k * 5;
        let cx = (r(b) - 0.5) * 0.62; // spread horizontally
        let cy = -0.10 - r(b + 1) * 0.16; // bias upward → tower tops
        let rx = 0.14 + r(b + 2) * 0.16;
        let ry = 0.12 + r(b + 3) * 0.12;
        let weight = 0.42 + r(b + 4) * 0.22;
        ellipses.push(Ellipse {
            cx,
            cy,
            rx,
            ry,
            weight,
        });
    }
    ellipses
}

/// Evaluate the envelope at a grid cell: the max bias over all ellipses (union).
#[inline]
fn envelope_bias(ellipses: &[Ellipse], x: usize, y: usize, width: usize, height: usize) -> f32 {
    let nx = (x as f32 + 0.5) / width as f32 - 0.5;
    let ny = (y as f32 + 0.5) / height as f32 - 0.5;
    let mut best = f32::NEG_INFINITY;
    for e in ellipses {
        let b = e.bias(nx, ny);
        if b > best {
            best = b;
        }
    }
    best
}

/// The "shaped" field: the fBm field plus the base-mass envelope bias. This is
/// the single deterministic scalar field both the contour and the stamp
/// derivation read, so the silhouette and the painted lobes always agree.
pub fn shaped_field(width: usize, height: usize, seed: u64, params: &FbmParams) -> Vec<f32> {
    let field = Field::generate(width, height, seed, params);
    let envelope = build_envelope(seed);
    let mut shaped = Vec::with_capacity(field.samples.len());
    for y in 0..height {
        for x in 0..width {
            shaped.push(field.samples[y * width + x] + envelope_bias(&envelope, x, y, width, height));
        }
    }
    shaped
}

/// Generate cloud geometry: seed + field params + grid + threshold → rings.
pub fn generate_geometry(
    width: usize,
    height: usize,
    seed: u64,
    params: &FbmParams,
    threshold: f32,
) -> Geometry {
    let shaped = shaped_field(width, height, seed, params);
    let rings = extract_rings(&shaped, width, height, threshold);

    let mut points = Vec::new();
    let mut ring_lengths = Vec::with_capacity(rings.len());
    let mut min_x = f32::INFINITY;
    let mut min_y = f32::INFINITY;
    let mut max_x = f32::NEG_INFINITY;
    let mut max_y = f32::NEG_INFINITY;

    for ring in &rings {
        ring_lengths.push(ring.len() as u32);
        for &(x, y) in ring {
            points.push(x);
            points.push(y);
            min_x = min_x.min(x);
            min_y = min_y.min(y);
            max_x = max_x.max(x);
            max_y = max_y.max(y);
        }
    }

    let bbox = if points.is_empty() {
        [0.0, 0.0, 0.0, 0.0]
    } else {
        [min_x, min_y, max_x, max_y]
    };

    Geometry {
        points,
        ring_lengths,
        bbox,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A field that is a single high plateau in the center → one ring.
    fn blob_field(w: usize, h: usize) -> Vec<f32> {
        let cx = w as f32 / 2.0;
        let cy = h as f32 / 2.0;
        let r = (w.min(h) as f32) / 3.0;
        let mut s = Vec::with_capacity(w * h);
        for y in 0..h {
            for x in 0..w {
                let dx = x as f32 - cx;
                let dy = y as f32 - cy;
                let d = (dx * dx + dy * dy).sqrt();
                // 1.0 inside radius, falling off outside.
                s.push((r - d) / r);
            }
        }
        s
    }

    #[test]
    fn single_blob_yields_one_ring() {
        let (w, h) = (32, 32);
        let field = blob_field(w, h);
        let rings = extract_rings(&field, w, h, 0.0);
        assert_eq!(rings.len(), 1, "a single plateau should yield one ring");
        assert!(rings[0].len() >= 3);
    }

    #[test]
    fn threshold_above_max_yields_zero_rings() {
        let (w, h) = (32, 32);
        let field = blob_field(w, h);
        let rings = extract_rings(&field, w, h, 100.0);
        assert!(rings.is_empty(), "threshold above field max → no rings");
    }

    #[test]
    fn geometry_metadata_matches_point_array() {
        let p = FbmParams::default();
        let g = generate_geometry(48, 48, 555, &p, 0.1);
        let total: u32 = g.ring_lengths.iter().sum();
        assert_eq!(
            total as usize * 2,
            g.points.len(),
            "sum of ring lengths * 2 must equal flat point count"
        );
    }

    #[test]
    fn empty_geometry_has_zero_bbox_no_panic() {
        let p = FbmParams::default();
        // Threshold far above any fBm value → no rings.
        let g = generate_geometry(32, 32, 1, &p, 10.0);
        assert!(g.points.is_empty());
        assert!(g.ring_lengths.is_empty());
        assert_eq!(g.bbox, [0.0, 0.0, 0.0, 0.0]);
    }

    #[test]
    fn geometry_is_deterministic() {
        let p = FbmParams::default();
        let a = generate_geometry(48, 48, 909, &p, 0.05);
        let b = generate_geometry(48, 48, 909, &p, 0.05);
        assert_eq!(a.points, b.points, "same inputs must give identical points");
        assert_eq!(a.ring_lengths, b.ring_lengths);
    }
}
