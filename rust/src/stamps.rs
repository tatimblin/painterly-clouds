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

/// Stride of the flat stamp array: `(x, y, radius, lit)`.
pub const STAMP_STRIDE: usize = 4;

/// Body pass: grid spacing between large interior stroke centers, in field
/// units. Coarse on purpose — the reference is a modest number of big, distinct
/// brush strokes whose overlap reads as volume, not a haze of tiny dots.
const GRID_STEP: f32 = 5.5;

/// Rim pass: spacing for the smaller edge strokes (the cauliflower bumps). Still
/// well above 1 so the rim is a row of distinct lobes, not lacework noise.
const RIM_GRID_STEP: f32 = 3.4;

/// How far a candidate may be jittered off its lattice point, as a fraction of
/// its grid step. Breaks up the visible grid without letting puffs stray far.
const JITTER: f32 = 0.7;

/// Base body-stroke radius (field units) at the threshold edge. Generous so a
/// handful of strokes cover the mass with bold overlap.
const RADIUS_BASE: f32 = 7.0;

/// Extra body radius per unit of field depth past the threshold. Deep-interior
/// points become large strokes; near-rim points stay smaller.
const RADIUS_GAIN: f32 = 11.0;

/// Rim strokes — the edge bumps. Smaller than body strokes but still bold.
const RIM_RADIUS_BASE: f32 = 3.2;
const RIM_RADIUS_GAIN: f32 = 3.0;

/// Rim pass keeps only candidates within this depth band of the threshold, i.e.
/// close to the silhouette edge, where the cauliflower bumps live.
const RIM_BAND: f32 = 0.22;

/// Offset (field units) at which prominence neighbors are sampled. A stamp whose
/// center sits above the mean of its ring of neighbors is a billow crown (lit).
const PROMINENCE_RADIUS: f32 = 5.0;

/// Derive lobe stamps from a seed + field params + threshold.
///
/// Returns a flat `[x0, y0, r0, lit0, x1, y1, r1, lit1, ...]` array (stride
/// `STAMP_STRIDE`) in field-grid space. Two passes: large body puffs across the
/// whole mass, and a denser pass of small rim lobes near the silhouette edge.
/// Each stamp carries `lit ∈ [0,1]` from its local prominence, so the renderer
/// can light billow crowns wherever they occur, not just at the top.
pub fn derive_stamps(
    width: usize,
    height: usize,
    seed: u64,
    params: &FbmParams,
    threshold: f32,
) -> Vec<f32> {
    let shaped = shaped_field(width, height, seed, params);
    let perm = Permutation::from_seed(seed);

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

    // Local prominence → lit. Center value vs. the mean of an 8-direction ring;
    // a crown (above its surroundings) lights up, a valley stays shadowed.
    let lit = |fx: f32, fy: f32, here: f32| -> f32 {
        const DIRS: [(f32, f32); 8] = [
            (1.0, 0.0),
            (-1.0, 0.0),
            (0.0, 1.0),
            (0.0, -1.0),
            (0.707, 0.707),
            (-0.707, 0.707),
            (0.707, -0.707),
            (-0.707, -0.707),
        ];
        let mut sum = 0.0;
        for (dx, dy) in DIRS {
            sum += sample(fx + dx * PROMINENCE_RADIUS, fy + dy * PROMINENCE_RADIUS);
        }
        let prominence = here - sum / 8.0;
        // Smoothstep-ish map with a small positive bias so flat-topped crowns
        // still read partly lit. Tuned to the fBm+envelope amplitude band.
        (0.35 + prominence * 3.5).clamp(0.0, 1.0)
    };

    let mut stamps = Vec::new();

    let mut emit = |step: f32,
                    jitter_salt: (i32, i32),
                    radius_base: f32,
                    radius_gain: f32,
                    band: Option<f32>| {
        let cols = (width as f32 / step).ceil() as i32;
        let rows = (height as f32 / step).ceil() as i32;
        for gy in 0..rows {
            for gx in 0..cols {
                let jx = (perm.jitter(gx, gy, jitter_salt.0) - 0.5) * 2.0 * JITTER;
                let jy = (perm.jitter(gx, gy, jitter_salt.1) - 0.5) * 2.0 * JITTER;
                let fx = (gx as f32 + 0.5 + jx) * step;
                let fy = (gy as f32 + 0.5 + jy) * step;
                if fx < 0.0 || fy < 0.0 || fx >= width as f32 || fy >= height as f32 {
                    continue;
                }
                let here = sample(fx, fy);
                let depth = here - threshold;
                if depth < 0.0 {
                    continue; // outside the cloud mass
                }
                // Rim pass: keep only the near-edge band.
                if let Some(rim_band) = band {
                    if depth >= rim_band {
                        continue;
                    }
                }
                let radius = radius_base + radius_gain * depth;
                stamps.push(fx);
                stamps.push(fy);
                stamps.push(radius);
                stamps.push(lit(fx, fy, here));
            }
        }
    };

    // Body pass: large puffs across the whole mass.
    emit(GRID_STEP, (1, 2), RADIUS_BASE, RADIUS_GAIN, None);
    // Rim pass: dense small lobes in the near-edge band only.
    emit(RIM_GRID_STEP, (3, 4), RIM_RADIUS_BASE, RIM_RADIUS_GAIN, Some(RIM_BAND));

    stamps
}

#[cfg(test)]
mod tests {
    use super::*;

    fn params() -> FbmParams {
        FbmParams::default()
    }

    #[test]
    fn stamps_are_quadruples() {
        let s = derive_stamps(96, 96, 5, &params(), 0.1);
        assert_eq!(
            s.len() % STAMP_STRIDE,
            0,
            "stamps must be flat (x, y, r, lit) quadruples"
        );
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
    fn radii_and_lit_are_in_range() {
        let s = derive_stamps(96, 96, 5, &params(), 0.1);
        for chunk in s.chunks(STAMP_STRIDE) {
            let r = chunk[2];
            let lit = chunk[3];
            assert!(r.is_finite() && r > 0.0, "radius {r} out of range");
            assert!(
                lit.is_finite() && (0.0..=1.0).contains(&lit),
                "lit {lit} out of [0,1]"
            );
        }
    }

    #[test]
    fn two_passes_emit_a_range_of_radii() {
        // The body pass yields larger radii than the rim pass, so the stamp set
        // should span both small (rim) and large (body) radii.
        let s = derive_stamps(96, 96, 5, &params(), 0.1);
        let radii: Vec<f32> = s.chunks(STAMP_STRIDE).map(|c| c[2]).collect();
        let min = radii.iter().cloned().fold(f32::INFINITY, f32::min);
        let max = radii.iter().cloned().fold(f32::NEG_INFINITY, f32::max);
        assert!(min < RADIUS_BASE, "rim pass should add stamps smaller than the body base");
        assert!(max > RADIUS_BASE, "body pass should add stamps larger than the base");
    }

    #[test]
    fn some_stamps_are_lit_and_some_are_not() {
        // Prominence should vary across the mass — not every stamp is a crown.
        let s = derive_stamps(96, 96, 5, &params(), 0.1);
        let lits: Vec<f32> = s.chunks(STAMP_STRIDE).map(|c| c[3]).collect();
        assert!(lits.iter().any(|&l| l > 0.6), "expected some lit crowns");
        assert!(lits.iter().any(|&l| l < 0.4), "expected some shadowed valleys");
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
