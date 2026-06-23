/**
 * WASM-side determinism mirror.
 *
 * The Rust `tests/determinism.rs` golden-hash gate runs natively. This test runs
 * the SAME generation through the actual wasm-pack artifact and hashes the
 * resulting point array with the same FNV-1a, so any native-vs-WASM float drift
 * surfaces here as a mismatch — the dual-runner gate the determinism contract
 * depends on (and that doc review flagged as missing past the field level).
 *
 * Scope: geometry only (the Float32 point array). Painted pixels are not covered
 * — the SVG filter pass is browser-rasterized and only reproducible within one
 * engine.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import init, { generate } from "../pkg/painterly_clouds.js";

/** FNV-1a over the f32 bit patterns — must match Rust `points_hash`. */
function pointsHash(points: ArrayLike<number>): bigint {
  let h = 0xcbf29ce484222325n;
  const mask = 0xffffffffffffffffn;
  const buf = new ArrayBuffer(4);
  const f = new Float32Array(buf);
  const b = new Uint8Array(buf);
  for (let i = 0; i < points.length; i++) {
    f[0] = points[i];
    for (let j = 0; j < 4; j++) {
      h ^= BigInt(b[j]);
      h = (h * 0x100000001b3n) & mask;
    }
  }
  return h;
}

// Mirror of the native golden config (rust/tests/determinism.rs).
const GOLDEN = {
  config: {
    version: 1,
    resolution: 64,
    frequency: 3.0,
    octaves: 5,
    lacunarity: 2.0,
    gain: 0.5,
    threshold: 0.1,
  },
  seed: 1_234_567,
  // Recorded native hashes from rust/tests/determinism.rs.
  pointsHash: 0xaee8b53922d4f244n,
  stampsHash: 0x7489b6735dd66a9bn,
};

beforeAll(async () => {
  const wasmPath = fileURLToPath(
    new URL("../pkg/painterly_clouds_bg.wasm", import.meta.url),
  );
  const bytes = await readFile(wasmPath);
  await init({ module_or_path: bytes });
});

describe("WASM generate determinism", () => {
  it("same {config, seed} produces an identical point array", () => {
    const a = generate(GOLDEN.config, GOLDEN.seed) as { points: Float32Array };
    const b = generate(GOLDEN.config, GOLDEN.seed) as { points: Float32Array };
    expect(pointsHash(a.points)).toBe(pointsHash(b.points));
  });

  it("a different seed produces a different point array", () => {
    const a = generate(GOLDEN.config, GOLDEN.seed) as { points: Float32Array };
    const b = generate(GOLDEN.config, GOLDEN.seed + 1) as { points: Float32Array };
    expect(pointsHash(a.points)).not.toBe(pointsHash(b.points));
  });

  it("matches the native golden hash (no native-vs-WASM float drift)", () => {
    const g = generate(GOLDEN.config, GOLDEN.seed) as { points: Float32Array };
    expect(pointsHash(g.points)).toBe(GOLDEN.pointsHash);
  });

  it("stamp array matches the native golden hash (native-vs-WASM)", () => {
    const g = generate(GOLDEN.config, GOLDEN.seed) as { stamps: Float32Array };
    expect(pointsHash(g.stamps)).toBe(GOLDEN.stampsHash);
  });

  it("produces real geometry for the default-ish config", () => {
    const g = generate(GOLDEN.config, GOLDEN.seed) as {
      points: Float32Array;
      ringLengths: Uint32Array;
    };
    expect(g.points.length).toBeGreaterThan(0);
    expect(g.ringLengths.length).toBeGreaterThan(0);
    const total = Array.from(g.ringLengths).reduce((a, b) => a + b, 0);
    expect(total * 2).toBe(g.points.length);
  });
});
