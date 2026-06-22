# painterly-clouds

A Rust/WASM generator for **painterly clouds** — soft, hand-painted-looking clouds
rendered as SVG. Deterministic and config + seed driven: the same `{ config, seed }`
reproduces the same cloud anywhere. Bring your own scene.

> 🚧 Early development. The MVP renders a single procedurally-generated painterly
> cloud you can reshape with a slider; a multi-cloud "sky" comes later.

## How it works

A deterministic Rust core (compiled to WebAssembly) turns a seed into an organic
cloud silhouette: a seeded noise field is thresholded into a contour. A
framework-agnostic TypeScript renderer then paints that silhouette with a layered
SVG-filter pipeline modeled on how an artist paints clouds — soft base mass, lit-edge
billows, form fill, value refinement. See [`docs/reference/`](docs/reference/) for the
target look and the artist process the pipeline follows.

## Development

```bash
npm install
npm run demo        # authoring page: live preview + sliders + copy {config, seed}
npm test            # TypeScript renderer tests (vitest)
npm run test:rust   # Rust core tests (cargo)
npm run build       # build the WASM core + the publishable package
```

The Rust core requires the `wasm32-unknown-unknown` target and
[`wasm-pack`](https://rustwasm.github.io/wasm-pack/):

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-pack   # or use the official installer script
```

### Consuming (planned)

The published package exports a framework-agnostic renderer that mounts to a
container element from a copied `{ config, seed }`. The slider/editor lives in the
demo page only — it is the authoring tool, not part of the shipped package.

## License

MIT © Tristan Timblin
