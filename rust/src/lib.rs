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

pub mod contour;
pub mod noise;
pub mod rng;
pub mod stamps;

use noise::{fbm, FbmParams};
use rng::Permutation;
use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;

/// A generated scalar field: `width * height` row-major `f32` samples.
///
/// This is the deterministic artifact the contour stage thresholds. It is
/// exposed for the golden-hash determinism test, which hashes the raw samples
/// to detect any cross-build drift before geometry is derived.
pub struct Field {
    pub width: usize,
    pub height: usize,
    pub samples: Vec<f32>,
}

impl Field {
    /// Generate the fBm field for a seed over a `width * height` grid.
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

/// Order-sensitive FNV-1a hash over a slice's raw `f32` bit patterns.
///
/// Hashing the IEEE-754 bits (not the float values) means any last-ULP
/// difference between native and WASM builds changes the hash — exactly the
/// drift the determinism contract must catch.
fn fnv1a_f32(data: &[f32]) -> u64 {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for &s in data {
        for byte in s.to_bits().to_le_bytes() {
            h ^= byte as u64;
            h = h.wrapping_mul(0x0000_0100_0000_01b3);
        }
    }
    h
}

/// Hash of a generated field — the field-level determinism checkpoint.
pub fn field_hash(field: &Field) -> u64 {
    fnv1a_f32(&field.samples)
}

/// Hash of a flat contour point array — the geometry-level determinism
/// checkpoint (covers marching-squares edge interpolation, not just the field).
pub fn points_hash(points: &[f32]) -> u64 {
    fnv1a_f32(points)
}

// ---------------------------------------------------------------------------
// WASM boundary
// ---------------------------------------------------------------------------

/// Generation parameters passed across the boundary from the TS `Config`.
///
/// Mirrors the look/generation fields of the TS `Config` type. Field names are
/// serde-mapped from camelCase so the TS side passes its config object directly.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GenParams {
    /// Grid resolution the field is sampled at. Higher = finer silhouette.
    pub resolution: u32,
    pub frequency: f32,
    pub octaves: u32,
    pub lacunarity: f32,
    pub gain: f32,
    /// Iso-threshold: higher carves a smaller, tighter cloud.
    pub threshold: f32,
}

/// Structured geometry returned to the TS renderer. The renderer builds the SVG
/// `d` string and filter chain from this; no SVG formatting lives in Rust. Both
/// the SVG paint stage and a future canvas paint stage drive off this shape.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GeometryOut {
    /// Flat `[x0, y0, x1, y1, ...]` of all ring points, in field-grid space.
    pub points: Vec<f32>,
    /// Point count per ring; prefix-sums index into `points`.
    pub ring_lengths: Vec<u32>,
    /// Field-space bounding box `[min_x, min_y, max_x, max_y]`.
    pub bbox: [f32; 4],
    /// Grid size the points live in, so the renderer can scale to its viewport.
    pub resolution: u32,
    /// The seed used, echoed back so the renderer can seed `feTurbulence`
    /// from the same value (deterministic texture within one engine).
    pub seed: f64,
    /// Lobe stamps as a flat `[x0, y0, r0, lit0, nx0, ny0, ...]` array
    /// (stride 6) in field-grid space. The stamp renderer paints each as a soft
    /// radial puff; their overlap builds the painterly cloud. `lit ∈ [0,1]` is
    /// the stamp's local prominence, so the renderer lights billow crowns
    /// wherever they occur; `(nx, ny)` is the unit outward surface normal (from
    /// the local field gradient, `ny < 0` faces up the screen), so the renderer
    /// can shade each billow by a sun direction. Deterministic for a given seed.
    pub stamps: Vec<f32>,
}

/// Generate cloud geometry from a config object and seed.
///
/// `config` is a plain JS object matching `GenParams`; returns a `GeometryOut`
/// object. This is the single WASM entry point the renderer calls.
#[wasm_bindgen]
pub fn generate(config: JsValue, seed: f64) -> Result<JsValue, JsValue> {
    let params: GenParams = serde_wasm_bindgen::from_value(config)
        .map_err(|e| JsValue::from_str(&format!("invalid config: {e}")))?;

    let res = params.resolution.max(2) as usize;
    let fbm_params = FbmParams {
        frequency: params.frequency,
        octaves: params.octaves,
        lacunarity: params.lacunarity,
        gain: params.gain,
    };

    // Seed is f64 at the boundary (a JS number). Interpret it as an integer
    // seed value — `as u64` saturates (NaN/negative → 0, huge → u64::MAX) and is
    // deterministic — so seed `n` from JS matches seed `n` in the native core.
    let seed_u64 = seed as u64;

    let geo = contour::generate_geometry(res, res, seed_u64, &fbm_params, params.threshold);
    let stamps = stamps::derive_stamps(res, res, seed_u64, &fbm_params, params.threshold);

    let out = GeometryOut {
        points: geo.points,
        ring_lengths: geo.ring_lengths,
        bbox: geo.bbox,
        resolution: res as u32,
        seed,
        stamps,
    };

    serde_wasm_bindgen::to_value(&out)
        .map_err(|e| JsValue::from_str(&format!("serialize failed: {e}")))
}
