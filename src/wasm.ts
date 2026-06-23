/**
 * Memoized WASM initializer.
 *
 * The Rust core is built with `wasm-pack --target web`, whose generated JS shim
 * exposes an async `init()` and resolves its `.wasm` relative to its own module
 * URL (`import.meta.url`). That is the bundler-agnostic load path: consumers do
 * not need to configure a `.wasm` asset loader, and the renderer never hardcodes
 * a path. `mount()` (see index.ts) awaits {@link initWasm} internally so callers
 * never see the WASM-loading detail.
 *
 * Init is memoized: concurrent and repeat calls share one in-flight promise, so
 * a burst of slider-driven `generate` calls cannot trigger multiple inits.
 */
import init, { generate as wasmGenerate } from "../pkg/painterly_clouds.js";
import type { Config } from "./config.js";

/** Structured geometry returned by the WASM `generate` entry. */
export interface Geometry {
  /** Flat `[x0, y0, x1, y1, ...]` ring points in field-grid space. */
  points: Float32Array | number[];
  /** Point count per ring; prefix-sums index into `points`. */
  ringLengths: Uint32Array | number[];
  /** Field-space bounding box `[minX, minY, maxX, maxY]`. */
  bbox: [number, number, number, number];
  /** Grid size the points live in. */
  resolution: number;
  /** Seed echoed back, for seeding feTurbulence to match. */
  seed: number;
  /** Lobe stamps as a flat `[x0, y0, r0, lit0, nx0, ny0, ...]` array (stride 6)
   *  in field-grid space. The stamp renderer paints each as a soft radial puff;
   *  `lit ∈ [0,1]` marks lit billow crowns, and `(nx, ny)` is the unit outward
   *  surface normal used to shade each billow by the sun direction. */
  stamps: Float32Array | number[];
}

/** The bound generate function: config + seed → geometry. */
export type GenerateFn = (config: Config, seed: number) => Geometry;

let initPromise: Promise<GenerateFn> | null = null;

/**
 * Initialize the WASM module once and return the bound `generate` function.
 * Safe to call repeatedly and concurrently — the first call's promise is reused.
 *
 * @param wasmUrl Optional explicit `.wasm` URL. Omit to use the shim's default
 *   (`import.meta.url`-relative), which is correct for most bundlers.
 */
export function initWasm(wasmUrl?: string | URL): Promise<GenerateFn> {
  if (!initPromise) {
    initPromise = init(wasmUrl ? { module_or_path: wasmUrl } : undefined).then(
      () => {
        return (config: Config, seed: number): Geometry =>
          wasmGenerate(config, seed) as Geometry;
      },
    );
  }
  return initPromise;
}

/**
 * Reset memoized init. Test-only: lets a test exercise the "init twice returns
 * the same instance" guarantee from a clean slate without module reloading.
 */
export function __resetWasmForTests(): void {
  initPromise = null;
}
