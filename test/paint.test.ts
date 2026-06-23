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
    // A handful of (x, y, r, lit) stamps spanning top to bottom. The lower one
    // (y=80) is lit, to prove highlights are gated by `lit`, not by height.
    stamps: [50, 20, 12, 0.9, 30, 50, 14, 0.2, 70, 55, 10, 0.2, 50, 80, 8, 0.85],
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
  it("renders the sky and the cloud gradients", () => {
    const container = document.createElement("div");
    new StampPaint().paint({
      container,
      geometry: squareGeometry(),
      palette: DEFAULT_PALETTE,
    });
    const svg = container.querySelector("svg")!;
    expect(svg).not.toBeNull();
    // shadow + highlight are radial; sky + the two billow body gradients are linear.
    expect(svg.querySelectorAll("radialGradient").length).toBe(2);
    expect(svg.querySelectorAll("linearGradient").length).toBe(3);
  });

  it("stacks base + form layers per stamp plus highlight caps on crowns", () => {
    const container = document.createElement("div");
    new StampPaint().paint({
      container,
      geometry: squareGeometry(),
      palette: DEFAULT_PALETTE,
    });
    const cloud = container.querySelector('[id$="-cloud"]')!;
    const shadow = cloud.querySelectorAll('path[fill*="-shadow"]');
    const body = cloud.querySelectorAll('path[fill*="-body"]');
    const caps = cloud.querySelectorAll('path[fill*="-highlight"]');
    // shadow underlay + a billow form for every stamp (4 each), + a cap per
    // crown (lit >= 0.66). Body is split into -body-lit / -body-shade, both
    // matched by the "-body" substring.
    expect(shadow.length).toBe(4);
    expect(body.length).toBe(4);
    expect(caps.length).toBe(2);
  });

  it("lights crowns by prominence, not height (a low lit stamp gets a cap)", () => {
    // squareGeometry's lit stamps are at y=20 AND y=80; the old height-gated
    // logic would have skipped the y=80 one. With lit-gating, both get a cap.
    const container = document.createElement("div");
    new StampPaint().paint({
      container,
      geometry: squareGeometry(),
      palette: DEFAULT_PALETTE,
    });
    const caps = container.querySelectorAll('[id$="-cloud"] path[fill*="-highlight"]');
    expect(caps.length).toBe(2);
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
    g2.stamps = [40, 40, 20, 0.3];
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
});
