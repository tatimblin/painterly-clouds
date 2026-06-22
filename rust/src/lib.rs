//! Painterly cloud generator core.
//!
//! Deterministic, seed-driven generation of organic cloud silhouettes. The same
//! `(config, seed)` produces byte-identical geometry across native and WASM
//! builds. This crate generates *structure* (a noise field thresholded into a
//! contour); the painterly *look* is applied by the TypeScript renderer.
//!
//! Modules are filled in across the implementation units:
//! - `rng` + `noise` (U2): deterministic seeded fBm field
//! - `contour` (U3): field → silhouette rings + the `#[wasm_bindgen]` entry

#![allow(dead_code)]
