//! Deterministic 2D gradient (Perlin-style) noise summed into fractional
//! Brownian motion (fBm).
//!
//! Gradient noise is deliberate over simplex here: it is pure polynomial
//! arithmetic — dot products, a quintic fade curve, and linear interpolation —
//! with **no transcendental functions**. That keeps the noise hot path off the
//! `sin`/`exp` paths where native and WASM libm implementations can differ in
//! the last ULP, which is the central cross-build determinism risk. All math is
//! `f32`; the only randomness is the integer permutation table (see `rng`).

use crate::rng::Permutation;

/// The 8 gradient directions for 2D gradient noise. A small fixed set keeps the
/// gradient selection a pure integer-indexed lookup.
const GRADIENTS: [(f32, f32); 8] = [
    (1.0, 0.0),
    (-1.0, 0.0),
    (0.0, 1.0),
    (0.0, -1.0),
    (0.707_106_77, 0.707_106_77),
    (-0.707_106_77, 0.707_106_77),
    (0.707_106_77, -0.707_106_77),
    (-0.707_106_77, -0.707_106_77),
];

/// Quintic fade curve 6t^5 - 15t^4 + 10t^3 (Perlin's improved interpolant).
#[inline]
fn fade(t: f32) -> f32 {
    t * t * t * (t * (t * 6.0 - 15.0) + 10.0)
}

#[inline]
fn lerp(a: f32, b: f32, t: f32) -> f32 {
    a + t * (b - a)
}

/// Gradient contribution at lattice corner `(ix, iy)` for point offset `(dx, dy)`.
#[inline]
fn grad_dot(perm: &Permutation, ix: i32, iy: i32, dx: f32, dy: f32) -> f32 {
    let h = perm.at(ix + perm.at(iy) as i32) & 7;
    let (gx, gy) = GRADIENTS[h as usize];
    gx * dx + gy * dy
}

/// Single-octave 2D gradient noise at `(x, y)`. Output is in roughly `[-1, 1]`.
pub fn gradient_noise(perm: &Permutation, x: f32, y: f32) -> f32 {
    let x0f = x.floor();
    let y0f = y.floor();
    let ix = x0f as i32;
    let iy = y0f as i32;

    let dx = x - x0f;
    let dy = y - y0f;

    let n00 = grad_dot(perm, ix, iy, dx, dy);
    let n10 = grad_dot(perm, ix + 1, iy, dx - 1.0, dy);
    let n01 = grad_dot(perm, ix, iy + 1, dx, dy - 1.0);
    let n11 = grad_dot(perm, ix + 1, iy + 1, dx - 1.0, dy - 1.0);

    let u = fade(dx);
    let v = fade(dy);

    let nx0 = lerp(n00, n10, u);
    let nx1 = lerp(n01, n11, u);
    lerp(nx0, nx1, v)
}

/// fBm parameters. Carried from the TS `Config`; the field is generated purely
/// from these plus the seeded permutation.
#[derive(Clone, Copy, Debug)]
pub struct FbmParams {
    pub frequency: f32,
    pub octaves: u32,
    pub lacunarity: f32,
    pub gain: f32,
}

impl Default for FbmParams {
    fn default() -> Self {
        FbmParams {
            frequency: 1.0,
            octaves: 4,
            lacunarity: 2.0,
            gain: 0.5,
        }
    }
}

/// Fractional Brownian motion: sum `octaves` of gradient noise at increasing
/// frequency and decreasing amplitude. Normalized to roughly `[-1, 1]` by the
/// total amplitude so threshold values stay frequency-independent.
pub fn fbm(perm: &Permutation, x: f32, y: f32, p: &FbmParams) -> f32 {
    let mut freq = p.frequency;
    let mut amp = 1.0_f32;
    let mut sum = 0.0_f32;
    let mut total_amp = 0.0_f32;

    for _ in 0..p.octaves.max(1) {
        sum += amp * gradient_noise(perm, x * freq, y * freq);
        total_amp += amp;
        freq *= p.lacunarity;
        amp *= p.gain;
    }

    if total_amp > 0.0 {
        sum / total_amp
    } else {
        0.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn perm() -> Permutation {
        Permutation::from_seed(99)
    }

    #[test]
    fn noise_is_finite_and_bounded() {
        let p = perm();
        for i in 0..200 {
            let x = i as f32 * 0.37;
            let y = i as f32 * 0.21;
            let n = gradient_noise(&p, x, y);
            assert!(n.is_finite());
            // Gradient noise stays within a modest bound; 1.5 is generous.
            assert!(n.abs() <= 1.5, "noise {n} out of expected range");
        }
    }

    #[test]
    fn noise_is_zero_on_lattice_points() {
        // Gradient noise is exactly 0 at integer lattice points (dx=dy=0).
        let p = perm();
        for i in -3..3 {
            for j in -3..3 {
                let n = gradient_noise(&p, i as f32, j as f32);
                assert!(n.abs() < 1e-6, "expected ~0 at lattice point, got {n}");
            }
        }
    }

    #[test]
    fn fbm_single_octave_matches_scaled_noise() {
        let p = perm();
        let params = FbmParams {
            frequency: 1.0,
            octaves: 1,
            lacunarity: 2.0,
            gain: 0.5,
        };
        // With one octave and total_amp normalization, fbm == gradient_noise.
        let a = fbm(&p, 3.3, 1.7, &params);
        let b = gradient_noise(&p, 3.3, 1.7);
        assert!((a - b).abs() < 1e-6);
    }

    #[test]
    fn fbm_higher_octaves_stay_finite() {
        let p = perm();
        let params = FbmParams {
            frequency: 0.5,
            octaves: 8,
            lacunarity: 2.0,
            gain: 0.5,
        };
        for i in 0..100 {
            let v = fbm(&p, i as f32 * 0.9, i as f32 * 0.4, &params);
            assert!(v.is_finite() && v.abs() <= 1.5);
        }
    }

    #[test]
    fn fbm_zero_octaves_does_not_panic() {
        let p = perm();
        let params = FbmParams {
            frequency: 1.0,
            octaves: 0,
            lacunarity: 2.0,
            gain: 0.5,
        };
        // octaves.max(1) guarantees at least one octave; no divide-by-zero.
        let v = fbm(&p, 1.0, 1.0, &params);
        assert!(v.is_finite());
    }
}
