# Painterly cloud SVG — iteration log

Target: `docs/reference/cloud-pair-wide.png`. Hand-authored static SVG, standalone.

## Rubric (visual judge each round)
1. Two lobed masses (larger left, smaller right), horizontal.
2. Per-lobe volume — each puff reads as a lit sphere (bright top, blue underside).
3. Two-scale cauliflower silhouette (big mass + fine rim lobes).
4. Crevice depth between lobes.
5. Shadow color = saturated sky-blue (NOT grey/violet). Sampled: top `#f8fcff`, underside `#4cabff`–`#6fb4fe`.
6. Scattered detached fragments around/below.
7. Sky: electric blue vertical gradient `#0230ff` → `#3f8cff`.
8. Overall painterly softness (no crisp vector edges).

## Sampled reference colors
- Sky top `#0230ff`, mid `#1b50fe`, bottom `#3f8cff`
- Highlight (brightest) `#eeffff`
- Cloud top `#dcecff`, mid `#8abffe`, underside `#4cabff`

## Iterations

### v1 — initial geometry+filter hybrid
- Sky gradient, two masses of overlapping gradient ellipses, metaball merge
  (blur + alpha-contrast), two-scale displacement edge, 9 fragments, soft-light grain.
- Result: two masses + fragments + sky all present and soft. BUT lobes fused into
  smooth cartoon blobs — no per-lobe volume (rubric 2), no crevices (3), cauliflower
  edge too smooth (3), undersides too pale (5). Metaball merge flattened all lobes
  into one silhouette sharing one gradient, so overlaps are invisible.

### v2 — add form lighting + deepen color
- Add the deferred form pass: mid-freq feTurbulence → luminanceToAlpha →
  feDiffuseLighting (top-light, warm white) clipped to body, blended to add lumpy
  per-lobe shading + crevices. Saturate underside gradient. Strengthen fine
  displacement. Lower grain opacity (was washing the sky top).
- Result: form pass invisible — multiply+screen recovery cancelled out, and
  diffuse-light output was flat mid-grey so it darkened uniformly.

### v3 — soft-light form blend + contrast stretch
- Switch form blend to soft-light (0.5 neutral), feComponentTransfer contrast
  stretch on the lighting, drop recovery.
- Result: OVERCORRECTED. High-contrast random noise turned the whole body into
  uniform sandpaper grain, killed the gradient + volume. Random noise bumps are
  unrelated to lobe placement — wrong tool for per-lobe volume.

### v4 — per-lobe RADIAL gradient (key insight)
- Root cause of v1-v3: one shared gradient + metaball merge flattens lobes into a
  single silhouette. Fix: give EACH lobe its own radialGradient (#lobe), focus
  toward top-left light → bright crown, sky-blue rim. Draw lobes BACK-TO-FRONT so
  front rims overlap rear lobes → blue crevice seams. Drop metaball merge + random
  form lighting; keep only soft blur + two-scale cauliflower displacement. Add a
  multiply wash of the vertical #body gradient for cluster underside shade.
- Result: BIG step. Reads as a field of lit spheres w/ crevices, bright tops,
  shaded undersides. Core structure now matches the reference.

### v5 — match THIS reference's composition
- vs cloud-pair-wide.png: ref masses are FLATTER/horizontal (bumpy-topped ridge,
  not tall cotton-balls), with smaller + more numerous top bumps, a lighter/airier
  translucent body, and the left mass tapers to a thin wispy left tail. v4 puffs
  too big/tall/dark. Flatten masses, shrink+multiply top bumps, lighten body,
  add left/right tails, lift more fragments, soften underside wash (0.45→0.28).
- Result: close match. Flat ridges, small top bumps, blue crevice seams, lit-sphere
  volume, scattered fragments, wispy tails all present. Edges slightly too round.

### v6 — finer torn cauliflower rim (FINAL)
- Fine displacement pass: baseFreq 0.08→0.13/0.11, numOctaves 2→3, scale 9→11;
  coarse freq 0.012→0.014, scale 24→22; blur 2.4→2.
- Result: torn cauliflower rim now reads painterly (verified at 2× — soft, ragged,
  no crisp vector edges). Rubric satisfied. STOPPING — diminishing returns.

## Rubric scorecard (v6)
1. Two lobed masses (larger left, smaller right)   ✓
2. Per-lobe sphere volume                           ✓ (radial #lobe gradient)
3. Two-scale cauliflower silhouette                 ✓ (coarse+fine displacement)
4. Crevice depth between lobes                       ✓ (back-to-front blue rims)
5. Shadow color = sky-blue (not grey/violet)         ✓ (sampled hexes)
6. Scattered detached fragments                      ✓ (12 puffs + tails)
7. Electric-blue vertical sky gradient               ✓
8. Painterly softness, no crisp vector edges         ✓ (blur + grain + torn rim)

### v7 — kill the repeating-circles look (feedback)
- Tell: every lobe shared ONE radial gradient (objectBoundingBox units → identical
  relative highlight spot) and displacement was too gentle to break the round
  outlines; flat interiors gave nothing to hide the tiling.
- Fixes: (a) 4 gradient variants (lobeA–D, varied focus/radius/rim) assigned by
  hand so neighbours differ; (b) per-lobe rotation (±4–18°) so no two outlines
  match; (c) stronger coarse warp (freq 0.014→0.009/0.013, scale 22→40) that
  genuinely deforms outlines into asymmetric lobes; (d) new mid-frequency
  displacement pass (scale 18) that bulges/dents the interior, breaking the smooth
  gradient fill.
- Result: interior repetition gone — top lobes read as varied continuous billows,
  outlines no longer tile as circles (verified at 2× crop). FINAL.

### v8 — interior form volume, attempt 1 (feedback: "middle doesn't show volume")
- Per artist-process-6step steps 3-4: interior was a field of equally-lit discs —
  no directional light, no inter-lobe occlusion through the body, no top→bottom
  falloff. Each lobe had the same centered radial hotspot.
- Added a #form filter NESTED over the rendered cloud: height field from the
  cloud's own SourceAlpha (blurred) → feDiffuseLighting + feSpecularLighting, so
  lighting follows REAL geometry (the fix v2/v3 missed by lighting random noise).
  Strengthened #body multiply wash 0.28→0.5.
- Result: PARTIAL. Got shadow falloff but a hard curved TERMINATOR band, not
  per-lobe shading. Root cause: (a) height-field blur too big (8) → one smooth
  dome → single terminator; (b) lower body was 3 big smooth slabs → no lobes there
  for the lighting to shade.

### v9 — pack the whole mass with clumps + tune form lighting
- Geometry: replaced the big lower slabs with ~22 overlapping rounded clumps per
  mass spanning belly→mid→crown (back-to-front), so the form pass has real bumps +
  crevices to shade through the entire interior, not just the top ridge.
- #form: height-field blur 8→4 (keep per-lobe bumps), diffuse surfaceScale 9→4.5
  (gentle, no hard terminator), specular constant 0.85→0.6.
- Result: interior volumetric. BUT introduced a dark blue-grey HALO ringing the
  whole silhouette (see next).

### v10 — kill the dark edge halo (feedback: "edges are bad, dark shading")
- Cause: #form feDiffuseLighting on the blurred alpha computes outward-tilting
  normals AT the rim → those face away from the light → render dark. Soft-lighting
  that over the body painted a dark grey halo around the entire cloud. The
  reference has the OPPOSITE — clean bright lit rims.
- Fixes: (a) INSET the diffuse shading — feMorphology erode SourceAlpha (radius 8)
  + blur → a core mask, composite the diffuse into THAT, so the form pass only
  touches the interior and the rim keeps the bright body color; (b) lift the
  shadow floor (feComponentTransfer slope ~0.5 / intercept ~0.43) so valleys read
  cool-mid, never grey-black; (c) specular stays on full alpha (a bright rim there
  is desirable). surfaceScale 4.5→4, k2 0.6→0.55.
- Result: dark halo gone — edges clean + bright where cloud meets sky, interior
  valley volume preserved (verified at 2× edge crop + full browser render). FINAL.

## tower.svg — vertical tower variant (target: artist-process-6step.jpg panel 6)
- Same technique stack as cloud.svg (per-lobe radial gradients back-to-front, two-scale
  cauliflower `#puff` edge, nested `#form` lighting, `#body` multiply wash, grain),
  recomposed for the reference's SINGLE TALL CUMULUS TOWER lit from the TOP-RIGHT.
- Recomposition: portrait `viewBox 0 0 900 1150`; one vertical `#tower` clump-stack (wide
  bumpy crown → billowing column) rising out of a flatter horizontal `#bank` along the
  bottom; a few drifting wisps; a faint diagonal contrail line (`#trail` blur) upper-right.
- Light re-aim (vs cloud.svg's top-LEFT): lobe-gradient highlight focus moved to high `fx`
  (top-right); `#form` + specular `feDistantLight azimuth 305→235`. lobeA/C (bright crowns)
  on right/top faces, lobeB/D (deeper rim) on left/underside.
- Tune pass for stronger top-right sun: `#form` diffuse surfaceScale 4→5.5, elevation 42→38,
  and a steeper shadow-floor `feComponentTransfer` (slope ~0.6 / lower intercept) to deepen
  the left/underside value without re-introducing the v10 dark rim halo. Verified at full
  render — column volume + crevices read, edges stay clean and bright. FINAL.
- Render: same as render.sh but `--window-size=900,1150` and point at `tower.svg`.

## Files
- cloud.svg     — horizontal-pair deliverable (self-contained, opens standalone)
- tower.svg     — vertical-tower deliverable for the 6-step reference (out: tower.png)
- preview.html  — side-by-side vs reference
- render.sh     — rasterize to PNG via cached chromium headless shell
- out.png       — current render (out-v10.png = final)
