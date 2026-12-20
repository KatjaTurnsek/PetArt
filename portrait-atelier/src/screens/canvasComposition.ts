import { initMultiPetComposition } from "./multiPetComposition";
import { atelierState } from "../app/atelierState";
import { COMPOSITION_REFERENCE_WIDTH, getCoverComposition } from "../app/compositionGeometry";

const MIN_ZOOM = 1;
const MAX_ZOOM = 3;

/**
 * Keeps a number within a defined range.
 */
function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

/**
 * Allows customers to drag and zoom their photograph
 * inside the selected canvas.
 */
export function initCanvasComposition(): void {
  const preview = document.querySelector<HTMLElement>("#size-preview-second");

  const controls = document.querySelector<HTMLElement>("#canvas-composition-controls");

  const zoomSlider = document.querySelector<HTMLInputElement>("#composition-zoom");

  const zoomValue = document.querySelector<HTMLOutputElement>("#composition-zoom-value");

  const resetButton = document.querySelector<HTMLButtonElement>("#composition-reset");

  if (!preview || !controls || !zoomSlider || !zoomValue || !resetButton) {
    throw new Error("Canvas composition controls not found");
  }

  const composition = atelierState.composition;

  const elements = {
    preview,
    controls,
    zoomSlider,
    zoomValue,
    resetButton,
  };

  let activeImage: HTMLImageElement | null = null;

  let dragging = false;

  let dragStartX = 0;
  let dragStartY = 0;

  let initialOffsetX = 0;
  let initialOffsetY = 0;

  /**
   * Finds the photograph currently displayed
   * inside the selected canvas.
   */
  function getImage(): HTMLImageElement | null {
    return elements.preview.querySelector<HTMLImageElement>(".size-preview-image");
  }

  /** Apply one reference crop, independent of the displayed canvas size. */
  function renderComposition(): void {
    const image = getImage();
    if (!image || !elements.preview.classList.contains("is-composition-active")) return;
    const width = elements.preview.clientWidth;
    const height = elements.preview.clientHeight;
    if (width <= 0 || height <= 0) return;
    const selected = atelierState.canvas;
    const ratio = selected.width && selected.height ? selected.width / selected.height : width / height;
    const crop = getCoverComposition(ratio, image.naturalWidth, image.naturalHeight, composition.zoom, composition.offsetX, composition.offsetY);
    if (!crop) return;
    composition.offsetX = crop.offsetX;
    composition.offsetY = crop.offsetY;
    applyCrop(elements.preview, image, crop);

    const comparison = document.querySelector<HTMLElement>("#size-preview-first");
    const comparisonImage = comparison?.querySelector<HTMLImageElement>(".size-preview-image");
    if (comparison && comparisonImage && comparison.clientWidth > 0 && comparison.clientHeight > 0) {
      const alternative = getCoverComposition(comparison.clientWidth / comparison.clientHeight,
        image.naturalWidth, image.naturalHeight, composition.zoom, composition.offsetX, composition.offsetY);
      if (alternative) {
        comparison.classList.add("is-composition-comparison");
        applyCrop(comparison, comparisonImage, alternative);
      }
    }
    elements.zoomSlider.value = String(clamp(Number(composition.zoom) || MIN_ZOOM, MIN_ZOOM, MAX_ZOOM));
    elements.zoomValue.textContent = `${Math.round(Number(elements.zoomSlider.value) * 100)}%`;
  }

  function applyCrop(container: HTMLElement, image: HTMLImageElement, crop: NonNullable<ReturnType<typeof getCoverComposition>>): void {
    const scaleX = container.clientWidth / COMPOSITION_REFERENCE_WIDTH;
    const scaleY = container.clientHeight / crop.canvasHeight;
    image.style.width = `${crop.width * scaleX}px`;
    image.style.height = `${crop.height * scaleY}px`;
    image.style.transform = `translate(calc(-50% + ${crop.offsetX * scaleX}px), calc(-50% + ${crop.offsetY * scaleY}px))`;
  }

  /**
   * Makes composition controls available when
   * both a photograph and canvas size exist.
   */
  function refreshComposition(): void {
    const image = getImage();

    document.querySelector("#size-preview-first")?.classList.remove("is-composition-comparison");
    // Multi-pet editing is handled by its own Konva canvas.
    if (atelierState.portrait.subjects.length > 1) {
      elements.controls.hidden = true;
      elements.preview.classList.remove("is-composition-active");
      activeImage = null;
      return;
    }

    const ready = Boolean(
      image &&
        atelierState.portrait.photo &&
        atelierState.canvas.sizeId !== null &&
        !elements.preview.classList.contains("is-unselected")
    );

    elements.controls.hidden = !ready;

    elements.preview.classList.toggle("is-composition-active", ready);

    if (!ready || !image) {
      activeImage = null;
      return;
    }

    if (image !== activeImage) {
      activeImage = image;

      if (!image.complete) {
        image.addEventListener("load", renderComposition, { once: true });
      }
    }

    renderComposition();
  }

  /**
   * Begin dragging the photograph.
   */
  elements.preview.addEventListener("pointerdown", (event) => {
    const mobile = window.matchMedia("(max-width: 899px)").matches;
    if (mobile && !elements.preview.closest(".mobile-composition-finetune[open]")) return;
    if (event.button !== 0 || !elements.preview.classList.contains("is-composition-active")) {
      return;
    }

    dragging = true;

    dragStartX = event.clientX;
    dragStartY = event.clientY;

    initialOffsetX = composition.offsetX;

    initialOffsetY = composition.offsetY;

    elements.preview.setPointerCapture(event.pointerId);

    elements.preview.classList.add("is-dragging");
  });

  /**
   * Move the photograph while dragging.
   */
  elements.preview.addEventListener("pointermove", (event) => {
    if (!dragging) {
      return;
    }

    const width = elements.preview.clientWidth;
    if (!width) return;
    const unitsPerPixel = COMPOSITION_REFERENCE_WIDTH / width;
    composition.offsetX = initialOffsetX + (event.clientX - dragStartX) * unitsPerPixel;
    composition.offsetY = initialOffsetY + (event.clientY - dragStartY) * unitsPerPixel;

    renderComposition();
  });

  /**
   * Stop dragging.
   */
  function stopDragging(): void {
    dragging = false;

    elements.preview.classList.remove("is-dragging");
  }

  elements.preview.addEventListener("pointerup", stopDragging);

  elements.preview.addEventListener("pointercancel", stopDragging);

  elements.preview.addEventListener("lostpointercapture", stopDragging);

  /**
   * Change the photograph's zoom level.
   */
  elements.zoomSlider.addEventListener("input", () => {
    composition.zoom = clamp(Number(elements.zoomSlider.value), MIN_ZOOM, MAX_ZOOM);

    renderComposition();
  });

  /**
   * Restore the centred composition.
   */
  elements.resetButton.addEventListener("click", () => {
    composition.zoom = MIN_ZOOM;
    composition.offsetX = 0;
    composition.offsetY = 0;

    renderComposition();
  });

  /**
   * Reapply the composition when size,
   * shape or preview mode changes.
   */
  document.addEventListener("atelier:size-changed", refreshComposition);

  document.addEventListener("atelier:shape-changed", refreshComposition);

  document.addEventListener("atelier:canvas-screen-opened", refreshComposition);

  // IMPORTANT:
  // This event fires after canvasSizePreview.ts
  // replaces the photograph elements.
  document.addEventListener("atelier:preview-updated", refreshComposition);

  /**
   * Recalculate when the displayed canvas
   * changes size.
   */
  const resizeObserver = new ResizeObserver(() => {
    renderComposition();
  });

  resizeObserver.observe(elements.preview);

  refreshComposition();
  initMultiPetComposition();
}
