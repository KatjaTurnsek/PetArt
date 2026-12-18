import { atelierState } from "../app/atelierState";
import { canvasSizes, squareCanvasSizes } from "../app/canvasSizes";
import { calculateCustomPrice } from "../app/canvasPricing";
import { createGuidedAdvice } from "../components/guidedAdvice";
import { isUsingExamplePhotos } from "./photoUpload";
import { backgroundSelection } from "./backgroundSelection";
import { drawPictureFrame, type FrameStyle } from "../app/frameRendererV2";
import { getFramePreviewThickness } from "../app/frameDefinitions";
import { t, type TranslationKey } from "../i18n";

const FRAME_LABELS: Record<Exclude<FrameStyle, "none">, TranslationKey> = {
  rustic: "frameRustic",
  "antique-gold": "frameGold",
  "natural-wood": "frameNatural",
  "soft-white": "frameWhite",
  "dark-walnut": "frameWalnut",
  "classic-black": "frameBlack",
};

const BACKGROUND_LABELS = {
  original: "reviewOriginal",
  softened: "reviewSoftened",
  neutral: "bgMottled",
  personal: "reviewPersonal",
} as const;

function setText(selector: string, value: string): void {
  const element = document.querySelector<HTMLElement>(selector);
  if (element) element.textContent = value;
}

function currentAspectRatio(): number {
  const { width, height, shape } = atelierState.canvas;
  if (width && height) return width / height;
  return shape === "landscape" ? 1.25 : shape === "square" ? 1 : 0.8;
}

function selectedFrame(): FrameStyle {
  const frame = atelierState.framing.selectedFrame;
  return frame && Object.hasOwn(FRAME_LABELS, frame) ? frame as FrameStyle : "none";
}

/** Snapshot the existing layered background preview at a stable size. */
function snapshotArtwork(): HTMLElement | null {
  const screen = document.querySelector<HTMLElement>("#background-screen");
  const source = document.querySelector<HTMLElement>("#background-live-preview");
  if (!screen || !source) return null;

  const wasHidden = screen.hidden;
  const formerStyle = screen.getAttribute("style");
  const previousWidth = source.style.width;
  const previousMaxWidth = source.style.maxWidth;
  try {
    screen.hidden = false;
    screen.style.cssText =
      "position:fixed;left:-10000px;top:0;width:1200px;visibility:hidden;pointer-events:none;";
    source.style.width = "420px";
    source.style.maxWidth = "none";
    document.dispatchEvent(new Event("atelier:background-screen-opened"));
    const clone = source.cloneNode(true) as HTMLElement;
    clone.removeAttribute("id");
    clone.querySelectorAll<HTMLElement>("[id]").forEach((node) => node.removeAttribute("id"));
    clone.classList.remove("is-background-draggable");
    clone.style.width = "100%";
    clone.style.maxWidth = "none";
    clone.style.height = "100%";
    clone.style.margin = "0";
    clone.style.borderRadius = "0";
    clone.style.aspectRatio = String(currentAspectRatio());
    clone.removeAttribute("tabindex");
    // The accessible name belongs to the outer preview, not its decorative layers.
    clone.setAttribute("aria-hidden", "true");
    return clone;
  } finally {
    source.style.width = previousWidth;
    source.style.maxWidth = previousMaxWidth;
    if (formerStyle === null) screen.removeAttribute("style");
    else screen.setAttribute("style", formerStyle);
    screen.hidden = wasHidden;
  }
}

let renderVersion = 0;

/** Keep the complete frame within the stage and preserve the inner artwork ratio. */
function setStageGeometry(stage: HTMLElement, width: number, height: number, thickness: number): void {
  const outerWidth = width + thickness * 2;
  const outerHeight = height + thickness * 2;
  stage.style.setProperty("--summary-stage-ratio", String(outerWidth / outerHeight));
  stage.style.setProperty("--summary-max-width", `${Math.min(720, 520 * outerWidth / outerHeight)}px`);
  stage.style.setProperty("--summary-inset-x", `${thickness / outerWidth * 100}%`);
  stage.style.setProperty("--summary-inset-y", `${thickness / outerHeight * 100}%`);
}

async function renderArtworkPreview(): Promise<void> {
  const version = ++renderVersion;
  const destination = document.querySelector<HTMLElement>("#summary-artwork-preview");
  if (!destination) return;

  if (!atelierState.portrait.subjects.length && !atelierState.portrait.photo) {
    destination.textContent = t("reviewEmpty");
    return;
  }
  const artwork = snapshotArtwork();
  if (!artwork) {
    destination.textContent = t("reviewUnavailable");
    return;
  }

  const width = 420;
  const height = width / currentAspectRatio();
  const frameStyle = selectedFrame();
  const thickness = getFramePreviewThickness(frameStyle, width);
  const stage = document.createElement("div");
  stage.className = "summary-render-stage";
  setStageGeometry(stage, width, height, thickness);
  const holder = document.createElement("div");
  holder.className = "summary-render-artwork";
  holder.append(artwork);
  stage.append(holder);
  destination.replaceChildren(stage);
  if (frameStyle === "none") return;

  const frame = document.createElement("canvas");
  try {
    await drawPictureFrame(frame, frameStyle, width + thickness * 2, height + thickness * 2, thickness);
    if (version !== renderVersion || !stage.isConnected || atelierState.currentStep !== 7) return;
    const image = document.createElement("img");
    image.className = "summary-render-frame";
    image.alt = "";
    image.src = frame.toDataURL("image/png");
    stage.append(image);
  } catch {
    if (version === renderVersion && atelierState.currentStep === 7) {
      setStageGeometry(stage, width, height, 0);
      setText("#summary-frame-note", t("frameError"));
    }
  }
}

/** Preserve personal, contextual advice for Guide Me mode. */
function getSummaryAdvice(): string {
  const { portrait, canvas } = atelierState;
  const count = portrait.subjects.length || portrait.numberOfPets || 0;
  const advice: string[] = [];
  if (isUsingExamplePhotos()) advice.push(t("reviewAdviceExample"));
  if (count > 1) advice.push(t("reviewAdviceMany"));
  else if (count === 1) advice.push(t("reviewAdviceOne"));
  if (canvas.width && canvas.height && count > 1) {
    const dimensions = [canvas.width, canvas.height].sort((a, b) => a - b);
    if (["25x30", "30x40", "35x45"].includes(dimensions.join("x"))) {
      advice.push(t("reviewAdviceSize"));
    }
  }
  advice.push(t("reviewAdviceFinal"));
  return advice.join(" ");
}

/** Read the same price catalogue and custom estimate as Step 3. */
function getEstimatedPrice(): number | null {
  const { width, height, sizeId } = atelierState.canvas;
  if (!width || !height || !sizeId) return null;
  if (sizeId === "custom") return calculateCustomPrice(width, height);
  const size = [...canvasSizes, ...squareCanvasSizes].find((item) => item.id === sizeId);
  return size?.price ?? null;
}

/** Update the small room photograph; the shortcut opens the actual live room preview. */
function updateRoomThumbnail(): void {
  const thumbnail = document.querySelector<HTMLImageElement>("#summary-room-thumbnail");
  const room = document.querySelector<HTMLImageElement>("#room-background");
  if (thumbnail && room?.src && thumbnail.src !== room.src) thumbnail.src = room.src;
}

function updateSummary(): void {
  const { canvas, portrait } = atelierState;
  const shapeKey = { portrait: "canvasPortrait", landscape: "canvasLandscape", square: "canvasSquare" } as const;
  const actualShape = canvas.width && canvas.height ? (canvas.width === canvas.height ? "square" : canvas.width > canvas.height ? "landscape" : "portrait") : canvas.shape;
  const dimensions = canvas.width && canvas.height
    ? `${canvas.width} × ${canvas.height} cm · ${t(shapeKey[actualShape])}`
    : t("reviewNotSelected");
  setText("#summary-size", dimensions);
  setText("#summary-caption-size", dimensions);
  const frame = selectedFrame();
  const frameLabel = t(frame === "none" ? "frameNone" : FRAME_LABELS[frame]);
  setText("#summary-frame", frameLabel);
  setText("#summary-caption-frame", frameLabel);
  setText("#summary-frame-note", t("frameDisclaimer"));
  setText("#summary-background", t(BACKGROUND_LABELS[backgroundSelection.preference]));
  const count = portrait.subjects.length || portrait.numberOfPets || (portrait.photo ? 1 : 0);
  setText("#summary-pets", count ? t(count === 1 ? "reviewPet" : count === 2 ? "reviewTwoPets" : count === 3 ? "reviewThreePets" : "reviewPets").replace("{count}", String(count)) : t("reviewNotSelected"));
  const note = backgroundSelection.notes.trim();
  const row = document.querySelector<HTMLElement>("#summary-background-note-row");
  if (row) row.hidden = !note;
  setText("#summary-background-note", note);
  const price = getEstimatedPrice();
  setText("#summary-price-value", price === null ? "€ —" : price.toLocaleString("en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }));
  updateRoomThumbnail();
  void renderArtworkPreview();
}

/** Refresh on entry and when asynchronous photograph restoration completes. */
export function initPortraitSummary(): void {
  const summaryLayout = document.querySelector<HTMLElement>("#summary-screen .summary-layout");
  if (!summaryLayout) throw new Error("Portrait summary layout not found.");
  const guidance = createGuidedAdvice({ id: "summary-guidance", heading: t("reviewAdviceHeading") });
  guidance.element.querySelector("h3")?.setAttribute("data-i18n", "reviewAdviceHeading");
  summaryLayout.insertAdjacentElement("afterend", guidance.element);
  function refreshSummary(): void {
    guidance.update(getSummaryAdvice());
    updateSummary();
  }
  let queued = false;
  function scheduleIfVisible(): void {
    if (atelierState.currentStep !== 7 || queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (atelierState.currentStep === 7) refreshSummary();
    });
  }
  document.addEventListener("atelier:summary-screen-opened", refreshSummary);
  for (const event of ["atelier:subjects-changed", "atelier:cutout-ready", "atelier:frame-changed", "atelier:background-preview-ready", "atelier:language-changed"]) {
    document.addEventListener(event, scheduleIfVisible);
  }
  document.addEventListener("atelier:room-selection-updated", updateRoomThumbnail);
}
