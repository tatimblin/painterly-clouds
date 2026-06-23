//! Lobe-stamp derivation — the painterly "accumulated strokes" structure.
//!
//! An artist paints a cloud as many overlapping rounded forms, not one fill.
//! This stage emits those forms: a deterministic set of stamps `(x, y, radius)`
//! sampled from the same shaped field the contour reads. The TS renderer paints
//! each as a soft radial puff, and their overlap builds the cloud — discrete lit
//! lobes, distinct value masses, airy sky-through edges.
//!
//! Determinism: candidate centers sit on a fixed grid, jittered by an integer
//! hash of their cell coordinates (see `rng::Permutation::jitter`). Pure `f32`
//! math over the deterministic field, so the same `(config, seed)` yields a
//! byte-identical stamp array on native and WASM.

use crate::contour::shaped_field;
use crate::noise::FbmParams;
use crate::rng::Permutation;

/// Grid spacing between candidate stamp centers, in field-grid units. Smaller =
/// more, denser puffs (heavier overlap, smoother mass); larger = sparser, lumpier.
const GRID_STEP: f32 = 2.5;

/// How far a candidate may be jittered off its lattice point, as a fraction of
/// `GRID_STEP`. Breaks up the visible grid without letting puffs stray far.
const JITTER: f32 = 0.7;

/// Base stamp radius (field units) at the threshold edge — the smallest lobes.
/// Comfortably larger than `GRID_STEP` so neighbouring puffs overlap into a
/// continuous mass rather than reading as separate bubbles.
const RADIUS_BASE: f32 = 4.5;

/// Extra radius per unit of field depth past the threshold. Deep-interior points
/// (high field value) become large body puffs; near-rim points stay small lobes.
const RADIUS_GAIN: f32 = 9.0;

/// Derive lobe stamps from a seed + field params + threshold.
///
/// Returns a flat `[x0, y0, r0, x1, y1, r1, ...]` array in field-grid space.
/// A candidate is kept only where the shaped field clears the threshold (inside
/// the cloud mass); its radius scales with how deep past the threshold it sits.
pub fn derive_stamps(
    width: usize,
    height: usize,
    seed: u64,
    params: &FbmParams,
    threshold: f32,
) -> Vec<f32> {
    let shaped = shaped_field(width, height, seed, params);
    let perm = Permutation::from_seed(seed);

    let mut stamps = Vec::new();

    // Bilinear sample of the shaped field at a fractional grid point.
    let sample = |fx: f32, fy: f32| -> f32 {
        let cx = fx.clamp(0.0, (width - 1) as f32);
        let cy = fy.clamp(0.0, (height - 1) as f32);
        let x0 = cx.floor() as usize;
        let y0 = cy.floor() as usize;
        let x1 = (x0 + 1).min(width - 1);
        let y1 = (y0 + 1).min(height - 1);
        let tx = cx - x0 as f32;
        let ty = cy - y0 as f32;
        let s00 = shaped[y0 * width + x0];
        let s10 = shaped[y0 * width + x1];
        let s01 = shaped[y1 * width + x0];
        let s11 = shaped[y1 * width + x1];
        let a = s00 + (s10 - s00) * tx;
        let b = s01 + (s11 - s01) * tx;
        a + (b - a) * ty
    };

    let cols = (width as f32 / GRID_STEP).ceil() as i32;
    let rows = (height as f32 / GRID_STEP).ceil() as i32;

    for gy in 0..rows {
        for gx in 0..cols {
            // Jittered candidate center (deterministic per cell).
            let jx = (perm.jitter(gx, gy, 1) - 0.5) * 2.0 * JITTER;
            let jy = (perm.jitter(gx, gy, 2) - 0.5) * 2.0 * JITTER;
            let fx = (gx as f32 + 0.5 + jx) * GRID_STEP;
            let fy = (gy as f32 + 0.5 + jy) * GRID_STEP;

            if fx < 0.0 || fy < 0.0 || fx >= width as f32 || fy >= height as f32 {
                continue;
            }

            let depth = sample(fx, fy) - threshold;
            if depth < 0.0 {
                continue; // outside the cloud mass
            }

            let radius = RADIUS_BASE + RADIUS_GAIN * depth;
            stamps.push(fx);
            stamps.push(fy);
            stamps.push(radius);
        }
    }

    stamps
}

#[cfg(test)]
mod tests {
    use super::*;

    fn params() -> FbmParams {
        FbmParams::default()
    }

    #[test]
    fn stamps_are_triples() {
        let s = derive_stamps(96, 96, 5, &params(), 0.1);
        assert_eq!(s.len() % 3, 0, "stamps must be flat (x, y, r) triples");
    }

    #[test]
    fn produces_stamps_for_a_normal_cloud() {
        let s = derive_stamps(96, 96, 5, &params(), 0.1);
        assert!(!s.is_empty(), "a normal config should yield stamps");
    }

    #[test]
    fn threshold_above_field_max_yields_no_stamps() {
        let s = derive_stamps(96, 96, 5, &params(), 10.0);
        assert!(s.is_empty(), "threshold above field max → no stamps");
    }

    #[test]
    fn radii_are_positive_and_finite() {
        let s = derive_stamps(96, 96, 5, &params(), 0.1);
        for chunk in s.chunks(3) {
            let r = chunk[2];
            assert!(r.is_finite() && r >= RADIUS_BASE, "radius {r} out of range");
        }
    }

    #[test]
    fn deterministic_across_runs() {
        let a = derive_stamps(96, 96, 909, &params(), 0.05);
        let b = derive_stamps(96, 96, 909, &params(), 0.05);
        assert_eq!(a, b, "same inputs must give identical stamps");
    }

    #[test]
    fn different_seed_changes_stamps() {
        let a = derive_stamps(96, 96, 1, &params(), 0.1);
        let b = derive_stamps(96, 96, 2, &params(), 0.1);
        assert_ne!(a, b, "a different seed should change the stamps");
    }
}
