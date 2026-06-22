---
title: "feat: Painterly cloud generator MVP — Rust/WASM core + SVG renderer + slider demo"
type: feat
date: 2026-06-22
origin: docs/brainstorms/2026-06-22-painterly-cloud-generator-requirements.md
---

# feat: Painterly Cloud Generator MVP — Rust/WASM core + SVG renderer + slider demo

## Summary

Build the MVP vertical slice of the painterly-clouds generator: a deterministic
Rust core (seed → fBm noise field → iso-contour silhouette → geometry) compiled
to WASM, a framework-agnostic TypeScript renderer that paints the silhouette
with the artist's layered SVG-filter passes, and a Vite demo page with a shape
slider and copy-`{config, seed}`. Done when dragging one slider visibly changes
a single painterly cloud and the copied `{config, seed}` reproduces it
identically.

---

## Problem Frame

The repo is greenfield: a prior Three.js scaffolding attempt established no
working code (zero git commits, empty `src/`/`demo/`/`test/`) and is discarded
here. The brainstorm (see origin) settled WHAT to build — a config+seed-driven
painterly-cloud generator with a noise-threshold silhouette and a layered paint
pipeline. This plan settles HOW for the MVP only.

Two decisions deferred by the brainstorm are resolved by Phase 1 research and
pinned below as KTDs: the **render target** (live SVG filters for the MVP, paint
stage built pluggable so canvas sprite-baking drops in later) and the
**determinism mechanism** (hand-rolled fBm over a ChaCha8 stream rather than the
`noise` crate, which has no cross-version value-stability guarantee). The
multi-cloud sky and the actual npm publish are out of this plan's scope but the
public API is shaped now so neither becomes a breaking change.

---

## Requirements

Carried from origin; R-numbers below are plan-local and map to origin
requirements noted in parentheses.

### Generation core

- R1. Generate one painterly cloud from a noise-field threshold silhouette
  (origin R1).
- R2. Generation is deterministic: same `config` + `seed` produces byte-identical
  geometry across native and WASM builds (origin R6).
- R3. The Rust core compiles to WASM and runs in the browser (origin R5).

### Rendering and look

- R4. Paint the silhouette with the artist steps 1–4 passes (soft base mass →
  lit-edge billows → form fill → value refinement) under a fixed top-right light
  (origin R4).
- R5. The renderer is framework-agnostic and mounts to a container element from
  `config` + `seed` (origin R9).

### Authoring demo

- R6. A demo shape slider visibly changes the cloud's silhouette as dragged
  (origin R2).
- R7. The slider is exposed as intuitively-labeled controls (e.g. "puffiness",
  "detail"), not raw noise math (origin R3).
- R8. The demo can copy the current `{config, seed}` for paste into a consuming
  project (origin R8).

### Config contract

- R9. A typed `config` object expresses the look/generation rules and ranges,
  versioned so future sky fields extend it non-breakingly (origin R7).

---

## Key Technical Decisions

- **Build with `wasm-pack build --target web`, publish the generated `pkg/`.**
  wasm-pack wraps cargo + wasm-bindgen + wasm-opt and emits a `.d.ts` for free
  from `#[wasm_bindgen]` signatures. `--target web` gives an explicit async
  `init()` with no bundler-specific assumptions, unlike `--target bundler` which
  pushes wasm-loading config onto every consumer. (wasm-pack 0.15, wasm-bindgen
  0.2.125; see Sources.)

- **Hide async WASM init behind the renderer's `mount()`.** `mount(container,
  {config, seed})` awaits a memoized one-time init internally, so consumers never
  see the WASM-loading detail. The renderer fetches the `.wasm` itself rather
  than relying on `import "./x.wasm"`, keeping it bundler-agnostic; Vite users
  are pointed at `vite-plugin-wasm` in docs as the optional fast path.

- **Determinism: hand-rolled simplex + fBm over a ChaCha8 stream.** The whole
  value proposition is reproducible seeded art, so we own the determinism
  contract. `ChaCha8Rng` (rand_chacha) is value-stable across platforms;
  `StdRng`/`SmallRng`/`fastrand` are explicitly not portable. The `noise` crate
  has no cross-version value-stability guarantee and open scaling-factor bugs —
  a bugfix would silently change every seeded output. We seed explicitly via
  `seed_from_u64`, so `getrandom`'s `wasm_js` feature is never enabled.

- **Float hygiene for cross-build determinism.** `f32` end-to-end, integer
  permutation table for the noise hash, floats only for interpolation. A
  golden-hash test runs in both `cargo test` (native) and a Node/WASM runner to
  catch any drift; if last-ULP transcendental differences appear, switch the
  hot path to the `libm` crate.

- **Iso-contour via the `contour` crate, SVG path built in TypeScript.** The
  `contour` crate (0.13) solves marching-squares saddle disambiguation and ring
  stitching; we keep its GeoJSON features off. Rust returns ring coordinates;
  TS walks them into the `d` string and applies Catmull-Rom→cubic-Bézier
  smoothing for the soft organic silhouette. This keeps SVG-specific formatting
  out of Rust, which matters because the paint stage is pluggable.

- **WASM↔JS boundary returns structured geometry, not an SVG string.** Return a
  flat `Float32Array` of contour points plus a small metadata object (bbox,
  palette, filter params) via `serde-wasm-bindgen`. Both the SVG renderer and a
  future canvas renderer drive off the same structured data; baking an SVG `d`
  string in Rust would lock us to one backend. Shared-memory views are a
  later perf pass, not the MVP.

- **MVP render target: live SVG filters; paint stage pluggable.** The painterly
  look comes from an SVG filter chain (`feTurbulence type="fractalNoise"` →
  `feDisplacementMap` → `feGaussianBlur` + `feDiffuseLighting`/
  `feSpecularLighting`, `color-interpolation-filters="sRGB"`). Live SVG gives
  the best look with least code and instant slider feedback for a single cloud.
  Filters re-rasterize per change and won't hold framerate for many animated
  clouds, so the paint stage is an interface — canvas sprite-baking implements
  it later for the sky without touching generation or config.

---

## High-Level Technical Design

The MVP is a four-stage pipeline crossing the WASM boundary once per
`{config, seed}`. Generation lives in Rust; paint lives in TS behind a pluggable
interface.

```mermaid
flowchart TB
  subgraph Rust["Rust core (→ WASM)"]
    SEED[seed: u64] --> RNG[ChaCha8 stream]
    RNG --> PERM[permutation table]
    CFG[config: freq, octaves, threshold] --> FBM
    PERM --> FBM[fBm noise field f32]
    FBM --> CONTOUR[contour crate: iso-rings at threshold]
  end
  CONTOUR -->|Float32Array points + meta| BOUNDARY{{serde-wasm-bindgen}}
  subgraph TS["TypeScript renderer"]
    BOUNDARY --> SMOOTH[rings → smoothed d string]
    SMOOTH --> PAINT[PaintStage interface]
    PAINT --> SVG[SvgFilterPaint: steps 1–4 filter chain]
    SVG --> MOUNT[mount to container element]
  end
  CFG -.lives in.-> CONFIGOBJ[(versioned config object)]
  MOUNT --> DEMO[demo: sliders + copy config/seed]
```

The seed feeds both the silhouette RNG and the `feTurbulence seed` so texture is
deterministic too. `PaintStage` is the seam that keeps the render-target choice
out of Rust: `SvgFilterPaint` is the only implementation in this plan.

---

## Output Structure

Expected layout after the MVP (greenfield; the implementer may adjust):

```
Cargo.toml                    # Rust crate manifest (cdylib)
rust/
  src/
    lib.rs                    # #[wasm_bindgen] entry: generate(config, seed)
    rng.rs                    # ChaCha8 stream + permutation table
    noise.rs                  # hand-rolled simplex + fBm
    contour.rs                # field → iso-rings via contour crate
  tests/
    determinism.rs            # golden-hash native test
src/
  index.ts                    # public API: mount(), types
  config.ts                   # versioned Config type + defaults + ranges
  geometry.ts                 # rings → smoothed SVG path d string
  paint/
    PaintStage.ts             # interface
    SvgFilterPaint.ts         # steps 1–4 filter chain
  wasm.ts                     # memoized WASM init wrapper
test/
  config.test.ts
  geometry.test.ts
  determinism.test.ts         # WASM-side golden-hash, matches Rust
demo/
  index.html
  main.ts                     # slider panel, live preview, copy {config, seed}
package.json                  # rewritten: drop three/tsdown, add wasm-pack build
```

`LICENSE`, `.gitignore`, and `docs/` are kept as-is. The old Three.js
`README.md`, `tsconfig.json` `include`/types, empty `src/shaders/`, and the
`three`/`tsdown` parts of `package.json` are removed in U1.

---

## Implementation Units

### U1. Clear scaffolding and rewire the toolchain

- **Goal:** Remove the discarded Three.js scaffolding and set up the
  Rust/WASM + TS/Vite build so later units have a working compile path.
- **Requirements:** R3, R5 (enabling).
- **Dependencies:** none.
- **Files:** `package.json` (rewrite scripts/deps, drop `three`,
  `@types/three`, `tsdown`; add `wasm-pack` build script and `vite-plugin-wasm`
  devDep), `Cargo.toml` (new, `crate-type = ["cdylib"]`), `tsconfig.json`
  (drop Three-era `include`), `README.md` (replace WIP Three.js framing), remove
  `src/shaders/`. Keep `LICENSE`, `.gitignore`, package identity fields
  (`name`, `repository`, `homepage`, `author`, `license`).
- **Approach:** Add `rustup target add wasm32-unknown-unknown` to setup docs
  (target not yet installed locally — see Sources). `npm run build` runs
  `wasm-pack build --target web` then bundles the TS wrapper; `npm run demo`
  stays Vite. Keep `vitest` and `vite` — both reusable.
- **Patterns to follow:** preserve the dual-output `exports` map shape from the
  existing `package.json`; keep kebab-case dated-doc naming.
- **Test scenarios:** Test expectation: none — toolchain/scaffolding only.
  Verification covers it.
- **Verification:** `cargo build --target wasm32-unknown-unknown` succeeds on an
  empty `lib.rs`; `npm run demo` serves a blank Vite page; `npm test` runs
  vitest with zero tests; no `three`/`tsdown` references remain.

### U2. Deterministic seeded RNG + noise field

- **Goal:** Produce a reproducible `f32` fBm field from `config` + `seed`.
- **Requirements:** R1, R2.
- **Dependencies:** U1.
- **Files:** `rust/src/rng.rs`, `rust/src/noise.rs`, `rust/tests/determinism.rs`.
- **Approach:** Seed `ChaCha8Rng::seed_from_u64(seed)`; draw the permutation
  table from that stream. Hand-roll simplex/gradient noise summed over octaves
  (fBm) with `frequency`/`octaves`/`lacunarity`/`gain` from config. Integer math
  in the permutation/hash step; floats only for interpolation.
- **Execution note:** Start with the golden-hash determinism test, then
  implement to satisfy it — the reproducibility contract is the unit's whole
  point.
- **Patterns to follow:** rand_chacha `seed_from_u64`; avoid `StdRng`/`SmallRng`.
- **Test scenarios:**
  - Covers AE2. Same `seed` + same field params → identical field hash across
    two runs in `cargo test`.
  - Covers AE3. Different `seed`, same params → different field hash.
  - Boundary: `octaves = 1` produces a smooth single-frequency field; high
    octaves add detail without NaN/Inf.
  - Field values are finite and within expected `f32` range for representative
    config values.
- **Verification:** `cargo test` golden-hash passes; the reference hash is
  recorded so a later transitive dep bump is caught.

### U3. Iso-contour extraction → ring geometry

- **Goal:** Threshold the field into organic silhouette rings and return them
  across the WASM boundary.
- **Requirements:** R1, R3.
- **Dependencies:** U2.
- **Files:** `rust/src/contour.rs`, `rust/src/lib.rs` (the `#[wasm_bindgen]`
  `generate` entry), `rust/tests/determinism.rs` (extend).
- **Approach:** Feed the field to the `contour` crate's ring extraction at the
  config `threshold` (GeoJSON features off). Return a flat `Float32Array` of
  ring points plus a metadata struct (bbox, ring offsets, palette, filter
  params) via `serde-wasm-bindgen`. No SVG string in Rust.
- **Patterns to follow:** `contour` 0.13 ring API; keep `f32` throughout.
- **Test scenarios:**
  - Covers AE2. Same `{config, seed}` → identical serialized point array.
  - A threshold producing a single closed blob yields one ring; a lower
    threshold producing multiple lobes yields multiple rings.
  - Degenerate: threshold above field max → zero rings (no panic, empty result).
  - Ring point counts and offsets in metadata match the flat array length.
- **Verification:** `cargo test` passes; `wasm-pack build --target web`
  produces a `pkg/` with a typed `generate` signature.

### U4. Versioned config type and WASM init wrapper

- **Goal:** Define the typed, versioned `Config` and a memoized WASM initializer
  the renderer uses.
- **Requirements:** R9, R5 (enabling), R2.
- **Dependencies:** U3.
- **Files:** `src/config.ts`, `src/wasm.ts`, `test/config.test.ts`.
- **Approach:** `Config` carries a `version` field plus look/generation params
  with sensible defaults and documented ranges; shaped so future sky fields
  (count, drift, layout) extend without breaking. `wasm.ts` exposes an async
  memoized `initWasm()` that returns the bound `generate`.
- **Patterns to follow:** TS `strict`; defaults + ranges co-located with the
  type so the slider UI reads ranges from one source.
- **Test scenarios:**
  - Default config validates and carries the current `version`.
  - Out-of-range param values are clamped or rejected per the documented range.
  - `initWasm()` called twice returns the same instance (memoized, single init).
- **Verification:** `npm test` passes; importing `Config` gives full type
  inference.

### U5. Geometry: rings → smoothed SVG path

- **Goal:** Turn WASM ring points into a smooth organic `d` string.
- **Requirements:** R1, R4 (enabling).
- **Dependencies:** U4.
- **Files:** `src/geometry.ts`, `test/geometry.test.ts`.
- **Approach:** Walk each ring `M`/`C`…`Z`, applying Catmull-Rom→cubic-Bézier
  smoothing so the silhouette reads soft rather than polygonal. Pure function:
  points in, `d` string out.
- **Test scenarios:**
  - A known small ring produces a `d` string starting `M`, ending `Z`, with `C`
    segments.
  - Multiple rings produce multiple subpaths in one `d` string.
  - Empty ring set → empty `d` string (no throw).
  - Smoothing is deterministic: same points → same `d`.
- **Verification:** `npm test` passes; rendering the `d` in a scratch SVG shows
  a rounded blob, not a polygon.

### U6. SVG filter paint stage (artist steps 1–4)

- **Goal:** Paint the silhouette with the layered painterly filter chain behind
  a pluggable `PaintStage` interface.
- **Requirements:** R4, R5.
- **Dependencies:** U5.
- **Files:** `src/paint/PaintStage.ts`, `src/paint/SvgFilterPaint.ts`,
  `src/index.ts` (export `mount`), `test/` (paint smoke test).
- **Approach:** `PaintStage` interface takes geometry + metadata + a target
  element. `SvgFilterPaint` builds the `<defs>` filter chain (`feTurbulence`
  fractalNoise seeded from scene seed → `feDisplacementMap` → `feGaussianBlur` +
  `feDiffuseLighting`/`feSpecularLighting` from a fixed top-right
  `feDistantLight`, sRGB interpolation) and the cloud `<g>`. `mount()` wires
  init → generate → paint.
- **Patterns to follow:** filter recipe in Sources; low `baseFrequency` + blur
  for painterly softness; `fractalNoise` not `turbulence`.
- **Test scenarios:**
  - Covers AE1. `mount()` with a config renders an `<svg>` containing a filtered
    `<g>` and the expected filter primitives in `<defs>`.
  - `feTurbulence seed` equals the scene seed (deterministic texture).
  - Re-mounting with a different seed swaps the rendered path.
  - `PaintStage` is satisfied by `SvgFilterPaint` via the interface (a second
    stub implementation type-checks against it).
- **Verification:** demo (U7) shows a recognizably painterly cloud — sunlit top,
  soft body, fuzzy edges — matching `docs/reference/` look.

### U7. Demo authoring page: slider + live preview + copy

- **Goal:** The proof — drag a shape slider, see the cloud change, copy
  `{config, seed}`.
- **Requirements:** R6, R7, R8.
- **Dependencies:** U6.
- **Files:** `demo/index.html`, `demo/main.ts`.
- **Approach:** Render a cloud via `mount()`; a "puffiness"/"detail" slider
  (reading ranges from `config.ts`) maps to noise params and re-generates on
  input; a "copy" button serializes `{config, seed}` to the clipboard. A seed
  field allows regenerate-in-style.
- **Patterns to follow:** reuse `lil-gui` (already a devDep) or a minimal custom
  panel; demo is not part of the published package surface (R10 from origin).
- **Test scenarios:**
  - Covers AE1. Dragging the slider changes the rendered silhouette without a
    full reload (manual/interaction check; logic-level: slider input produces a
    new `config` that yields different geometry).
  - Copy button output round-trips: pasting the copied `{config, seed}` back
    into `mount()` reproduces the same cloud.
  - Changing only the seed yields a different cloud in the same style.
- **Verification:** `npm run demo`, drag the slider → silhouette visibly
  changes; copy → paste reproduces identically. MVP acceptance met.

---

## Scope Boundaries

### In scope

Single painterly cloud; one shape slider; deterministic core; framework-agnostic
SVG renderer; demo authoring page with copy. Artist steps 1–4 under fixed
top-right light.

### Deferred to Follow-Up Work

- Multi-cloud sky: spawning, layout, and drift (origin R11, R12). API shaped now
  so this extends config non-breakingly.
- npm publish / release pipeline. Build produces a publishable `pkg/`, but
  publishing is a later step.
- Canvas sprite-baking paint stage for many animated clouds. `PaintStage`
  interface exists; the canvas implementation is future work and is where the
  SVG-vs-canvas benchmark happens.
- GitHub Pages deploy of the demo.

### Deferred for later (from origin)

- Artist steps 5–6: cool-colored shadow undersides; detail pass (highlights,
  detached wisps, contrails).
- Light-angle / directional-lighting slider.
- Stamped brush-particle texture (origin "Approach C").
- Embeddable editor in the published package (demo-only for now).

### Outside this product's identity (from origin)

- 3D volumetric cloud rendering. This is a 2D painterly generator.

---

## Risks & Dependencies

- **Cross-build float determinism is the top risk.** Native vs WASM
  transcendental functions can differ in the last ULP, breaking byte-identical
  output. Mitigation: `f32` + integer permutation step + the U2 golden-hash test
  running in both runners; escalate to `libm` if drift appears. Validate early
  (U2) before building on top.
- **SVG filter performance** caps the live-SVG approach at a handful of clouds.
  Accepted for the MVP (single cloud); the `PaintStage` seam contains the blast
  radius when the sky lands.
- **Toolchain prerequisite:** `wasm32-unknown-unknown` target and `rustup` are
  not yet installed locally (rustc 1.88 present). U1 must add them.
- **`contour` crate ring output shape** is assumed to map cleanly to a flat
  `Float32Array`; confirm the coordinate type during U3 (it is `f32`).

---

## Sources & Research

- Toolchain/determinism/filter research (this planning session):
  wasm-pack 0.15 / wasm-bindgen 0.2.125; `--target web` + memoized `init()`;
  `ChaCha8Rng` value-stable, `StdRng`/`SmallRng`/`fastrand` not portable;
  `noise` crate lacks value-stability guarantee (hand-roll instead);
  `contour` 0.13 for marching squares; `serde-wasm-bindgen` 0.6.5 for the
  boundary; SVG filter recipe (`feTurbulence` fractalNoise → `feDisplacementMap`
  → blur + diffuse/specular lighting, sRGB).
- Origin requirements: `docs/brainstorms/2026-06-22-painterly-cloud-generator-requirements.md`.
- Look + pipeline references: `docs/reference/artist-process-6step.md` (+ `.jpg`),
  `docs/reference/cloud-pair-wide.png`, `cloud-cluster-streaks.webp`,
  `cloud-single-billow.webp`.
