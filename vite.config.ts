import { defineConfig } from "vite";
import { resolve } from "node:path";
import wasm from "vite-plugin-wasm";
import topLevelAwait from "vite-plugin-top-level-await";

// Used for both the library build (`vite build`) and the demo dev server
// (`vite demo`, which uses demo/index.html as its root).
//
// Library build: bundles the TS renderer layer from src/index.ts as ESM. The
// wasm-pack `pkg/` (its JS shim + the .wasm) ships alongside in the published
// package (see package.json `files`) and is externalized rather than inlined, so
// the renderer fetches its own `.wasm` at runtime — the bundler-agnostic path.
// The wasm plugins serve the demo; the demo consumes `pkg/` directly.
export default defineConfig({
  plugins: [wasm(), topLevelAwait()],
  build: {
    lib: {
      entry: resolve(__dirname, "src/index.ts"),
      formats: ["es"],
      fileName: () => "index.js",
    },
    outDir: "dist",
    rollupOptions: {
      // Keep the wasm-pack output as a sibling runtime dependency, not inlined.
      external: [/^\.\.\/pkg\//],
    },
  },
});
