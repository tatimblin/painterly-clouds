//! Painterly cloud generator core.
//!
//! Deterministic, seed-driven generation of organic cloud silhouettes. The same
//! `(config, seed)` produces byte-identical geometry across native and WASM
//! builds. This crate generates *structure* (a noise field thresholded into a
//! contour); the painterly *look* is applied by the TypeScript renderer.
//!
//! - `rng` + `noise` (U2): deterministic seeded fBm field
//! - `contour` (U3): field → silhouette rings + the `#[wasm_bindgen]` entry

#![allow(dead_code)]

pub mod noise;
pub mod rng;

use noise::{fbm, FbmParams};
use rng::Permutation;

/// A generated scalar field: `width * height` row-major `f32` samples.
///
/// This is the deterministic artifact the contour stage (U3) thresholds. It is
/// exposed for the golden-hash determinism test, which hashes the raw samples
/// to detect any cross-build drift before geometry is derived.
pub struct Field {
    pub width: usize,
    pub height: usize,
    pub samples: Vec<f32>,
}

impl Field {
    /// Generate the fBm field for a seed over a `width * height` grid.
    ///
    /// The grid is sampled in normalized `[0, 1]` space scaled by the fBm
    /// frequency, so field shape is resolution-independent for a given seed.
    pub fn generate(width: usize, height: usize, seed: u64, params: &FbmParams) -> Field {
        let perm = Permutation::from_seed(seed);
        let mut samples = Vec::with_capacity(width * height);

        let inv_w = 1.0 / width as f32;
        let inv_h = 1.0 / height as f32;

        for y in 0..height {
            for x in 0..width {
                let nx = x as f32 * inv_w;
                let ny = y as f32 * inv_h;
                samples.push(fbm(&perm, nx, ny, params));
            }
        }

        Field {
            width,
            height,
            samples,
        }
    }
}

/// Order-sensitive FNV-1a hash over the field's raw `f32` bit patterns.
///
/// Hashing the IEEE-754 bits (not the float values) means any last-ULP
/// difference between native and WASM builds changes the hash — exactly the
/// drift the determinism contract must catch.
pub fn field_hash(field: &Field) -> u64 {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for &s in &field.samples {
        for byte in s.to_bits().to_le_bytes() {
            h ^= byte as u64;
            h = h.wrapping_mul(0x0000_0100_0000_01b3);
        }
    }
    h
}
