//! Golden-hash determinism tests.
//!
//! The product's whole value proposition is that the same `(config, seed)`
//! reproduces the same cloud. These tests pin the *geometry-level* determinism
//! contract: the generated field (U2) and, once it lands, the contour point
//! array (U3) must hash to a stable value.
//!
//! Scope note (from doc review): this contract covers the WASM/native geometry
//! boundary — byte-identical field and point samples. It does NOT cover painted
//! pixels: the SVG filter pass is browser-rasterized and only reproducible
//! within a single rendering engine. Pixel identity is the renderer's concern,
//! not this core's.
//!
//! The recorded golden hash below is produced by the native build. The same
//! assertion is mirrored in the TS/WASM test runner (`test/determinism.test.ts`),
//! so any native-vs-WASM drift surfaces as a hash mismatch in CI rather than as
//! a silently different cloud.

use painterly_clouds::{field_hash, noise::FbmParams, Field};

/// Fixed parameters for the golden field. Changing these intentionally requires
/// updating GOLDEN_FIELD_HASH; an *unintentional* change (a refactor that alters
/// output) is exactly what this test exists to catch.
fn golden_params() -> FbmParams {
    FbmParams {
        frequency: 3.0,
        octaves: 5,
        lacunarity: 2.0,
        gain: 0.5,
    }
}

const GOLDEN_SEED: u64 = 1_234_567;
const GOLDEN_W: usize = 64;
const GOLDEN_H: usize = 64;

/// The recorded hash of the golden field. If this assertion fails after a code
/// change you did not intend to alter output, you introduced drift — investigate
/// before updating the constant. See `print_golden_hash` to regenerate.
const GOLDEN_FIELD_HASH: u64 = 0x4ede_6631_5f04_b84c;

#[test]
fn field_is_deterministic_across_runs() {
    let p = golden_params();
    let a = Field::generate(GOLDEN_W, GOLDEN_H, GOLDEN_SEED, &p);
    let b = Field::generate(GOLDEN_W, GOLDEN_H, GOLDEN_SEED, &p);
    assert_eq!(
        field_hash(&a),
        field_hash(&b),
        "same seed + params must produce an identical field"
    );
}

#[test]
fn different_seed_changes_field() {
    let p = golden_params();
    let a = Field::generate(GOLDEN_W, GOLDEN_H, GOLDEN_SEED, &p);
    let b = Field::generate(GOLDEN_W, GOLDEN_H, GOLDEN_SEED + 1, &p);
    assert_ne!(
        field_hash(&a),
        field_hash(&b),
        "a different seed should produce a different field"
    );
}

#[test]
fn field_matches_recorded_golden_hash() {
    let p = golden_params();
    let field = Field::generate(GOLDEN_W, GOLDEN_H, GOLDEN_SEED, &p);
    let h = field_hash(&field);
    assert_eq!(
        h, GOLDEN_FIELD_HASH,
        "golden field hash drifted: got {h:#018x}, expected {GOLDEN_FIELD_HASH:#018x}. \
         If this change to output was intentional, update GOLDEN_FIELD_HASH (and the \
         mirror in test/determinism.test.ts) to {h:#018x}."
    );
}

/// Helper to (re)generate the golden hash. Run with:
/// `cargo test print_golden_hash -- --ignored --nocapture`
#[test]
#[ignore]
fn print_golden_hash() {
    let p = golden_params();
    let field = Field::generate(GOLDEN_W, GOLDEN_H, GOLDEN_SEED, &p);
    println!("GOLDEN_FIELD_HASH = {:#018x}", field_hash(&field));
}
