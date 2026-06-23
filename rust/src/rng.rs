//! Deterministic seeded permutation table.
//!
//! The permutation is the only place randomness enters cloud generation. It is
//! drawn from a `ChaCha8Rng` stream seeded explicitly from the scene seed.
//! ChaCha8 is value-stable across platforms and rand versions, unlike `StdRng`
//! / `SmallRng`, so the same seed yields the same table on native and WASM.
//!
//! The table holds only integers; no floating-point math happens here. That
//! keeps the randomness layer outside the cross-build float-determinism concern
//! entirely — floats appear only later, during noise interpolation.

use rand_chacha::ChaCha8Rng;
use rand_core::{RngCore, SeedableRng};

/// A classic doubled 256-entry permutation table (Perlin-style), seeded
/// deterministically. Indexing with `& 511` never goes out of bounds.
pub struct Permutation {
    table: [u8; 512],
}

impl Permutation {
    /// Build a permutation by Fisher-Yates shuffling `0..256` with a ChaCha8
    /// stream seeded from `seed`, then doubling it.
    pub fn from_seed(seed: u64) -> Self {
        let mut rng = ChaCha8Rng::seed_from_u64(seed);

        let mut p: [u8; 256] = [0; 256];
        for (i, slot) in p.iter_mut().enumerate() {
            *slot = i as u8;
        }

        // Fisher-Yates from the top down. `next_u32() % (i + 1)` is deterministic
        // (modulo bias is irrelevant — reproducibility is what matters, not
        // perfect uniformity).
        for i in (1..256).rev() {
            let j = (rng.next_u32() % (i as u32 + 1)) as usize;
            p.swap(i, j);
        }

        let mut table = [0u8; 512];
        for i in 0..512 {
            table[i] = p[i & 255];
        }
        Permutation { table }
    }

    /// Permutation lookup. `i` is masked into range, so any integer is valid.
    #[inline]
    pub fn at(&self, i: i32) -> u8 {
        self.table[(i & 511) as usize]
    }

    /// Deterministic jitter in `[0, 1)` for an integer cell coordinate pair.
    ///
    /// Hashes `(cx, cy, salt)` through the permutation table — pure integer
    /// lookups, then a single divide to a fraction. Same inputs always yield the
    /// same value on native and WASM (no transcendentals, no RNG state). Used to
    /// jitter stamp grid centers off their lattice without periodicity.
    #[inline]
    pub fn jitter(&self, cx: i32, cy: i32, salt: i32) -> f32 {
        let h = self.at(cx + self.at(cy + self.at(salt) as i32) as i32);
        h as f32 / 256.0
    }

    /// Deterministic value in `[0, 1)` for a single integer index.
    ///
    /// A 1-D companion to `jitter`: two chained table lookups give a
    /// well-mixed fraction. Used to draw scalar parameters (ellipse offsets,
    /// radii, weights) for the base-mass envelope. Pure integer math.
    #[inline]
    pub fn seeded_f32(&self, index: i32) -> f32 {
        let h = self.at(self.at(index) as i32 + index);
        h as f32 / 256.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn same_seed_same_table() {
        let a = Permutation::from_seed(42);
        let b = Permutation::from_seed(42);
        for i in 0..512 {
            assert_eq!(a.at(i), b.at(i));
        }
    }

    #[test]
    fn different_seed_different_table() {
        let a = Permutation::from_seed(1);
        let b = Permutation::from_seed(2);
        let differs = (0..256).any(|i| a.at(i) != b.at(i));
        assert!(differs, "distinct seeds should produce distinct tables");
    }

    #[test]
    fn table_is_a_permutation_of_0_255() {
        let p = Permutation::from_seed(7);
        let mut seen = [false; 256];
        for i in 0..256 {
            seen[p.at(i) as usize] = true;
        }
        assert!(seen.iter().all(|&s| s), "every value 0..256 must appear once");
    }
}
