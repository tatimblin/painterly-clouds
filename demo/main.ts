/**
 * painterly-clouds authoring demo.
 *
 * This is the authoring tool — NOT part of the published package. It drives the
 * package's `mount()` from a small custom control panel and lets you copy the
 * resulting `{ config, seed }` to paste into a real project.
 *
 * A custom panel (not lil-gui) is deliberate: lil-gui exposes raw numeric noise
 * params, which is exactly the "raw noise math" the design brief rules out. The
 * panel here exposes two intuitively-labeled controls (Puffiness, Detail).
 */
import {
  applyControls,
  controlsFromConfig,
  defaultConfig,
  mount,
  type CloudHandle,
  type Config,
  type Controls,
} from "../src/index.js";

const stage = document.getElementById("stage") as HTMLElement;
const cloudEl = document.getElementById("cloud") as HTMLElement;
const controlsEl = document.getElementById("controls") as HTMLFieldSetElement;

const puffinessEl = document.getElementById("puffiness") as HTMLInputElement;
const detailEl = document.getElementById("detail") as HTMLInputElement;
const colorsEl = document.getElementById("colors") as HTMLInputElement;
const hueEl = document.getElementById("hue") as HTMLInputElement;
const toneBalanceEl = document.getElementById("tone-balance") as HTMLInputElement;
const textureEl = document.getElementById("texture") as HTMLInputElement;
const grainSizeEl = document.getElementById("grain-size") as HTMLInputElement;
const grainContrastEl = document.getElementById("grain-contrast") as HTMLInputElement;
const grainColorEl = document.getElementById("grain-color") as HTMLInputElement;
const lightIntensityEl = document.getElementById("light-intensity") as HTMLInputElement;
const sunAngleEl = document.getElementById("sun-angle") as HTMLInputElement;
const puffinessVal = document.getElementById("puffiness-val") as HTMLElement;
const detailVal = document.getElementById("detail-val") as HTMLElement;
const colorsVal = document.getElementById("colors-val") as HTMLElement;
const hueVal = document.getElementById("hue-val") as HTMLElement;
const toneBalanceVal = document.getElementById("tone-balance-val") as HTMLElement;
const textureVal = document.getElementById("texture-val") as HTMLElement;
const grainSizeVal = document.getElementById("grain-size-val") as HTMLElement;
const grainContrastVal = document.getElementById("grain-contrast-val") as HTMLElement;
const lightIntensityVal = document.getElementById("light-intensity-val") as HTMLElement;
const sunAngleVal = document.getElementById("sun-angle-val") as HTMLElement;
const seedEl = document.getElementById("seed") as HTMLInputElement;
const reseedEl = document.getElementById("reseed") as HTMLButtonElement;
const copyEl = document.getElementById("copy") as HTMLButtonElement;
const presetOvercastEl = document.getElementById("preset-overcast") as HTMLButtonElement;
const presetLowSunEl = document.getElementById("preset-lowsun") as HTMLButtonElement;
const presetTopSunEl = document.getElementById("preset-topsun") as HTMLButtonElement;

// --- demo state --------------------------------------------------------------

// The package default is intensity 0 (flat top-lit), but the demo opens with a
// gentle low sun so the directional shading is visible out of the box.
let controls: Controls = { ...controlsFromConfig(defaultConfig()), lightIntensity: 0.6, sunAngle: 0.28 };
// grainColor is a string, not a numeric Control — tracked separately.
let grainColor: string = defaultConfig().grainColor;
let seed = 1;
let handle: CloudHandle | null = null;

/** Current config derived from the live controls + the grain color. */
function currentConfig(): Config {
  return { ...applyControls(defaultConfig(), controls), grainColor };
}

/** Sync slider thumbs + readouts to the current control values. */
function syncInputs(): void {
  puffinessEl.value = String(controls.puffiness);
  detailEl.value = String(controls.detail);
  colorsEl.value = String(controls.colorVariety);
  hueEl.value = String(controls.hue);
  toneBalanceEl.value = String(controls.toneBalance);
  textureEl.value = String(controls.texture);
  grainSizeEl.value = String(controls.grainSize);
  grainContrastEl.value = String(controls.grainContrast);
  puffinessVal.textContent = controls.puffiness.toFixed(2);
  detailVal.textContent = controls.detail.toFixed(2);
  colorsVal.textContent = controls.colorVariety.toFixed(2);
  hueVal.textContent = controls.hue.toFixed(2);
  toneBalanceVal.textContent = controls.toneBalance.toFixed(2);
  textureVal.textContent = controls.texture.toFixed(2);
  grainSizeVal.textContent = controls.grainSize.toFixed(2);
  grainContrastVal.textContent = controls.grainContrast.toFixed(2);
  lightIntensityEl.value = String(controls.lightIntensity);
  sunAngleEl.value = String(controls.sunAngle);
  lightIntensityVal.textContent = controls.lightIntensity.toFixed(2);
  sunAngleVal.textContent = controls.sunAngle.toFixed(2);
  grainColorEl.value = grainColor;
  seedEl.value = String(seed);
}

/** Re-render the cloud from current state. Latest-wins is handled by mount(). */
function render(): void {
  handle?.update({ config: currentConfig(), seed });
}

// --- control wiring ----------------------------------------------------------

puffinessEl.addEventListener("input", () => {
  controls = { ...controls, puffiness: Number(puffinessEl.value) };
  puffinessVal.textContent = controls.puffiness.toFixed(2);
  render();
});

detailEl.addEventListener("input", () => {
  controls = { ...controls, detail: Number(detailEl.value) };
  detailVal.textContent = controls.detail.toFixed(2);
  render();
});

colorsEl.addEventListener("input", () => {
  controls = { ...controls, colorVariety: Number(colorsEl.value) };
  colorsVal.textContent = controls.colorVariety.toFixed(2);
  render();
});

hueEl.addEventListener("input", () => {
  controls = { ...controls, hue: Number(hueEl.value) };
  hueVal.textContent = controls.hue.toFixed(2);
  render();
});

toneBalanceEl.addEventListener("input", () => {
  controls = { ...controls, toneBalance: Number(toneBalanceEl.value) };
  toneBalanceVal.textContent = controls.toneBalance.toFixed(2);
  render();
});

textureEl.addEventListener("input", () => {
  controls = { ...controls, texture: Number(textureEl.value) };
  textureVal.textContent = controls.texture.toFixed(2);
  render();
});

grainSizeEl.addEventListener("input", () => {
  controls = { ...controls, grainSize: Number(grainSizeEl.value) };
  grainSizeVal.textContent = controls.grainSize.toFixed(2);
  render();
});

grainContrastEl.addEventListener("input", () => {
  controls = { ...controls, grainContrast: Number(grainContrastEl.value) };
  grainContrastVal.textContent = controls.grainContrast.toFixed(2);
  render();
});

grainColorEl.addEventListener("input", () => {
  grainColor = grainColorEl.value;
  render();
});

lightIntensityEl.addEventListener("input", () => {
  controls = { ...controls, lightIntensity: Number(lightIntensityEl.value) };
  lightIntensityVal.textContent = controls.lightIntensity.toFixed(2);
  render();
});

sunAngleEl.addEventListener("input", () => {
  controls = { ...controls, sunAngle: Number(sunAngleEl.value) };
  sunAngleVal.textContent = controls.sunAngle.toFixed(2);
  render();
});

// Lighting presets just move the two sliders — UI sugar, no new config surface.
function applyPreset(lightIntensity: number, sunAngle: number): void {
  controls = { ...controls, lightIntensity, sunAngle };
  syncInputs();
  render();
}
presetOvercastEl.addEventListener("click", () => applyPreset(0, controls.sunAngle));
presetLowSunEl.addEventListener("click", () => applyPreset(0.8, 0.28));
presetTopSunEl.addEventListener("click", () => applyPreset(0.6, 0.75));

// Seed commits on change (blur / Enter), not per keystroke, and is validated to
// a non-negative integer — typing mid-number never fires a half-baked re-gen.
seedEl.addEventListener("change", () => {
  const parsed = Math.floor(Number(seedEl.value));
  seed = Number.isFinite(parsed) && parsed >= 0 ? parsed : seed;
  seedEl.value = String(seed);
  render();
});

reseedEl.addEventListener("click", () => {
  seed = Math.floor(Math.random() * 1_000_000);
  seedEl.value = String(seed);
  render();
});

// Clipboard copy with explicit success/failure feedback (design review).
copyEl.addEventListener("click", async () => {
  const payload = JSON.stringify({ config: currentConfig(), seed }, null, 2);
  try {
    await navigator.clipboard.writeText(payload);
    flashCopy("ok", "Copied!");
  } catch {
    // Clipboard can fail on non-HTTPS / permission denial — say so, don't fail
    // silently. The payload is logged so the user can still grab it.
    console.warn("Clipboard write failed. Config + seed:\n" + payload);
    flashCopy("err", "Copy failed — see console");
  }
});

function flashCopy(state: "ok" | "err", label: string): void {
  const original = "Copy config + seed";
  copyEl.dataset.state = state;
  copyEl.textContent = label;
  setTimeout(() => {
    copyEl.dataset.state = "";
    copyEl.textContent = original;
  }, 1600);
}

// --- boot --------------------------------------------------------------------

async function boot(): Promise<void> {
  syncInputs();
  // Controls stay disabled and the stage shows "Initializing…" until the WASM
  // core has loaded and the first cloud has painted (design-review loading state).
  handle = await mount(cloudEl, { config: currentConfig(), seed });
  stage.dataset.loading = "false";
  controlsEl.disabled = false;
}

boot().catch((err) => {
  stage.dataset.loading = "false";
  stage.textContent = "Failed to initialize the cloud generator. See console.";
  console.error(err);
});
