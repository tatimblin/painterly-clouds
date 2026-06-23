import { describe, it, expect } from "vitest";
import {
  geometryToPath,
  ringToSubpath,
  splitRings,
} from "../src/geometry.js";
import type { Geometry } from "../src/wasm.js";

/** Build a Geometry from per-ring point lists. */
function geom(rings: number[][][]): Geometry {
  const points: number[] = [];
  const ringLengths: number[] = [];
  for (const ring of rings) {
    ringLengths.push(ring.length);
    for (const [x, y] of ring) points.push(x, y);
  }
  return {
    points,
    ringLengths,
    bbox: [0, 0, 1, 1],
    resolution: 32,
    seed: 1,
    stamps: [],
  };
}

const square = [
  [0, 0],
  [4, 0],
  [4, 4],
  [0, 4],
];

describe("splitRings", () => {
  it("splits a flat point array by ring lengths", () => {
    const g = geom([square, [[1, 1], [2, 1], [2, 2]]]);
    const rings = splitRings(g);
    expect(rings).toHaveLength(2);
    expect(rings[0]).toHaveLength(4);
    expect(rings[1]).toHaveLength(3);
    expect(rings[0][1]).toEqual([4, 0]);
  });
});

describe("ringToSubpath", () => {
  it("produces a closed cubic subpath starting with M and ending with Z", () => {
    const d = ringToSubpath(square.map(([x, y]) => [x, y] as const));
    expect(d.startsWith("M ")).toBe(true);
    expect(d.trimEnd().endsWith("Z")).toBe(true);
    expect(d).toContain(" C ");
  });

  it("returns empty string for a degenerate ring (<3 points)", () => {
    expect(ringToSubpath([[0, 0], [1, 1]])).toBe("");
  });

  it("emits one cubic segment per ring point (closed loop)", () => {
    const d = ringToSubpath(square.map(([x, y]) => [x, y] as const));
    const cubics = (d.match(/ C /g) ?? []).length;
    expect(cubics).toBe(square.length);
  });
});

describe("geometryToPath", () => {
  it("concatenates multiple rings into multiple subpaths", () => {
    const g = geom([square, square.map(([x, y]) => [x + 10, y + 10])]);
    const d = geometryToPath(g);
    const moves = (d.match(/M /g) ?? []).length;
    expect(moves).toBe(2);
  });

  it("returns empty string for empty geometry (no rings), no throw", () => {
    const g = geom([]);
    expect(geometryToPath(g)).toBe("");
  });

  it("drops degenerate rings but keeps valid ones", () => {
    const g = geom([square, [[0, 0], [1, 0]]]);
    const d = geometryToPath(g);
    expect((d.match(/M /g) ?? []).length).toBe(1);
  });

  it("is deterministic: same points produce the same d string", () => {
    const g = geom([square]);
    expect(geometryToPath(g)).toBe(geometryToPath(g));
  });
});
