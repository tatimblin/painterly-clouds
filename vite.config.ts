import { defineConfig } from "vite";
import wasm from "vite-plugin-wasm";
import topLevelAwait from "vite-plugin-top-level-await";

// Shared config for both the library build and the demo dev server.
// The wasm plugins let Vite consume the wasm-pack `pkg/` output during the demo;
// the published package fetches its own `.wasm` (see src/wasm.ts) to stay
// bundler-agnostic for consumers.
export default defineConfig({
  plugins: [wasm(), topLevelAwait()],
});
