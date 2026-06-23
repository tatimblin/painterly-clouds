// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { SvgFilterPaint } from "../src/paint/SvgFilterPaint.js";
import { StampPaint } from "../src/paint/StampPaint.js";
import {
  DEFAULT_PALETTE,
  type PaintInput,
  type PaintStage,
} from "../src/paint/PaintStage.js";
import type { Geometry } from "../src/wasm.js";

/** A square-ish ring geometry with a few stamps for painting. */
function squareGeometry(seed = 7): Geometry {
  const ring = [
    [10, 10],
    [90, 12],
    [88, 90],
    [12, 88],
  ];
  const points: number[] = [];
  for (const [x, y] of ring) points.push(x, y);
  return {
    points,
    ringLengths: [ring.length],
    bbox: [10, 10, 90, 90],
    resolution: 100,
    seed,
    // A handful of (x, y, r, lit, nx, ny) stamps spanning top to bottom. The
    // lower one (y=80) is lit, to prove highlights are gated by `lit`, not by
    // height. Normals point up by default (ny<0), so they face away from a sun
    // pointing down the screen.
    stamps: [
      50, 20, 12, 0.9, 0, -1,
      30, 50, 14, 0.2, 0, -1,
      70, 55, 10, 0.2, 0, -1,
      50, 80, 8, 0.85, 0, -1,
    ],
  };
}

function emptyGeometry(): Geometry {
  return {
    points: [],
    ringLengths: [],
    bbox: [0, 0, 0, 0],
    resolution: 100,
    seed: 1,
    stamps: [],
  };
}

describe("SvgFilterPaint", () => {
  it("renders an svg with the painterly filter primitives in defs", () => {
    const container = document.createElement("div");
    const stage = new SvgFilterPaint();
    stage.paint({ container, geometry: squareGeometry(), palette: DEFAULT_PALETTE });

    const svg = container.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg!.querySelector("feTurbulence")).not.toBeNull();
    expect(svg!.querySelector("feDisplacementMap")).not.toBeNull();
    expect(svg!.querySelector("feGaussianBlur")).not.toBeNull();
    expect(svg!.querySelector("feSpecularLighting")).not.toBeNull();
    expect(svg!.querySelector("feDistantLight")).not.toBeNull();
  });

  it("paints a non-empty cloud path for non-empty geometry", () => {
    const container = document.createElement("div");
    new SvgFilterPaint().paint({
      container,
      geometry: squareGeometry(),
      palette: DEFAULT_PALETTE,
    });
    const cloud = container.querySelector('[id$="-cloud"]')!;
    expect(cloud.getAttribute("d")!.length).toBeGreaterThan(0);
    expect(cloud.getAttribute("visibility")).toBe("visible");
  });

  it("seeds feTurbulence from the geometry seed (deterministic texture)", () => {
    const container = document.createElement("div");
    const stage = new SvgFilterPaint();
    stage.paint({ container, geometry: squareGeometry(12345), palette: DEFAULT_PALETTE });
    const turb = container.querySelector("feTurbulence")!;
    expect(turb.getAttribute("seed")).toBe(String(12345 % 65536));
  });

  it("swaps the rendered path when re-painted with different geometry", () => {
    const container = document.createElement("div");
    const stage = new SvgFilterPaint();
    stage.paint({ container, geometry: squareGeometry(), palette: DEFAULT_PALETTE });
    const first = container.querySelector('[id$="-cloud"]')!.getAttribute("d");

    const shifted = squareGeometry();
    shifted.points = shifted.points.map((p, i) => (i % 2 === 0 ? p + 5 : p));
    stage.paint({ container, geometry: shifted, palette: DEFAULT_PALETTE });
    const second = container.querySelector('[id$="-cloud"]')!.getAttribute("d");

    expect(second).not.toBe(first);
  });

  it("hides the cloud and shows an empty marker for empty geometry", () => {
    const container = document.createElement("div");
    const stage = new SvgFilterPaint();
    stage.paint({ container, geometry: emptyGeometry(), palette: DEFAULT_PALETTE });

    const cloud = container.querySelector('[id$="-cloud"]')!;
    const empty = container.querySelector('[id$="-empty"]')!;
    expect(cloud.getAttribute("visibility")).toBe("hidden");
    expect(empty.getAttribute("visibility")).toBe("visible");
  });

  it("dispose removes the svg from the container", () => {
    const container = document.createElement("div");
    const stage = new SvgFilterPaint();
    stage.paint({ container, geometry: squareGeometry(), palette: DEFAULT_PALETTE });
    expect(container.querySelector("svg")).not.toBeNull();
    stage.dispose(container);
    expect(container.querySelector("svg")).toBeNull();
  });
});

describe("PaintStage interface", () => {
  it("is satisfiable by a second implementation (not a dead type alias)", () => {
    // This stub exists to keep the interface honest: if PaintStage ever drifts
    // into an SVG-specific shape, this canvas-shaped stub stops compiling. It is
    // the standing proof that the seam carries a real second consumer (the
    // deferred canvas sprite-baking stage).
    let painted = 0;
    const stub: PaintStage = {
      paint(input: PaintInput) {
        // A canvas stage would read input.container's size + input.geometry +
        // input.palette — exactly what's on the interface.
        void input.geometry.points;
        void input.palette.highlight;
        painted++;
      },
      dispose() {},
    };
    const container = document.createElement("div");
    stub.paint({ container, geometry: squareGeometry(), palette: DEFAULT_PALETTE });
    expect(painted).toBe(1);
  });
});

describe("StampPaint", () => {
  it("renders the sky, the tone-band gradients, and the accent gradient", () => {
    const container = document.createElement("div");
    new StampPaint().paint({
      container,
      geometry: squareGeometry(),
      palette: DEFAULT_PALETTE,
      colorVariety: 1, // 8 bands
    });
    const svg = container.querySelector("svg")!;
    expect(svg).not.toBeNull();
    // 8 tone-band gradients + the sharp-accent gradient are radial; sky linear.
    expect(svg.querySelectorAll('[id*="-band-"]').length).toBe(8);
    expect(svg.querySelectorAll("radialGradient").length).toBe(9);
    expect(svg.querySelector("linearGradient")).not.toBeNull();
  });

  it("paints one flat-tone stroke per stamp, tone chosen by value", () => {
    const container = document.createElement("div");
    new StampPaint().paint({
      container,
      geometry: squareGeometry(),
      palette: DEFAULT_PALETTE,
    });
    const cloud = container.querySelector('[id$="-cloud"]')!;
    // 4 stamps → 4 flat-tone strokes total (painted value, not a 3D gradient),
    // each filled from a quantized tone band.
    const paths = [...cloud.querySelectorAll("path")];
    expect(paths.length).toBe(4);
    for (const p of paths) {
      expect(p.getAttribute("fill")).toMatch(/url\(#.*-band-\d+\)/);
    }
  });

  it("assigns the top crown a lighter band than the low body", () => {
    // Tone follows height + prominence: higher value → higher band index.
    const container = document.createElement("div");
    new StampPaint().paint({
      container,
      geometry: squareGeometry(),
      palette: DEFAULT_PALETTE,
      colorVariety: 1, // 8 bands, so levels spread out
    });
    const cloud = container.querySelector('[id$="-cloud"]')!;
    const levels = [...cloud.querySelectorAll("path")].map((p) =>
      Number(p.getAttribute("fill")!.match(/-band-(\d+)\)/)![1]),
    );
    // squareGeometry's stamps span low (y=80) to high (y=20) value → a spread of
    // band levels, with the brightest above the darkest.
    expect(Math.max(...levels)).toBeGreaterThan(Math.min(...levels));
  });

  it("hides the cloud and shows the empty marker when there are no stamps", () => {
    const container = document.createElement("div");
    new StampPaint().paint({
      container,
      geometry: emptyGeometry(),
      palette: DEFAULT_PALETTE,
    });
    const cloud = container.querySelector('[id$="-cloud"]')!;
    const empty = container.querySelector('[id$="-empty"]')!;
    expect(cloud.getAttribute("visibility")).toBe("hidden");
    expect(empty.getAttribute("visibility")).toBe("visible");
    expect(cloud.querySelectorAll("path").length).toBe(0);
  });

  it("re-painting with different stamps swaps the rendered puffs", () => {
    const container = document.createElement("div");
    const stage = new StampPaint();
    stage.paint({ container, geometry: squareGeometry(), palette: DEFAULT_PALETTE });
    const before = container.querySelector('[id$="-cloud"]')!.innerHTML;

    const g2 = squareGeometry();
    g2.stamps = [40, 40, 20, 0.3, 0, -1];
    stage.paint({ container, geometry: g2, palette: DEFAULT_PALETTE });
    const after = container.querySelector('[id$="-cloud"]')!.innerHTML;
    expect(after).not.toBe(before);
  });

  it("dispose removes the svg", () => {
    const container = document.createElement("div");
    const stage = new StampPaint();
    stage.paint({ container, geometry: squareGeometry(), palette: DEFAULT_PALETTE });
    expect(container.querySelector("svg")).not.toBeNull();
    stage.dispose(container);
    expect(container.querySelector("svg")).toBeNull();
  });

  const floodOpacity = (container: HTMLElement) =>
    Number(
      container.querySelector('[id$="-grain-flood"]')!.getAttribute("flood-opacity"),
    );
  const grainFreq = (container: HTMLElement) =>
    parseFloat(
      container.querySelector('[id$="-grain-turb"]')!.getAttribute("baseFrequency")!,
    );
  const grainSlope = (container: HTMLElement) =>
    Number(container.querySelector('[id$="-grain-ramp"]')!.getAttribute("slope"));

  it("texture (amount) drives grain visibility: 0 = off, >0 = visible", () => {
    const container = document.createElement("div");
    const stage = new StampPaint();
    stage.paint({ container, geometry: squareGeometry(), palette: DEFAULT_PALETTE, texture: 0 });
    expect(floodOpacity(container)).toBe(0);

    stage.paint({ container, geometry: squareGeometry(), palette: DEFAULT_PALETTE, texture: 1 });
    const strong = floodOpacity(container);
    expect(strong).toBeGreaterThan(0.1);

    stage.paint({ container, geometry: squareGeometry(), palette: DEFAULT_PALETTE, texture: 0.5 });
    expect(floodOpacity(container)).toBeLessThan(strong);
    expect(floodOpacity(container)).toBeGreaterThan(0);
  });

  it("grain size maps inverted to baseFrequency (fine = higher freq)", () => {
    const container = document.createElement("div");
    const stage = new StampPaint();
    const base = { container, geometry: squareGeometry(), palette: DEFAULT_PALETTE, texture: 1 };

    stage.paint({ ...base, grainSize: 0 }); // fine sand
    const fine = grainFreq(container);
    stage.paint({ ...base, grainSize: 1 }); // coarse speckle
    const coarse = grainFreq(container);
    expect(fine).toBeGreaterThan(coarse);
  });

  it("grain contrast steepens the alpha ramp (the sand crush)", () => {
    const container = document.createElement("div");
    const stage = new StampPaint();
    const base = { container, geometry: squareGeometry(), palette: DEFAULT_PALETTE, texture: 1 };

    stage.paint({ ...base, grainContrast: 0 });
    const soft = grainSlope(container);
    stage.paint({ ...base, grainContrast: 1 });
    const stark = grainSlope(container);
    expect(stark).toBeGreaterThan(soft);
  });

  it("grain is painted in the configured grain color", () => {
    const container = document.createElement("div");
    new StampPaint().paint({
      container,
      geometry: squareGeometry(),
      palette: DEFAULT_PALETTE,
      texture: 1,
      grainColor: "#abcdef",
    });
    const flood = container.querySelector('[id$="-grain-flood"]')!;
    expect(flood.getAttribute("flood-color")).toBe("#abcdef");
  });

  it("grain is masked to the mid-tones (hump curve, off at black/white)", () => {
    const container = document.createElement("div");
    new StampPaint().paint({
      container,
      geometry: squareGeometry(),
      palette: DEFAULT_PALETTE,
      texture: 1,
    });
    // A feFuncA table "0 1 0" = 0 at black, 1 at mid, 0 at white.
    const tableFunc = [...container.querySelectorAll("feFuncA")].find(
      (f) => f.getAttribute("type") === "table",
    );
    expect(tableFunc?.getAttribute("tableValues")).toBe("0 1 0");
  });

  it("Colors (colorVariety) sets the number of tone bands, not the hue", () => {
    const container = document.createElement("div");
    const stage = new StampPaint();
    const bandCount = () =>
      container.querySelectorAll('[id*="-band-"]').length;

    // 0 → few bands (2, posterized); 1 → many bands (8, smooth).
    stage.paint({ container, geometry: squareGeometry(), palette: DEFAULT_PALETTE, colorVariety: 0 });
    const few = bandCount();
    stage.paint({ container, geometry: squareGeometry(), palette: DEFAULT_PALETTE, colorVariety: 1 });
    const many = bandCount();
    expect(few).toBe(2);
    expect(many).toBe(8);
    expect(many).toBeGreaterThan(few);
  });

  it("each stamp is filled from one of the generated tone bands", () => {
    const container = document.createElement("div");
    new StampPaint().paint({
      container,
      geometry: squareGeometry(),
      palette: DEFAULT_PALETTE,
      colorVariety: 1,
    });
    const cloud = container.querySelector('[id$="-cloud"]')!;
    const paths = [...cloud.querySelectorAll("path")];
    expect(paths.length).toBe(4); // one per stamp
    for (const p of paths) {
      expect(p.getAttribute("fill")).toMatch(/url\(#.*-band-\d+\)/);
    }
  });

  /** A geometry whose stamps carry explicit normals: a top stamp facing up
   *  (away from a downward sun) and a bottom stamp facing down (toward it). */
  function normalGeometry(): Geometry {
    const g = squareGeometry();
    // (x, y, r, lit, nx, ny): top crown faces up (ny=-1), low billow faces
    // down (ny=+1) toward a sun pointing down the screen.
    g.stamps = [
      50, 30, 12, 0.7, 0, -1, // top, faces up → away from a downward sun
      50, 80, 12, 0.7, 0, 1, // bottom, faces down → toward a downward sun
    ];
    return g;
  }

  const bandLevels = (container: HTMLElement): number[] =>
    [...container.querySelectorAll('[id$="-cloud"] path')].map((p) =>
      Number(p.getAttribute("fill")!.match(/-band-(\d+)\)/)![1]),
    );

  it("directional light darkens the sun-away face vs. flat lighting", () => {
    const stage = new StampPaint();
    // A single stamp facing up (ny=-1) — turned away from a downward sun. One
    // stamp isolates the effect from the back-to-front draw order. Sun points
    // straight down the screen (angle 0.25 → +y).
    const g = squareGeometry();
    g.stamps = [50, 50, 12, 0.7, 0, -1];
    const lit = { geometry: g, palette: DEFAULT_PALETTE, colorVariety: 1, sunAngle: 0.25 };

    const flat = document.createElement("div");
    stage.paint({ container: flat, ...lit, lightIntensity: 0 });
    // The body stroke is the first cloud path (shadow accents are appended after).
    const flatBody = bandLevels(flat)[0];

    const sunny = document.createElement("div");
    stage.paint({ container: sunny, ...lit, lightIntensity: 1 });
    const sunnyBody = bandLevels(sunny)[0];

    expect(sunnyBody).toBeLessThan(flatBody);
  });

  it("emits shadow accents only under directional light", () => {
    const stage = new StampPaint();
    const base = { geometry: normalGeometry(), palette: DEFAULT_PALETTE, colorVariety: 1, sunAngle: 0.25 };

    const flat = document.createElement("div");
    stage.paint({ container: flat, ...base, lightIntensity: 0 });
    // Flat: one body path per stamp, no shadow accents.
    expect(flat.querySelectorAll('[id$="-cloud"] path').length).toBe(2);

    const sunny = document.createElement("div");
    stage.paint({ container: sunny, ...base, lightIntensity: 1 });
    // A sun-away billow (the top stamp) adds a shadow accent — a semi-transparent
    // crease (the only paths carrying fill-opacity; body strokes are opaque).
    const cloudPaths = [...sunny.querySelectorAll('[id$="-cloud"] path')];
    expect(cloudPaths.length).toBeGreaterThan(2);
    expect(cloudPaths.some((p) => p.hasAttribute("fill-opacity"))).toBe(true);
  });

  it("at lightIntensity 0 the band levels match the flat baseline", () => {
    const stage = new StampPaint();
    const base = { geometry: squareGeometry(), palette: DEFAULT_PALETTE, colorVariety: 1 };

    const a = document.createElement("div");
    stage.paint({ container: a, ...base }); // no lighting props
    const b = document.createElement("div");
    stage.paint({ container: b, ...base, lightIntensity: 0, sunAngle: 0.6 });

    // With intensity 0 the sun angle is inert — same paint as the legacy look.
    expect(bandLevels(b)).toEqual(bandLevels(a));
  });

  /** The stop-colors of the generated tone bands, low→high. */
  const bandColors = (container: HTMLElement): string[] =>
    [...container.querySelectorAll('[id*="-band-"]')]
      .map((g) => ({
        i: Number(g.id.match(/-band-(\d+)$/)![1]),
        color: g.querySelector("stop")!.getAttribute("stop-color")!,
      }))
      .sort((a, b) => a.i - b.i)
      .map((e) => e.color);

  it("Hue changes the generated band colors", () => {
    const stage = new StampPaint();
    const base = { geometry: squareGeometry(), palette: DEFAULT_PALETTE, colorVariety: 1 };

    const cool = document.createElement("div");
    stage.paint({ container: cool, ...base, hue: 0 });
    const warm = document.createElement("div");
    stage.paint({ container: warm, ...base, hue: 1 });

    // Same band count, but the generated colors differ across the hue range.
    expect(bandColors(cool)).not.toEqual(bandColors(warm));
  });

  it("the generated ramp goes shadow→highlight (dark low band, near-white top)", () => {
    const container = document.createElement("div");
    new StampPaint().paint({
      container,
      geometry: squareGeometry(),
      palette: DEFAULT_PALETTE,
      colorVariety: 1,
    });
    const colors = bandColors(container);
    const lum = (hex: string) => {
      const n = parseInt(hex.slice(1), 16);
      return ((n >> 16) & 255) + ((n >> 8) & 255) + (n & 255);
    };
    // The top band is markedly lighter than the bottom band.
    expect(lum(colors[colors.length - 1])).toBeGreaterThan(lum(colors[0]));
  });

  it("the same hue + seed is deterministic; a different seed varies the palette", () => {
    const stage = new StampPaint();
    const base = { palette: DEFAULT_PALETTE, colorVariety: 1, hue: 0.4 };

    const a = document.createElement("div");
    stage.paint({ container: a, geometry: squareGeometry(7), ...base });
    const a2 = document.createElement("div");
    stage.paint({ container: a2, geometry: squareGeometry(7), ...base });
    // Same seed → identical generated colors.
    expect(bandColors(a)).toEqual(bandColors(a2));

    const b = document.createElement("div");
    stage.paint({ container: b, geometry: squareGeometry(999), ...base });
    // Different seed → subtle per-cloud variation, so the palette shifts.
    expect(bandColors(b)).not.toEqual(bandColors(a));
  });

  it("Tone balance shifts area toward the pale bands (lower = more pale)", () => {
    const stage = new StampPaint();
    const base = { geometry: squareGeometry(), palette: DEFAULT_PALETTE, colorVariety: 1 };

    const even = document.createElement("div");
    stage.paint({ container: even, ...base, toneBalance: 1 }); // identity banding
    const pale = document.createElement("div");
    stage.paint({ container: pale, ...base, toneBalance: 0 }); // strong pale-dominance

    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    // Light-dominant biasing raises values, so stamps land in higher bands.
    expect(mean(bandLevels(pale))).toBeGreaterThan(mean(bandLevels(even)));
  });
});
