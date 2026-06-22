# Artist Process — 6-Step Painterly Cloud

Text transcription of the hand-drawn tutorial in
[`artist-process-6step.jpg`](./artist-process-6step.jpg). This is the
procedural pipeline the generator models: each step maps to a render pass.

The other reference images show the target look:

- [`cloud-pair-wide.png`](./cloud-pair-wide.png) — two horizontal clouds with
  scattered detached puff fragments; deep-blue vertical sky gradient.
- [`cloud-cluster-streaks.webp`](./cloud-cluster-streaks.webp) — a streaked
  cluster trailing small fragments.
- [`cloud-single-billow.webp`](./cloud-single-billow.webp) — a single
  horizontal billow mass; bright sunlit tops, blue shadowed underside.

## The six steps

1. **Soft base mass.** A blurry, low-frequency silhouette that establishes the
   cloud's overall volume. No detail yet — just the big shape, soft-edged.
   → Maps to the noise-field threshold contour, blurred.

2. **Lit-edge billows.** White cauliflower lobes drawn along the light-facing
   edge of the mass. The silhouette has **two scales**: the big soft mass *and*
   fine lobe detail on the rim where light hits.
   → Maps to higher-frequency noise detail applied to the lit edge.

3. **Form fill.** The lobes are rendered as rounded forms — white tops, darker
   valleys in the crevices between lobes. The mass reads as 3D volume.

4. **Value refinement.** Smooth gradients across the forms; soft occlusion
   deepens the crevices. Tops stay bright, bodies fall off gradually.

5. **Shadow color.** Cool blue/violet tones on the undersides where the cloud
   body sits in its own shadow. The shadow is not grey — it's colored by the
   sky.

6. **Detail pass.** Final highlights on the brightest lobes, small detached
   wisps around the mass, and atmospheric extras (e.g. a faint contrail).

## How the steps split across scope

- **MVP / v1 render passes:** steps 1–4 (base mass → lit edges → form fill →
  value refinement), with a fixed default light direction (top-right, matching
  the references).
- **Post-MVP:** step 5 (directional cool-shadow color, implying a light-angle
  control) and step 6 (highlights, detached wisps, atmospheric extras).

## Two structural insights the tutorial surfaces

- **A cloud is a layered accumulation, not one shape.** The renderer is a stack
  of passes, not a single fill. This gives a clean seam: the shape parameters
  drive the silhouette (steps 1–2) independently of the lighting passes
  (steps 3–6).
- **Lighting is directional.** Lit edges vs shadowed undersides imply a light
  direction. Fixed in the MVP; a candidate slider later.
