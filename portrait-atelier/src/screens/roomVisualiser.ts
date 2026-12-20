import { preparePhoto, PhotoPreparationError } from "../app/preparePhoto";
import { EMPTY_PREVIEW_IMAGE } from "../app/emptyPreviewImage";
import { atelierState } from "../app/atelierState";
import { createGuidedAdvice } from "../components/guidedAdvice";
import { drawPictureFrame, type FrameStyle } from "../app/frameRendererV2";
import { getFramePreviewThickness } from "../app/frameDefinitions";
import { t, type TranslationKey } from "../i18n";

type Point = { x: number; y: number };
type RoomId = "warm" | "classic" | "modern" | "dark" | "upload";
type RoomSaved = {
  room: RoomId;
  x: number;
  y: number;
  width: number;
  perspective: boolean;
  offsets: Point[];
};
const ROOM_PRESETS: Record<Exclude<RoomId, "upload">, { url: string; alt: TranslationKey }> = {
  warm: { url: `${import.meta.env.BASE_URL}rooms/warm-living-room.webp`, alt: "roomWarm" },
  classic: { url: `${import.meta.env.BASE_URL}rooms/classic-interior.webp`, alt: "roomClassic" },
  modern: { url: `${import.meta.env.BASE_URL}rooms/modern-interior.webp`, alt: "roomModern" },
  dark: { url: `${import.meta.env.BASE_URL}rooms/dark-study.webp`, alt: "roomDark" },
};
const FRAME_LABELS: Record<FrameStyle, TranslationKey> = {
  none: "frameNone", rustic: "frameRustic", "antique-gold": "frameGold",
  "natural-wood": "frameNatural", "soft-white": "frameWhite",
  "dark-walnut": "frameWalnut", "classic-black": "frameBlack",
};
const STORAGE_KEY = "portrait-atelier-room-settings-v1";
// Tracks which canvas dimensions the current room estimate was based on.
// Kept separate from existing room settings to preserve older saved placements.
const SCALE_SIGNATURE_KEY = "portrait-atelier-room-scale-signature-v1";
const UPLOAD_SCALE_MIGRATION_KEY = "portrait-atelier-upload-scale-v2";
// With no real-world measurement, use a representative wall width to keep
// the starting size comparable to the example rooms (not physically exact).
const UPLOAD_ESTIMATED_VIEW_WIDTH_CM = 350;
// Approximate width represented by each example photograph at the painting wall.
// These are illustrative assumptions, NOT measurements of the photographed rooms.
const ROOM_ESTIMATED_VIEW_WIDTH_CM: Record<Exclude<RoomId, "upload">, number> = {
  warm: 340,
  classic: 395,
  modern: 350,
  dark: 310,
};
const MIN_ROOM_PREVIEW_FRACTION = 0.05;
const MAX_ROOM_PREVIEW_FRACTION = 0.7;

function currentCanvasSignature(room: RoomId): string | null {
  const { width, height } = atelierState.canvas;
  if (!width || !height || !Number.isFinite(width) || !Number.isFinite(height)) return null;
  return `${room}:${width}:${height}`;
}

/** Estimate painting width relative to the visible room photograph. */
function estimatedPreviewWidth(room: Exclude<RoomId, "upload">): number | null {
  const canvasWidthCm = atelierState.canvas.width;
  if (!canvasWidthCm || !Number.isFinite(canvasWidthCm) || canvasWidthCm <= 0) return null;
  return Math.max(
    MIN_ROOM_PREVIEW_FRACTION,
    Math.min(MAX_ROOM_PREVIEW_FRACTION, canvasWidthCm / ROOM_ESTIMATED_VIEW_WIDTH_CM[room])
  );
}
const ROOM_DATABASE = "portrait-atelier-room-v1";
const ROOM_KEY = "room-photo";
const DEFAULT_OFFSETS = (): Point[] => [
  { x: 0, y: 0 },
  { x: 0, y: 0 },
  { x: 0, y: 0 },
  { x: 0, y: 0 },
];
const DEFAULT_ROOM: RoomSaved = {
  room: "warm",
  x: 0.5,
  y: 0.37,
  width: 0.32,
  perspective: false,
  offsets: DEFAULT_OFFSETS(),
};

function roomDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(ROOM_DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("assets");
    request.onerror = () => reject(request.error ?? new Error("Room storage could not be opened."));
    request.onsuccess = () => resolve(request.result);
  });
}
async function readRoomFile(): Promise<Blob | null> {
  const db = await roomDb();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction("assets", "readonly").objectStore("assets").get(ROOM_KEY);
      request.onsuccess = () => resolve(request.result instanceof Blob ? request.result : null);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}
async function writeRoomFile(file: Blob | null): Promise<void> {
  const db = await roomDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction("assets", "readwrite");
      if (file) transaction.objectStore("assets").put(file, ROOM_KEY);
      else transaction.objectStore("assets").delete(ROOM_KEY);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

/** Solve the 8 coefficients of a source-to-quad homography, no external dependency. */
function homography(width: number, height: number, quad: Point[]): string {
  const from: Point[] = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ];
  const rows: number[][] = [];
  from.forEach((p, i) => {
    const q = quad[i];
    rows.push([p.x, p.y, 1, 0, 0, 0, -p.x * q.x, -p.y * q.x, q.x]);
    rows.push([0, 0, 0, p.x, p.y, 1, -p.x * q.y, -p.y * q.y, q.y]);
  });
  for (let i = 0; i < 8; i++) {
    let pivot = i;
    for (let j = i + 1; j < 8; j++) if (Math.abs(rows[j][i]) > Math.abs(rows[pivot][i])) pivot = j;
    if (Math.abs(rows[pivot][i]) < 1e-9) return "none";
    [rows[i], rows[pivot]] = [rows[pivot], rows[i]];
    const divisor = rows[i][i];
    for (let k = i; k < 9; k++) rows[i][k] /= divisor;
    for (let j = 0; j < 8; j++) {
      if (i === j) continue;
      const factor = rows[j][i];
      for (let k = i; k < 9; k++) rows[j][k] -= factor * rows[i][k];
    }
  }
  const [a, b, c, d, e, f, g, h] = rows.map((row) => row[8]);
  // CSS matrices are column-major, with the projective denominator in row 4.
  return `matrix3d(${[a, d, 0, g, b, e, 0, h, 0, 0, 1, 0, c, f, 0, 1].join(",")})`;
}

function getAspectRatio(): number {
  const { width, height, shape } = atelierState.canvas;
  if (width && height) return width / height;
  return shape === "landscape" ? 1.25 : shape === "square" ? 1 : 0.8;
}

/** Stage 6 — built-in interiors, uploaded room, draggable portrait, perspective. */
export function initRoomVisualiser(): void {
  const view = document.querySelector<HTMLElement>("#room-preview");
  const background = document.querySelector<HTMLImageElement>("#room-background");
  const placed = document.querySelector<HTMLElement>("#room-placed-portrait");
  const handles = document.querySelector<HTMLElement>("#room-corner-handles");
  const feedback = document.querySelector<HTMLElement>("#room-feedback");
  const sizeInput = document.querySelector<HTMLInputElement>("#room-portrait-size");
  const sizeValue = document.querySelector<HTMLOutputElement>("#room-size-value");
  const photoInput = document.querySelector<HTMLInputElement>("#room-photo");
  const removePhoto = document.querySelector<HTMLButtonElement>("#room-remove-photo");
  const screen = document.querySelector<HTMLElement>("#room-screen");
  const uploadButton = document.querySelector<HTMLButtonElement>("#room-upload-button");
  const replacePhoto = document.querySelector<HTMLButtonElement>("#room-replace-photo");
  const personalCard = document.querySelector<HTMLElement>("#room-personal-card");
  const myRoomButton = document.querySelector<HTMLButtonElement>("#room-personal-select");
  const myRoomImage = document.querySelector<HTMLImageElement>("#room-personal-thumbnail");
  const uploadFeedback = document.querySelector<HTMLElement>("#room-upload-feedback");
  const uploadHint = document.querySelector<HTMLElement>("#room-upload-hint");
  const dimensions = document.querySelector<HTMLElement>("#room-dimensions");
  const perspectiveLabel = document.querySelector<HTMLElement>("#room-perspective-label");
  const reset = document.querySelector<HTMLButtonElement>("#room-reset");
  const perspectiveButton = document.querySelector<HTMLButtonElement>("#room-perspective");
  const perspectiveHelp = document.querySelector<HTMLElement>("#room-perspective-help");
  const roomButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>("[data-room-preset]")
  );
  if (
    !view ||
    !background ||
    !placed ||
    !handles ||
    !feedback ||
    !sizeInput ||
    !sizeValue ||
    !photoInput ||
    !removePhoto || !screen || !uploadButton || !replacePhoto || !personalCard ||
    !myRoomButton || !myRoomImage || !uploadFeedback || !uploadHint || !dimensions || !perspectiveLabel ||
    !reset ||
    !perspectiveButton ||
    !perspectiveHelp ||
    roomButtons.length !== 4
  ) {
    throw new Error("Room visualiser elements not found.");
  }
  const ui = {
    view,
    background,
    placed,
    handles,
    feedback,
    sizeInput,
    sizeValue,
    photoInput,
    removePhoto,
    reset,
    perspectiveButton,
    perspectiveHelp, screen, uploadButton, replacePhoto, personalCard,
    myRoomButton, myRoomImage, uploadFeedback, uploadHint, dimensions, perspectiveLabel,
  };
  // Contextual advice uses the shared Guide Me card, without changing placement.
  const guidanceHost = document.querySelector<HTMLElement>(".room-settings");
  if (!guidanceHost) throw new Error("Room settings container not found.");
  const guidance = createGuidedAdvice({ id: "room-guidance", heading: t("photoAdviceTitle") });
  guidanceHost.append(guidance.element);
  guidance.element.querySelector("h3")?.setAttribute("data-i18n", "photoAdviceTitle");

  function updateGuidedAdvice(): void {
    guidance.update(t(settings.room === "upload" ? "roomAdviceUpload" : "roomAdvice"));
  }

  // Preview scale is relative to the estimated starting size, not actual canvas dimensions.
  ui.sizeInput.step = "5";
  let settings: RoomSaved = { ...DEFAULT_ROOM, offsets: DEFAULT_OFFSETS() };
  try {
    const stored = JSON.parse(
      localStorage.getItem(STORAGE_KEY) || "null"
    ) as Partial<RoomSaved> | null;
    if (
      stored &&
      typeof stored.x === "number" &&
      typeof stored.width === "number" &&
      typeof stored.y === "number" &&
      ["warm", "classic", "modern", "dark", "upload"].includes(String(stored.room))
    ) {
      settings = {
        room: stored.room as RoomId,
        x: Math.max(0.1, Math.min(0.9, stored.x)),
        y: Math.max(0.1, Math.min(0.9, stored.y)),
        width: Math.max(
          MIN_ROOM_PREVIEW_FRACTION,
          Math.min(MAX_ROOM_PREVIEW_FRACTION, stored.width)
        ),
        perspective: false, // Keep the saved warp, but open with editing collapsed.
        offsets:
          Array.isArray(stored.offsets) &&
          stored.offsets.length === 4 &&
          stored.offsets.every(
            (point) =>
              typeof point?.x === "number" &&
              Number.isFinite(point.x) &&
              typeof point?.y === "number" &&
              Number.isFinite(point.y)
          )
            ? stored.offsets.map((point) => ({
                x: Math.max(-0.35, Math.min(0.35, point.x)),
                y: Math.max(-0.35, Math.min(0.35, point.y)),
              }))
            : DEFAULT_OFFSETS(),
      };
    }
  } catch {
    /* Empty or invalid stored choices use defaults. */
  }
  let roomPhotoUrl: string | null = null;
  let uploadVersion = 0;
  let activePointer: {
    pointerId: number;
    x: number;
    y: number;
    initialX: number;
    initialY: number;
    corner?: number;
  } | null = null;
  let visualVersion = 0;
  let hasPortrait = false;
  let selectedCorner: number | null = null;
  let previewMessage: TranslationKey | null = null;
  let uploadMessage: TranslationKey | null = null;

  function setPreviewFeedback(message: TranslationKey | null): void {
    previewMessage = message;
    ui.feedback.textContent = message ? t(message) : "";
  }
  function setUploadFeedback(message: TranslationKey | null): void {
    uploadMessage = message;
    ui.uploadFeedback.textContent = message ? t(message) : "";
    ui.uploadFeedback.classList.toggle("room-feedback-announcement", message === "roomAdded");
  }
  function selectCorner(index: number | null): void {
    selectedCorner = index;
    Array.from(ui.handles.children).forEach((node, i) => {
      node.setAttribute("aria-pressed", String(i === index));
    });
  }

  function save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      /* Storage is optional. */
    }
    atelierState.room.positionX = settings.x;
    atelierState.room.positionY = settings.y;
    atelierState.room.scale = settings.width;
  }
  function recordScaleSignature(): void {
    const signature = currentCanvasSignature(settings.room);
    if (!signature) return;
    try {
      localStorage.setItem(SCALE_SIGNATURE_KEY, signature);
    } catch {
      /* Optional storage. */
    }
  }
  function applyEstimatedScale(force = false): void {
    if (settings.room === "upload") return; // An unmeasured user photo stays manually adjustable.
    const signature = currentCanvasSignature(settings.room);
    if (!signature) return;
    if (!force) {
      try {
        if (localStorage.getItem(SCALE_SIGNATURE_KEY) === signature) return;
      } catch {
        /* The estimate still works if storage is unavailable. */
      }
    }
    const estimated = estimatedPreviewWidth(settings.room);
    if (estimated === null) return;
    settings.width = estimated;
    // Changing actual canvas size should not preserve a previous size's perspective warp.
    // However, we leave the customer's corner adjustments and position untouched.
    recordScaleSignature();
    save();
  }
  function previewBaseWidth(): number {
    // Uploaded rooms have no measured physical reference. Use a consistent
    // visual estimate, based on the selected painting's actual canvas width.
    if (settings.room === "upload") {
      const canvasWidth = atelierState.canvas.width;
      return canvasWidth && Number.isFinite(canvasWidth) && canvasWidth > 0
        ? Math.max(
            MIN_ROOM_PREVIEW_FRACTION,
            Math.min(MAX_ROOM_PREVIEW_FRACTION, canvasWidth / UPLOAD_ESTIMATED_VIEW_WIDTH_CM)
          )
        : 0.32;
    }
    return estimatedPreviewWidth(settings.room) ?? 0.32;
  }
  function updatePreviewScaleLabel(): void {
    const base = previewBaseWidth();
    const min = Math.max(10, Math.ceil((MIN_ROOM_PREVIEW_FRACTION / base) * 20) * 5);
    const max = Math.max(
      100,
      Math.min(400, Math.floor((MAX_ROOM_PREVIEW_FRACTION / base) * 20) * 5)
    );
    ui.sizeInput.min = String(min);
    ui.sizeInput.max = String(max);
    const percentage = Math.max(
      min,
      Math.min(max, Math.round(((settings.width / base) * 100) / 5) * 5)
    );
    ui.sizeInput.value = String(percentage);
    ui.sizeValue.textContent = `${Math.round((settings.width / base) * 100)}%`;
    ui.sizeInput.setAttribute("aria-valuetext", `${Math.round((settings.width / base) * 100)}%`);
  }
  function roomUrl(): { url: string; alt: TranslationKey } {
    if (settings.room === "upload" && roomPhotoUrl)
      return { url: roomPhotoUrl, alt: "roomUploadedAlt" };
    return ROOM_PRESETS[settings.room === "upload" ? "warm" : settings.room];
  }
  function updateRoom(): void {
    const data = roomUrl();
    if (ui.background.src !== new URL(data.url, document.baseURI).href)
      ui.background.src = data.url;
    ui.background.alt = t(data.alt);
    roomButtons.forEach((button) => {
      const visibleRoom = settings.room === "upload" && !roomPhotoUrl ? "warm" : settings.room;
      const active = button.dataset.roomPreset === visibleRoom;
      button.classList.toggle("is-selected", active);
      button.setAttribute("aria-pressed", String(active));
    });
    const personalSelected = settings.room === "upload" && Boolean(roomPhotoUrl);
    ui.personalCard.hidden = !roomPhotoUrl;
    ui.uploadButton.hidden = Boolean(roomPhotoUrl);
    ui.uploadHint.hidden = Boolean(roomPhotoUrl);
    ui.personalCard.classList.toggle("is-selected", personalSelected);
    ui.myRoomButton.setAttribute("aria-pressed", String(personalSelected));
    const { width, height } = atelierState.canvas;
    const frame = (atelierState.framing.selectedFrame ?? "none") as FrameStyle;
    const frameLabel = t(FRAME_LABELS[frame] ?? "frameNone");
    ui.dimensions.textContent = width && height ? `${width} × ${height} cm · ${frameLabel}` : frameLabel;
    updatePreviewScaleLabel();
    const editing = settings.perspective && hasPortrait;
    ui.screen.classList.toggle("is-perspective-editing", editing);
    ui.perspectiveButton.setAttribute("aria-expanded", String(editing));
    ui.perspectiveLabel.textContent = t(editing ? "bgDone" : "roomPerspective");
    ui.perspectiveHelp.hidden = !editing;
    ui.handles.hidden = !editing;
    ui.placed.tabIndex = hasPortrait ? 0 : -1;
    ui.sizeInput.disabled = !hasPortrait;
    ui.reset.disabled = !hasPortrait;
    ui.perspectiveButton.disabled = !hasPortrait;
    if (!editing) selectCorner(null);
    updateGuidedAdvice();
    document.dispatchEvent(new Event("atelier:room-selection-updated"));
  }
  function quad(): Point[] {
    const w = ui.view.clientWidth;
    const h = ui.view.clientHeight;
    const pw = settings.width * w;
    const ph = pw / getAspectRatio();
    const x = settings.x * w;
    const y = settings.y * h;
    const points = [
      { x: x - pw / 2, y: y - ph / 2 },
      { x: x + pw / 2, y: y - ph / 2 },
      { x: x + pw / 2, y: y + ph / 2 },
      { x: x - pw / 2, y: y + ph / 2 },
    ];
    return points.map((p, i) => ({
      x: p.x + settings.offsets[i].x * pw,
      y: p.y + settings.offsets[i].y * ph,
    }));
  }
  function updatePlacement(): void {
    if (!hasPortrait) return;
    const corners = quad();
    const sourceWidth = Number(ui.placed.dataset.originalWidth) || 420;
    const sourceHeight = Number(ui.placed.dataset.originalHeight) || sourceWidth / getAspectRatio();
    ui.placed.style.transform = homography(sourceWidth, sourceHeight, corners);
    Array.from(ui.handles.children).forEach((node, i) => {
      const handle = node as HTMLElement;
      handle.style.left = `${corners[i].x}px`;
      handle.style.top = `${corners[i].y}px`;
    });
  }

  /** Temporarily give Step 4 layout dimensions; no visible flash is painted. */
  function snapshotBackground(): HTMLElement | null {
    const screen = document.querySelector<HTMLElement>("#background-screen");
    const source = document.querySelector<HTMLElement>("#background-live-preview");
    if (!screen || !source) return null;
    const wasHidden = screen.hidden;
    const formerStyle = screen.getAttribute("style");
    const previousWidth = source.style.width;
    screen.hidden = false;
    screen.style.cssText =
      "position:fixed;left:-10000px;top:0;width:900px;visibility:hidden;pointer-events:none;";
    source.style.width = "420px";
    // This paints the latest multi-pet composition at a stable size.
    document.dispatchEvent(new Event("atelier:background-screen-opened"));
    const clone = source.cloneNode(true) as HTMLElement;
    clone.removeAttribute("id");
    clone.querySelectorAll<HTMLElement>("[id]").forEach((node) => node.removeAttribute("id"));
    clone.classList.remove("is-background-draggable");
    clone.style.width = "420px";
    clone.style.margin = "0";
    clone.style.maxWidth = "none";
    clone.style.borderRadius = "0";
    source.style.width = previousWidth;
    if (formerStyle === null) screen.removeAttribute("style");
    else screen.setAttribute("style", formerStyle);
    screen.hidden = wasHidden;
    return clone;
  }
  async function refreshPortrait(): Promise<void> {
    const version = ++visualVersion;
    const hasPet =
      atelierState.portrait.subjects.length > 0 || atelierState.portrait.photo !== null;
    if (!hasPet) {
      hasPortrait = false;
      ui.placed.replaceChildren();
      ui.handles.hidden = true;
      setPreviewFeedback("roomMissing");
      updateRoom();
      return;
    }
    const snapshot = snapshotBackground();
    if (!snapshot) return;
    const sourceWidth = 420;
    const sourceHeight = 420 / getAspectRatio();
    ui.placed.replaceChildren();
    const artwork = document.createElement("div");
    artwork.className = "room-artwork";
    artwork.append(snapshot);
    ui.placed.style.width = `${sourceWidth}px`;
    ui.placed.style.height = `${sourceHeight}px`;
    ui.placed.dataset.originalWidth = String(sourceWidth);
    ui.placed.dataset.originalHeight = String(sourceHeight);
    ui.placed.append(artwork);
    hasPortrait = true;
    setPreviewFeedback(null);
    updateRoom();
    updatePlacement();
    const style = (atelierState.framing.selectedFrame ?? "none") as FrameStyle;
    if (!["none", "rustic", "antique-gold", "natural-wood", "soft-white", "dark-walnut", "classic-black"].includes(style) || style === "none")
      return;
    const t = getFramePreviewThickness(style, sourceWidth);
    const frameCanvas = document.createElement("canvas");
    try {
      await drawPictureFrame(frameCanvas, style, sourceWidth + t * 2, sourceHeight + t * 2, t);
      if (version !== visualVersion) return;
      const image = document.createElement("img");
      image.className = "room-frame-image";
      image.alt = "";
      image.src = frameCanvas.toDataURL("image/png");
      image.style.left = `${-t}px`;
      image.style.top = `${-t}px`;
      image.style.width = `${sourceWidth + t * 2}px`;
      image.style.height = `${sourceHeight + t * 2}px`;
      artwork.append(image);
    } catch {
      if (version === visualVersion)
        setPreviewFeedback("roomFrameError");
    }
  }
  function resetPlacement(): void {
    settings.x = 0.5;
    settings.y = 0.37;
    settings.width = previewBaseWidth();
    settings.offsets = DEFAULT_OFFSETS();
    selectCorner(null);
    applyEstimatedScale(true);
    save();
    updateRoom();
    updatePlacement();
  }

  for (const button of roomButtons) {
    button.addEventListener("click", () => {
      const choice = button.dataset.roomPreset;
      if (choice !== "warm" && choice !== "classic" && choice !== "modern" && choice !== "dark")
        return;
      if (settings.room === choice) return;
      settings.room = choice;
      settings.perspective = false;
      applyEstimatedScale(true);
      save();
      updateRoom();
      updatePlacement();
    });
  }
  ui.myRoomButton.addEventListener("click", () => {
    if (!roomPhotoUrl || settings.room === "upload") return;
    settings.room = "upload";
    settings.perspective = false;
    settings.width = previewBaseWidth();
    recordScaleSignature();
    save();
    updateRoom();
    updatePlacement();
  });
  ui.uploadButton.addEventListener("click", () => ui.photoInput.click());
  ui.replacePhoto.addEventListener("click", () => ui.photoInput.click());
  ui.photoInput.addEventListener("change", async () => {
    const selected = ui.photoInput.files?.[0];
    if (!selected) return;
    const version = ++uploadVersion;
    setUploadFeedback("photoFilePreparing");
    let file: File;
    try {
      file = await preparePhoto(selected);
    } catch (error) {
      if (version === uploadVersion) setUploadFeedback(
        error instanceof PhotoPreparationError && error.reason === "size" ? "bgSizeError" : "photoDecodeError",
      );
      return;
    } finally {
      if (version === uploadVersion) ui.photoInput.value = "";
    }
    if (version !== uploadVersion || atelierState.currentStep !== 6) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setUploadFeedback("bgTypeError");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setUploadFeedback("bgSizeError");
      return;
    }
    const nextUrl = URL.createObjectURL(file);
    const image = new Image();
    image.src = nextUrl;
    try {
      await image.decode();
    } catch {
      URL.revokeObjectURL(nextUrl);
      if (version === uploadVersion) setUploadFeedback("roomDecodeError");
      return;
    }
    if (version !== uploadVersion) {
      URL.revokeObjectURL(nextUrl);
      return;
    }
    const previous = roomPhotoUrl;
    roomPhotoUrl = nextUrl;
    ui.myRoomImage.src = roomPhotoUrl;
    settings.room = "upload";
    settings.perspective = false;
    // Start at 100% of the visual estimate, without changing actual canvas size.
    settings.width = previewBaseWidth();
    recordScaleSignature();
    atelierState.room.image = file;
    save();
    updateRoom();
    updatePlacement();
    if (previous) URL.revokeObjectURL(previous);
    setUploadFeedback("roomAdded");
    if (atelierState.currentStep === 6) ui.myRoomButton.focus({ preventScroll: true });
    void writeRoomFile(file).catch(() => {
      if (uploadVersion === version) setUploadFeedback("roomSaveError");
    });
  });
  ui.removePhoto.addEventListener("click", () => {
    const version = ++uploadVersion;
    const previous = roomPhotoUrl;
    roomPhotoUrl = null;
    atelierState.room.image = null;
    ui.myRoomImage.src = EMPTY_PREVIEW_IMAGE;
    ui.photoInput.value = "";
    // Removing an inactive photo must not change the selected example room.
    if (settings.room === "upload") {
      settings.room = "warm";
      settings.perspective = false;
      applyEstimatedScale(true);
    }
    save();
    updateRoom();
    updatePlacement();
    if (previous) URL.revokeObjectURL(previous);
    setUploadFeedback(null);
    ui.uploadButton.focus({ preventScroll: true });
    void writeRoomFile(null).catch(() => {
      if (version === uploadVersion) setUploadFeedback("roomRemoveError");
    });
  });
  ui.sizeInput.addEventListener("input", () => {
    settings.width = Math.max(
      MIN_ROOM_PREVIEW_FRACTION,
      Math.min(MAX_ROOM_PREVIEW_FRACTION, (previewBaseWidth() * Number(ui.sizeInput.value)) / 100)
    );
    recordScaleSignature(); // Preserve deliberate manual adjustment.
    save();
    updatePreviewScaleLabel();
    updatePlacement();
  });
  ui.reset.addEventListener("click", resetPlacement);
  ui.perspectiveButton.addEventListener("click", () => {
    settings.perspective = !settings.perspective;
    save();
    updateRoom();
    updatePlacement();
    if (settings.perspective && window.matchMedia("(max-width: 899px)").matches) {
      ui.view.scrollIntoView({ block: "start", behavior: "auto" });
    }
  });

  for (let i = 0; i < 4; i++) {
    const handle = document.createElement("button");
    handle.type = "button";
    handle.className = "room-corner-handle";
    handle.setAttribute("aria-label", t("roomCorner").replace("{count}", String(i + 1)));
    handle.setAttribute("aria-pressed", "false");
    handle.dataset.corner = String(i);
    ui.handles.append(handle);
    handle.addEventListener("click", (event) => {
      // Pointer taps are handled by finish(); keyboard activation selects the corner.
      if (event.detail === 0) selectCorner(selectedCorner === i ? null : i);
    });
    handle.addEventListener("keydown", (event) => nudge(event, i));
  }

  function nudge(event: KeyboardEvent, corner?: number): void {
    if (!hasPortrait) return;
    const directions: Record<string, Point> = {
      ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
      ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
    };
    const direction = directions[event.key];
    if (!direction) return;
    event.preventDefault();
    const step = event.shiftKey ? 0.05 : 0.01;
    if (corner === undefined) {
      settings.x = Math.max(0.05, Math.min(0.95, settings.x + direction.x * step));
      settings.y = Math.max(0.05, Math.min(0.95, settings.y + direction.y * step));
    } else {
      const offset = settings.offsets[corner];
      offset.x = Math.max(-0.35, Math.min(0.35, offset.x + direction.x * step));
      offset.y = Math.max(-0.35, Math.min(0.35, offset.y + direction.y * step));
    }
    updatePlacement();
    save();
  }
  ui.placed.addEventListener("keydown", (event) => nudge(event));
  // Single-pointer alternative to dragging: tap the wall, or select a corner and tap its destination.
  ui.view.addEventListener("click", (event) => {
    const target = event.target as Node;
    const cornerTarget = settings.perspective && selectedCorner !== null && ui.placed.contains(target);
    if (!hasPortrait || (target !== ui.view && !cornerTarget)) return;
    const rect = ui.view.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    if (settings.perspective && selectedCorner !== null) {
      const corner = selectedCorner;
      const current = quad()[corner];
      const pw = Math.max(1, settings.width * ui.view.clientWidth);
      const ph = pw / getAspectRatio();
      const offset = settings.offsets[corner];
      offset.x = Math.max(-0.35, Math.min(0.35, offset.x + (x - current.x) / pw));
      offset.y = Math.max(-0.35, Math.min(0.35, offset.y + (y - current.y) / ph));
      selectCorner(null);
    } else {
      settings.x = Math.max(0.05, Math.min(0.95, x / Math.max(1, rect.width)));
      settings.y = Math.max(0.05, Math.min(0.95, y / Math.max(1, rect.height)));
    }
    updatePlacement();
    save();
  });
  function startDrag(event: PointerEvent, corner?: number): void {
    if (!hasPortrait) return;
    event.preventDefault();
    activePointer = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      initialX: corner === undefined ? settings.x : settings.offsets[corner].x,
      initialY: corner === undefined ? settings.y : settings.offsets[corner].y,
      corner,
    };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }
  // Prevent the browser from dragging the underlying pet/frame <img> as a
  // native drag preview. Our pointer handlers move the placed portrait instead.
  // Listening on the container also covers images created on later refreshes.
  ui.placed.addEventListener("dragstart", (event) => event.preventDefault());
  ui.placed.addEventListener("pointerdown", (event) => startDrag(event));
  ui.handles.addEventListener("pointerdown", (event) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-corner]");
    if (target) startDrag(event, Number(target.dataset.corner));
  });
  function move(event: PointerEvent): void {
    if (!activePointer || activePointer.pointerId !== event.pointerId) return;
    const diffX = event.clientX - activePointer.x;
    const diffY = event.clientY - activePointer.y;
    if (activePointer.corner === undefined) {
      if (Math.hypot(diffX, diffY) >= 5) selectCorner(null);
      settings.x = Math.max(
        0.05,
        Math.min(0.95, activePointer.initialX + diffX / Math.max(1, ui.view.clientWidth))
      );
      settings.y = Math.max(
        0.05,
        Math.min(0.95, activePointer.initialY + diffY / Math.max(1, ui.view.clientHeight))
      );
    } else {
      const scaleWidth = Math.max(1, settings.width * ui.view.clientWidth);
      const scaleHeight = scaleWidth / getAspectRatio();
      settings.offsets[activePointer.corner].x = Math.max(
        -0.35,
        Math.min(0.35, activePointer.initialX + diffX / scaleWidth)
      );
      settings.offsets[activePointer.corner].y = Math.max(
        -0.35,
        Math.min(0.35, activePointer.initialY + diffY / scaleHeight)
      );
    }
    updatePlacement();
  }
  ui.placed.addEventListener("pointermove", move);
  ui.handles.addEventListener("pointermove", move);
  function finish(event: PointerEvent): void {
    if (activePointer?.pointerId !== event.pointerId) return;
    const pointer = activePointer;
    activePointer = null;
    if (event.type === "pointerup" && pointer.corner !== undefined) {
      const isTap = Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) < 5;
      selectCorner(isTap && selectedCorner !== pointer.corner ? pointer.corner : null);
    }
    save();
  }
  ui.placed.addEventListener("pointerup", finish);
  ui.placed.addEventListener("pointercancel", finish);
  ui.handles.addEventListener("pointerup", finish);
  ui.handles.addEventListener("pointercancel", finish);

  const observer = new ResizeObserver(updatePlacement);
  observer.observe(ui.view);
  // Canvas dimensions are changed in Step 3, before the customer returns here.
  // Recompute the estimate for the already-selected example room immediately;
  // selecting another room must never be necessary to refresh the scale.
  // Always compare the dimensions used for the last room placement with the
  // CURRENT canvas dimensions. Do not update that signature while Step 3 is open.
  function syncCanvasDimensions(): void {
    if (atelierState.currentStep !== 6) return;
    const signature = currentCanvasSignature(settings.room);
    if (!signature) return;
    let previousSignature: string | null = null;
    try {
      previousSignature = localStorage.getItem(SCALE_SIGNATURE_KEY);
    } catch {
      /* If storage is blocked, use a new visual baseline. */
    }
    if (signature === previousSignature) return;

    // A different canvas selection starts at 100% of its new preview baseline.
    // Uploaded rooms cannot be physically calibrated, so 100% is visual only.
    if (settings.room === "upload") {
      settings.width = previewBaseWidth();
    } else {
      const estimate = estimatedPreviewWidth(settings.room);
      if (estimate === null) return;
      settings.width = estimate;
    }
    recordScaleSignature();
    save();
    updateRoom();
    updatePlacement();
  }
  document.addEventListener("atelier:language-changed", () => {
    updateRoom();
    setPreviewFeedback(previewMessage);
    setUploadFeedback(uploadMessage);
    Array.from(ui.handles.children).forEach((node, i) => {
      node.setAttribute("aria-label", t("roomCorner").replace("{count}", String(i + 1)));
    });
  });
  document.addEventListener("atelier:size-changed", syncCanvasDimensions);
  document.addEventListener("atelier:room-screen-opened", () => {
    syncCanvasDimensions();
    updateRoom();
    updatePlacement();
    void refreshPortrait();
  });
  // Keep the frame in the room preview in sync with Step 5, without changing placement.
  document.addEventListener("atelier:frame-changed", () => {
    if (atelierState.currentStep === 6) void refreshPortrait();
  });
  document.addEventListener("atelier:room-portrait-changed", () => {
    if (atelierState.currentStep === 6) void refreshPortrait();
  });
  document.addEventListener("atelier:cutout-ready", () => {
    if (atelierState.currentStep === 6) void refreshPortrait();
  });

  // Restore the uploaded room even when an example room was last selected.
  // The version check prevents a delayed read from undoing a new upload/removal.
  const restoreVersion = uploadVersion;
  void readRoomFile()
    .then((saved) => {
      if (roomPhotoUrl || uploadVersion !== restoreVersion) return;
      if (!saved) {
        if (settings.room === "upload") {
          settings.room = "warm";
          applyEstimatedScale(true);
          save();
          updateRoom();
          updatePlacement();
        }
        return;
      }
      roomPhotoUrl = URL.createObjectURL(saved);
      ui.myRoomImage.src = roomPhotoUrl;
      atelierState.room.image = new File([saved], "room-photo", { type: saved.type });
      updateRoom();
    })
    .catch(() => {
      if (uploadVersion !== restoreVersion) return;
      if (settings.room === "upload" && !roomPhotoUrl) {
        settings.room = "warm";
        save();
        updateRoom();
      }
    });
  // One-time migration of old uploaded-room previews that used an oversized
  // fixed 32% room width as their 100% baseline.
  if (settings.room === "upload") {
    try {
      if (localStorage.getItem(UPLOAD_SCALE_MIGRATION_KEY) !== "done") {
        settings.width = previewBaseWidth();
        recordScaleSignature();
        save();
        localStorage.setItem(UPLOAD_SCALE_MIGRATION_KEY, "done");
      }
    } catch {
      /* Storage is optional. */
    }
  }
  applyEstimatedScale();
  updateRoom();
}
