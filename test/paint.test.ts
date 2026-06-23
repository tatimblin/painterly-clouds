// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { SvgFilterPaint } from "../src/paint/SvgFilterPaint.js";
import {
  DEFAULT_PALETTE,
  type PaintInput,
  type PaintStage,
} from "../src/paint/PaintStage.js";
import type { Geometry } from "../src/wasm.js";

/** A square-ish ring geometry for painting. */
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
  };
}

function emptyGeometry(): Geometry {
  return { points: [], ringLengths: [], bbox: [0, 0, 0, 0], resolution: 100, seed: 1 };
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
