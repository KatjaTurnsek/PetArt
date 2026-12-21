import { atelierState } from "../app/atelierState";
import { COMPOSITION_REFERENCE_WIDTH, type CoverComposition } from "../app/compositionGeometry";
import { drawGroundShadow, getGroundShadowSettings, hasGroundShadow, resetGroundShadowSettings, setGroundShadow, setGroundShadowSettings, singlePetShadowId } from "../app/groundShadow";
import { EMPTY_PREVIEW_IMAGE } from "../app/emptyPreviewImage";

/** Reuse the silhouette-based ground shadow without changing the single-pet crop. */
export function initSinglePetShadow(foreground: HTMLImageElement, onChange: () => void) {
  const details = document.querySelector<HTMLDetailsElement>("#background-shadow")!;
  const enabled = document.querySelector<HTMLInputElement>("#background-shadow-enabled")!;
  const controls = (["offset", "intensity", "depth"] as const).map(key => ({
    key,
    input: document.querySelector<HTMLInputElement>(`#background-shadow-${key}`)!,
    output: document.querySelector<HTMLOutputElement>(`#background-shadow-${key}-value`)!,
  }));
  const layer = document.createElement("img");
  layer.className = "background-single-shadow";
  layer.alt = "";
  layer.hidden = true;
  layer.src = EMPTY_PREVIEW_IMAGE;
  foreground.before(layer);
  let sample: { image: HTMLCanvasElement; left: number; top: number; sourceWidth: number; sourceHeight: number } | null = null;
  let sampleSource = "";
  let lastKey = "";
  let subjectId: string | null = null;

  function syncControls(): void {
    if (!subjectId) return;
    enabled.checked = hasGroundShadow(subjectId, false);
    const settings = getGroundShadowSettings(subjectId);
    for (const { key, input, output } of controls) {
      input.value = String(settings[key]);
      output.textContent = `${input.value}%`;
      input.disabled = !enabled.checked;
    }
  }

  function hide(): void {
    layer.hidden = true;
    details.hidden = true;
    details.open = false;
    subjectId = null;
  }

  function render(crop: CoverComposition | null, available: boolean): void {
    const subject = atelierState.portrait.subjects[0];
    if (!available || !crop || !subject || atelierState.portrait.subjects.length !== 1) {
      hide();
      return;
    }
    const source = foreground.src;
    if (!foreground.complete || !foreground.naturalWidth || foreground.currentSrc !== source) {
      hide();
      return;
    }
    if (sampleSource !== source || !sample) {
      const ratio = Math.min(1, 768 / Math.max(foreground.naturalWidth, foreground.naturalHeight));
      const next = document.createElement("canvas");
      next.width = Math.max(1, Math.round(foreground.naturalWidth * ratio));
      next.height = Math.max(1, Math.round(foreground.naturalHeight * ratio));
      const context = next.getContext("2d", { willReadFrequently: true });
      if (!context) { hide(); return; }
      context.drawImage(foreground, 0, 0, next.width, next.height);
      // The shared shadow renderer expects a pet-sized silhouette, not the
      // full photograph with empty margins above and below the animal.
      const pixels = context.getImageData(0, 0, next.width, next.height).data;
      let left = next.width, top = next.height, right = -1, bottom = -1;
      for (let y = 0; y < next.height; y++) {
        for (let x = 0; x < next.width; x++) {
          if (pixels[(y * next.width + x) * 4 + 3] < 128) continue;
          left = Math.min(left, x); top = Math.min(top, y);
          right = Math.max(right, x); bottom = Math.max(bottom, y);
        }
      }
      if (right < left || bottom < top) { hide(); return; }
      const image = document.createElement("canvas");
      image.width = right - left + 1;
      image.height = bottom - top + 1;
      const cropped = image.getContext("2d");
      if (!cropped) { hide(); return; }
      cropped.drawImage(next, left, top, image.width, image.height, 0, 0, image.width, image.height);
      sample = { image, left, top, sourceWidth: next.width, sourceHeight: next.height };
      sampleSource = source;
      lastKey = "";
    }
    subjectId = singlePetShadowId(subject.id);
    details.hidden = false;
    syncControls();
    if (!enabled.checked) { layer.hidden = true; return; }
    const settings = getGroundShadowSettings(subjectId);
    const key = JSON.stringify([subject.id, crop, settings]);
    if (lastKey !== key) {
      const canvas = document.createElement("canvas");
      // A fixed reference raster keeps the shadow aligned in all cloned previews.
      const factor = Math.min(2, 1200 / Math.max(COMPOSITION_REFERENCE_WIDTH, crop.canvasHeight));
      canvas.width = Math.max(1, Math.round(COMPOSITION_REFERENCE_WIDTH * factor));
      canvas.height = Math.max(1, Math.round(crop.canvasHeight * factor));
      const context = canvas.getContext("2d");
      if (!context) { hide(); return; }
      const sourceLeft = (COMPOSITION_REFERENCE_WIDTH - crop.width) / 2 + crop.offsetX;
      const sourceTop = (crop.canvasHeight - crop.height) / 2 + crop.offsetY;
      const x = sourceLeft + (sample.left + sample.image.width / 2) / sample.sourceWidth * crop.width;
      const y = sourceTop + (sample.top + sample.image.height / 2) / sample.sourceHeight * crop.height;
      drawGroundShadow(context, sample.image, x * factor, y * factor,
        crop.width * factor / sample.sourceWidth, subjectId);
      layer.src = canvas.toDataURL("image/png");
      lastKey = key;
    }
    layer.hidden = false;
  }

  enabled.addEventListener("change", () => {
    if (!subjectId) return;
    setGroundShadow(subjectId, enabled.checked);
    syncControls();
    onChange();
  });
  for (const { key, input } of controls) {
    input.addEventListener("input", () => {
      if (!subjectId) return;
      const settings = getGroundShadowSettings(subjectId);
      settings[key] = Number(input.value);
      setGroundShadowSettings(subjectId, settings);
      onChange();
    });
  }
  details.querySelector("#background-shadow-reset")?.addEventListener("click", () => {
    if (!subjectId) return;
    resetGroundShadowSettings(subjectId);
    onChange();
  });

  // Notify when the actual foreground has decoded, including asynchronous restoration.
  foreground.addEventListener("load", onChange);
  return { details, render, hide };
}
