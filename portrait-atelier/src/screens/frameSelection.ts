import { atelierState } from "../app/atelierState";
import { drawPictureFrame, type FrameStyle } from "../app/frameRendererV2";
import { getFramePreviewThickness } from "../app/frameDefinitions";
import { t, type TranslationKey } from "../i18n";

const FRAME_STORAGE_KEY = "portrait-atelier-frame-v1";
const FRAME_STYLES: FrameStyle[] = [
  "none",
  "rustic",
  "antique-gold",
  "natural-wood",
  "soft-white", "dark-walnut", "classic-black",
];
const FRAME_KEYS: Record<FrameStyle, TranslationKey> = { none: "frameNone", rustic: "frameRustic", "antique-gold": "frameGold", "natural-wood": "frameNatural", "soft-white": "frameWhite", "dark-walnut": "frameWalnut", "classic-black": "frameBlack" };

/** Step 5: frame-only visualisation. Frame assets are never included in portrait uploads. */
export function initFrameSelection(): void {
  const previewHost = document.querySelector<HTMLElement>("#frame-visualiser");
  const artworkHost = document.querySelector<HTMLElement>("#frame-artwork");
  const stage = document.querySelector<HTMLElement>("#frame-stage");
  const canvas = document.querySelector<HTMLCanvasElement>("#frame-overlay");
  const status = document.querySelector<HTMLElement>("#frame-feedback");
  const buttons = Array.from(
    document.querySelectorAll<HTMLButtonElement>("[data-frame-style]"),
  );
  if (
    !previewHost || !artworkHost || !stage || !canvas || !status ||
    buttons.length !== FRAME_STYLES.length
  ) {
    throw new Error("Frame selection elements not found.");
  }

  const elements = { previewHost, artworkHost, stage, canvas, status };

  let selected: FrameStyle = "none";
  let drawId = 0;

  // State already has a framing.selectedFrame field. The saved choice is also stored
  // separately because existing Atelier choice storage may not yet cover Step 5.
  try {
    const saved = window.localStorage.getItem(FRAME_STORAGE_KEY);
    if (saved && FRAME_STYLES.includes(saved as FrameStyle)) {
      selected = saved as FrameStyle;
    }
  } catch {
    /* Browsers may block storage in privacy mode. */
  }
  const currentChoice = atelierState.framing.selectedFrame;
  if (currentChoice && FRAME_STYLES.includes(currentChoice as FrameStyle)) {
    selected = currentChoice as FrameStyle;
  }
  atelierState.framing.selectedFrame = selected === "none" ? null : selected;

  function cloneBackgroundPreview(): void {
    const source = document.querySelector<HTMLElement>(
      "#background-live-preview",
    );
    if (!source) {
      elements.status.textContent = t("frameMissing");
      return;
    }
    // Clone the already prepared layered preview. This preserves graduated blur,
    // scenery transformations, backgrounds, transparent pets and ground shadows.
    // Do not copy IDs: the live Step 4 view must remain the only target of its controls.
    const clone = source.cloneNode(true) as HTMLElement;
    clone.querySelectorAll<HTMLElement>("[id]").forEach((node) =>
      node.removeAttribute("id")
    );
    clone.removeAttribute("id");
    clone.classList.remove("is-background-draggable");
    clone.style.width = "100%";
    clone.style.maxWidth = "none";
    clone.style.height = "auto";
    clone.style.margin = "0";
    clone.style.aspectRatio = source.style.aspectRatio || "4 / 5";
    // Fit the complete painting (including its frame) within the visible viewport.
    // The width is recalculated by CSS when the canvas shape or screen size changes.
    const canvasRatio = Number(source.style.aspectRatio) ||
      (atelierState.canvas.width && atelierState.canvas.height
        ? atelierState.canvas.width / atelierState.canvas.height
        : atelierState.canvas.shape === "landscape"
        ? 1.25
        : atelierState.canvas.shape === "square"
        ? 1
        : 0.8);
    elements.stage.style.setProperty(
      "--frame-artwork-ratio",
      String(Math.min(4, Math.max(0.25, canvasRatio))),
    );
    clone.setAttribute("aria-label", t("canvasComposition"));
    elements.artworkHost.replaceChildren(clone);
  }

  async function drawFrame(): Promise<void> {
    const current = ++drawId;
    const stageWidth = elements.stage.clientWidth;
    if (stageWidth < 1) return;
    // Keep the artwork dimensions unchanged. The full frame lives OUTSIDE the
    // artwork rectangle, rather than covering its outer pixels.
    const thickness = getFramePreviewThickness(selected, stageWidth);
    elements.stage.style.setProperty("--frame-thickness", `${thickness}px`);
    elements.stage.classList.toggle("has-frame", selected !== "none");
    elements.canvas.hidden = selected === "none";
    if (elements.canvas.hidden) {
      elements.canvas.removeAttribute("aria-hidden");
    } else {
      elements.canvas.setAttribute("aria-hidden", "true");
    }
    // The overlay starts at -thickness on both axes (see frameSelection.css).
    // Drawing the frame into this larger rectangle makes its inner opening
    // match the full painting size; no part of the portrait is covered.
    const width = elements.stage.clientWidth + thickness * 2;
    const height = elements.stage.clientHeight + thickness * 2;
    if (width < 1 || height < 1) return;
    try {
      await drawPictureFrame(
        elements.canvas,
        selected,
        width,
        height,
        thickness,
      );

      if (current !== drawId) return;

      document.dispatchEvent(
        new CustomEvent("atelier:frame-rendered", {
          detail: { frameStyle: selected },
        }),
      );

      elements.status.textContent = "";
    } catch {
      if (current !== drawId) return;

      elements.status.textContent =
        t("frameError");
    }
  }

  function renderSelection(): void {
    for (const button of buttons) {
      const active = button.dataset.frameStyle === selected;
      button.classList.toggle("is-selected", active);
      button.setAttribute("aria-pressed", String(active));
    }
    const { width, height, shape } = atelierState.canvas;
    const actual = width && height ? (width === height ? "square" : width > height ? "landscape" : "portrait") : shape;
    const shapeLabel = t(actual === "square" ? "canvasSquare" : actual === "landscape" ? "canvasLandscape" : "canvasPortrait");
    const dimensions = document.querySelector<HTMLElement>("#frame-dimensions");
    const caption = document.querySelector<HTMLElement>("#frame-caption-style");
    if (dimensions) dimensions.textContent = width && height ? `${width} × ${height} cm · ${shapeLabel}` : "";
    if (caption) caption.textContent = t(FRAME_KEYS[selected]);
    void drawFrame();
  }

  for (const button of buttons) {
    button.addEventListener("click", () => {
      const next = button.dataset.frameStyle;
      if (!next || !FRAME_STYLES.includes(next as FrameStyle)) return;
      selected = next as FrameStyle;
      atelierState.framing.selectedFrame = selected === "none"
        ? null
        : selected;
      try {
        window.localStorage.setItem(FRAME_STORAGE_KEY, selected);
      } catch {
        /* optional */
      }
      renderSelection();
      // Let other previews redraw when the frame choice changes.
      document.dispatchEvent(new Event("atelier:frame-changed"));
    });
  }

  // Existing step navigation calls this when Step 5 opens (see README).
  document.addEventListener("atelier:frame-screen-opened", () => {
    cloneBackgroundPreview();
    renderSelection();
  });

  // Refresh only the decorative frame before exporting.
  // Preserve the currently displayed artwork and pet arrangement.
  document.addEventListener("atelier:frame-render-requested", () => {
    void drawFrame();
  });

  document.addEventListener("atelier:background-preview-ready", () => {
    if (atelierState.currentStep === 5) {
      cloneBackgroundPreview();
      renderSelection();
    }
  });
  document.addEventListener("atelier:language-changed", renderSelection);
  const observer = new ResizeObserver(() => {
    void drawFrame();
  });
  observer.observe(elements.previewHost);
  observer.observe(elements.stage);
  // Background Step 4 remains authoritative; refresh our clone on re-entry.
  // This avoids reprocessing the pet or background in the frame-selection step.
  cloneBackgroundPreview();
  renderSelection();
}
