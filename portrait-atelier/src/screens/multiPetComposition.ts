import { t } from "../i18n";
import { initAtelierIcons } from "../components/atelierIcons";
import Konva from "konva";
import { atelierState } from "../app/atelierState";
import type { PortraitSubject } from "../app/atelierState";
import { savePortraitSubjects } from "../app/photoStorage";
import { preparePetCutout } from "../app/multiPetPreview";
import {
  drawGroundShadow,
  getGroundShadowSettings,
  getGroundShadowSprite,
  groundShadowBounds,
  type GroundShadowSettings,
  hasGroundShadow,
  resetGroundShadowSettings,
  setGroundShadow,
  setGroundShadowSettings,
} from "../app/groundShadow";

const MIN_SCALE = 0.3;
const MAX_SCALE = 2.5;
const BASE_HEIGHT = 0.56;

type ExtractedImage = { file: File; image: HTMLCanvasElement };

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

/** Adds the multi-pet editor only when several photographs are present. */
export function initMultiPetComposition(): void {
  const preview = document.querySelector<HTMLElement>("#size-preview-second");
  const existingControls = document.querySelector<HTMLElement>(
    "#canvas-composition-controls",
  );
  const comparisonPreview = document.querySelector<HTMLElement>(
    "#size-preview-first",
  );
  if (!preview || !existingControls || !comparisonPreview) {
    throw new Error("Multi-pet canvas elements not found.");
  }

  const elements = { preview, existingControls, comparisonPreview };
  const tools = document.createElement("div");
  tools.className = "multi-pet-tools";
  tools.hidden = true;

  const heading = document.createElement("p");
  heading.className = "composition-instruction";
  heading.textContent = t("canvasArrange");

  const pickerLabel = document.createElement("label");
  pickerLabel.htmlFor = "multi-pet-selected";
  pickerLabel.textContent = t("canvasSelectedPet");
  const picker = document.createElement("select");
  picker.id = "multi-pet-selected";

  const sizeLabel = document.createElement("label");
  sizeLabel.htmlFor = "multi-pet-size";
  sizeLabel.textContent = t("canvasPetSize");
  const sizeSlider = document.createElement("input");
  sizeSlider.id = "multi-pet-size";
  sizeSlider.type = "range";
  sizeSlider.min = String(MIN_SCALE);
  sizeSlider.max = String(MAX_SCALE);
  sizeSlider.step = "0.05";
  const sizeValue = document.createElement("output");
  sizeValue.setAttribute("for", sizeSlider.id);

  const shadowRow = document.createElement("label");
  shadowRow.className = "multi-pet-shadow-option";
  shadowRow.style.cssText =
    "display:flex;align-items:center;gap:10px;margin:12px 0;cursor:pointer;";
  const shadowToggle = document.createElement("input");
  shadowToggle.type = "checkbox";
  shadowToggle.id = "multi-pet-ground-shadow";
  shadowRow.append(
    shadowToggle,
    document.createTextNode(t("canvasShadow")),
  );

  const shadowDetails = document.createElement("details");
  shadowDetails.className = "multi-pet-shadow-details";
  shadowDetails.hidden = true;
  const shadowSummary = document.createElement("summary");
  shadowSummary.textContent = t("canvasShadowAdjust");
  const shadowFields = document.createElement("fieldset");
  shadowFields.style.cssText = "border:0;padding:0;margin:8px 0;min-width:0";

  const shadowLegend = document.createElement("legend");
  shadowLegend.className = "visually-hidden";
  shadowLegend.textContent = t("canvasShadowAdjust");
  shadowFields.append(shadowLegend);
  const shadowControls = ([
    ["offset", "canvasShadowPosition", -15, 15],
    ["intensity", "canvasShadowIntensity", 0, 100],
    ["depth", "canvasShadowDepth", 50, 180],
  ] as const).map(([key, translation, min, max]) => {
    const row = document.createElement("div");
    row.className = "multi-pet-slider";
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "range";
    input.id = `pet-shadow-${key}`;
    input.min = String(min);
    input.max = String(max);
    input.step = "1";
    label.htmlFor = input.id;
    label.textContent = t(translation);
    const output = document.createElement("output");
    output.setAttribute("for", input.id);
    row.append(label, input, output);
    shadowFields.append(row);
    input.addEventListener("input", () => {
      if (!selectedId) return;
      const settings = getGroundShadowSettings(selectedId);
      settings[key] = Number(input.value);
      setGroundShadowSettings(selectedId, settings);
      output.textContent = `${input.value}%`;
      applyPositions();
    });
    return { key, translation, label, input, output };
  });
  const shadowReset = document.createElement("button");
  shadowReset.type = "button";
  shadowReset.className = "btn btn-secondary";
  shadowReset.textContent = t("canvasShadowReset");
  shadowReset.addEventListener("click", () => {
    if (!selectedId) return;
    resetGroundShadowSettings(selectedId);
    syncShadowControls(selectedId);
    applyPositions();
  });
  const shadowDone = document.createElement("button");
  shadowDone.type = "button";
  shadowDone.className = "btn shadow-adjustment-done";
  shadowDone.textContent = t("bgDone");
  const shadowActions = document.createElement("div");
  shadowActions.className = "shadow-adjustment-actions";
  shadowActions.append(shadowReset, shadowDone);
  shadowFields.append(shadowActions);
  shadowDetails.append(shadowSummary, shadowFields);
  function syncShadowControls(id: string): void {
    const settings: GroundShadowSettings = getGroundShadowSettings(id);
    shadowControls.forEach(({ key, input, output }) => {
      input.value = String(settings[key]);
      output.textContent = `${settings[key]}%`;
    });
    shadowDetails.hidden = !hasGroundShadow(id) || shadowToggle.disabled;
    if (shadowDetails.hidden) {
      shadowDetails.open = false;
      syncAdjustmentLayout();
    }
  }

  const frontButton = document.createElement("button");
  frontButton.type = "button";
  frontButton.className = "btn btn-secondary";
  frontButton.textContent = "";
  frontButton.append(
    Object.assign(document.createElement("span"), {
      textContent: "▣↑",
      className: "layer-icon",
    }),
    document.createTextNode(t("canvasFront")),
  );

  const backButton = document.createElement("button");
  backButton.type = "button";
  backButton.className = "btn btn-secondary";
  backButton.textContent = "";
  backButton.append(
    Object.assign(document.createElement("span"), {
      textContent: "▣↓",
      className: "layer-icon",
    }),
    document.createTextNode(t("canvasBehind")),
  );

  const resetButton = document.createElement("button");
  resetButton.type = "button";
  resetButton.className = "btn btn-text";
  resetButton.textContent = t("canvasResetArrangement");

  const status = document.createElement("p");
  status.className = "multi-pet-status";
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");

  const pickerRow = document.createElement("div");
  pickerRow.className = "multi-pet-picker";
  pickerRow.append(pickerLabel, picker);
  pickerRow.hidden = true;
  const petCards = document.createElement("div");
  petCards.className = "canvas-pet-cards";
  petCards.setAttribute("role", "group");
  // Keep thumbnail URLs alive across preview refreshes. Revoking a URL
  // while an image is still loading causes ERR_FILE_NOT_FOUND in Chrome.
  const cardUrls = new Map<File, string>();
  function renderPetCards(): void {
    const subjects = atelierState.portrait.subjects;
    const activeFiles = new Set(subjects.map((subject) => subject.photo));
    petCards.replaceChildren();
    cardUrls.forEach((url, file) => {
      if (!activeFiles.has(file)) {
        URL.revokeObjectURL(url);
        cardUrls.delete(file);
      }
    });
    petCards.setAttribute("aria-label", t("canvasSelectedPet"));
    atelierState.portrait.subjects.forEach((subject, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "canvas-pet-card";
      button.dataset.subjectId = subject.id;
      button.disabled = picker.disabled;
      button.setAttribute("aria-pressed", String(subject.id === selectedId));
      const img = document.createElement("img");
      img.alt = "";
      let url = cardUrls.get(subject.photo);
      if (!url) {
        url = URL.createObjectURL(subject.photo);
        cardUrls.set(subject.photo, url);
      }
      img.src = url;
      const name = document.createElement("span");
      name.textContent = subject.name ||
        t("canvasPet").replace("{count}", String(index + 1));
      const check = document.createElement("i");
      check.dataset.lucide = "check";
      button.append(img, name, check);
      button.addEventListener("click", () => setSelected(subject.id));
      petCards.append(button);
    });
    initAtelierIcons();
  }
  function updateToolLabels(): void {
    heading.textContent = t("canvasArrange");
    pickerLabel.textContent = t("canvasSelectedPet");
    sizeLabel.textContent = t("canvasPetSize");
    shadowRow.lastChild!.textContent = t("canvasShadow");
    shadowSummary.textContent = t("canvasShadowAdjust");
    shadowReset.textContent = t("canvasShadowReset");
    shadowDone.textContent = t("bgDone");
    shadowControls.forEach(({ label, translation }) => {
      label.textContent = t(translation);
    });
    for (
      const [button, icon, label] of [
        [backButton, "send-to-back", t("canvasBehind")],
        [frontButton, "bring-to-front", t("canvasFront")],
        [resetButton, "rotate-ccw", t("canvasResetArrangement")],
      ] as const
    ) {
      const glyph = document.createElement("i");
      glyph.dataset.lucide = icon;
      button.replaceChildren(glyph, document.createTextNode(label));
    }
    initAtelierIcons();
  }
  updateToolLabels();
  const sizeRow = document.createElement("div");
  sizeRow.className = "multi-pet-slider";
  sizeRow.append(sizeLabel, sizeSlider, sizeValue);
  const actionRow = document.createElement("div");
  actionRow.className = "multi-pet-actions";
  actionRow.append(backButton, frontButton, resetButton);
  tools.append(
    heading,
    pickerRow,
    petCards,
    sizeRow,
    shadowRow,
    shadowDetails,
    actionRow,
    status,
  );
  elements.existingControls.insertAdjacentElement("afterend", tools);

  // Keep the existing live Konva preview; never create a second editor.
  const workspace = preview.closest<HTMLElement>(".canvas-editor-layout");
  const previewSurface = preview.closest<HTMLElement>(".size-preview-canvases");
  const previewAnchor = document.createComment("Canvas preview position");
  previewSurface?.before(previewAnchor);
  let adjusting = false;
  const shapes = new Map<string, Konva.Image>();
  const mobileComposition = window.matchMedia("(max-width: 899px)");
  const zoomDetails = document.createElement("details");
  zoomDetails.className = "mobile-composition-finetune";
  const zoomSummary = document.createElement("summary");
  const zoomLabel = document.createElement("span");
  zoomLabel.textContent = t("canvasAdjustComposition");
  const zoomChevron = document.createElement("i");
  zoomChevron.dataset.lucide = "chevron-down";
  zoomChevron.setAttribute("aria-hidden", "true");
  zoomSummary.append(zoomLabel, zoomChevron);
  const zoomDone = document.createElement("button");
  zoomDone.type = "button";
  zoomDone.className = "btn btn-primary mobile-composition-done";
  zoomDone.textContent = t("bgDone");
  const zoomHint = document.createElement("p");
  zoomHint.className = "canvas-preview-instruction mobile-composition-instruction";
  const zoomHintIcon = document.createElement("i");
  zoomHintIcon.dataset.lucide = "move";
  zoomHintIcon.setAttribute("aria-hidden", "true");
  const zoomHintText = document.createElement("span");
  zoomHint.append(zoomHintIcon, zoomHintText);
  zoomDetails.append(zoomSummary, zoomHint, zoomDone);
  const zoomAnchor = document.createComment("Composition controls position");
  existingControls.before(zoomAnchor);
  existingControls.before(zoomDetails);
  let zoomAdjusting = false;

  function syncZoomLayout(scroll = false): void {
    if (!workspace || !previewSurface) return;
    const mobile = mobileComposition.matches;
    const multiple = atelierState.portrait.subjects.length > 1;
    const available = mobile && (multiple || !elements.existingControls.hidden);
    zoomHintText.textContent = t(multiple ? "canvasDragPet" : "canvasDragPhoto");
    zoomDetails.hidden = !available;
    if (!available) zoomDetails.open = false;
    const next = available && zoomDetails.open && !adjusting;
    if (mobile) {
      if (elements.existingControls.parentElement !== zoomDetails) zoomDone.before(elements.existingControls);
      if (tools.parentElement !== zoomDetails) zoomDone.before(tools);
    } else {
      if (elements.existingControls.parentElement === zoomDetails) zoomAnchor.after(elements.existingControls);
      if (tools.parentElement === zoomDetails) elements.existingControls.after(tools);
    }
    if (next !== zoomAdjusting) {
      zoomAdjusting = next;
      workspace.classList.toggle("is-zoom-adjusting", next);
      if (next) {
        zoomHint.before(previewSurface);
        if (scroll) zoomDetails.scrollIntoView({ block: "start" });
      } else if (previewSurface.parentElement === zoomDetails) {
        previewAnchor.after(previewSurface);
      }
    }
    for (const shape of shapes.values()) {
      const enabled = !mobile || zoomAdjusting;
      if (!enabled && shape.isDragging()) shape.stopDrag();
      shape.draggable(enabled);
      shape.preventDefault(enabled);
    }
  }
  zoomDetails.addEventListener("toggle", () => syncZoomLayout(true));
  zoomDone.addEventListener("click", () => {
    zoomDetails.open = false;
    syncZoomLayout();
    zoomSummary.focus({ preventScroll: true });
    previewSurface?.scrollIntoView({ block: "start" });
  });
  new MutationObserver(() => syncZoomLayout()).observe(existingControls, { attributes: true, attributeFilter: ["hidden"] });
  mobileComposition.addEventListener("change", () => syncZoomLayout());
  document.addEventListener("atelier:language-changed", () => {
    zoomLabel.textContent = t("canvasAdjustComposition");
    zoomDone.textContent = t("bgDone");
    syncZoomLayout();
  });
  syncZoomLayout();
  initAtelierIcons();

  function syncAdjustmentLayout(scroll = false): void {
    if (!workspace || !previewSurface) return;
    const next = shadowDetails.open && !shadowDetails.hidden && !tools.hidden;
    if (next === adjusting) return;
    adjusting = next;
    if (next) {
      if (!mobileComposition.matches) zoomDetails.open = false;
      syncZoomLayout();
    }
    workspace.classList.toggle("is-shadow-adjusting", next);
    if (next) {
      shadowFields.before(previewSurface);
      shadowFields.prepend(petCards);
      if (scroll) shadowDetails.scrollIntoView({ block: "start" });
    } else {
      previewAnchor.after(previewSurface);
      sizeRow.before(petCards);
      syncZoomLayout();
    }
  }
  shadowDetails.addEventListener("toggle", () => syncAdjustmentLayout(true));
  shadowDone.addEventListener("click", () => {
    shadowDetails.open = false;
    syncAdjustmentLayout();
    shadowSummary.focus({ preventScroll: true });
    previewSurface?.scrollIntoView({ block: "start" });
  });

  let stage: Konva.Stage | null = null;
  let layer: Konva.Layer | null = null;
  let selectedId: string | null = null;
  let requestId = 0;
  let saveQueue: Promise<void> = Promise.resolve();
  const extracted = new Map<string, ExtractedImage>();
  function prepareSubject(
    subject: PortraitSubject,
  ): Promise<HTMLCanvasElement> {
    return preparePetCutout(subject);
  }
  const shadowShapes = new Map<string, Konva.Image>();
  // The customer sees loading progress while local AI processes each photograph.
  const loadingPanel = document.createElement("div");
  loadingPanel.className = "multi-pet-loading";
  loadingPanel.hidden = true;
  loadingPanel.setAttribute("role", "status");
  loadingPanel.setAttribute("aria-live", "polite");
  const spinner = document.createElement("span");
  spinner.className = "multi-pet-spinner";
  spinner.setAttribute("aria-hidden", "true");
  const loadingMessage = document.createElement("strong");
  const loadingDetail = document.createElement("span");
  const loadingProgress = document.createElement("progress");
  loadingProgress.max = 100;
  loadingProgress.value = 0;
  loadingPanel.append(spinner, loadingMessage, loadingDetail, loadingProgress);
  elements.preview.append(loadingPanel);

  function setLoading(message: string, detail: string, percent: number): void {
    loadingPanel.hidden = false;
    loadingMessage.textContent = message;
    loadingDetail.textContent = detail;
    loadingProgress.value = percent;
    status.textContent = detail;
  }

  function hideLoading(): void {
    loadingPanel.hidden = true;
  }
  // Show all original photos immediately while cutouts are being prepared.
  let instantPreview: HTMLDivElement | null = null;
  const instantUrls = new Map<string, { file: File; url: string }>();

  function showInstantPreview(): void {
    instantPreview?.remove();
    const subjects = atelierState.portrait.subjects;
    if (subjects.length < 2) return;
    instantPreview = document.createElement("div");
    instantPreview.className = "multi-pet-instant-preview";
    instantPreview.style.cssText =
      "position:absolute;inset:0;display:flex;align-items:center;justify-content:space-evenly;gap:8px;padding:12px;pointer-events:none;overflow:hidden;";
    for (const subject of subjects) {
      let stored = instantUrls.get(subject.id);
      if (!stored || stored.file !== subject.photo) {
        if (stored) URL.revokeObjectURL(stored.url);
        stored = {
          file: subject.photo,
          url: URL.createObjectURL(subject.photo),
        };
        instantUrls.set(subject.id, stored);
      }
      const image = document.createElement("img");
      image.src = stored.url;
      image.alt = "";
      image.style.cssText = `display:block;max-width:${
        Math.floor(90 / subjects.length)
      }%;max-height:65%;object-fit:contain;border-radius:3px;`;
      instantPreview.append(image);
    }
    elements.preview.append(instantPreview);
  }

  function hideInstantPreview(): void {
    instantPreview?.remove();
    instantPreview = null;
  }

  let comparisonCanvas: HTMLCanvasElement | null = null;

  // Mirror the same arrangement in the comparison canvas without making
  // a second, independently editable Konva stage.
  function drawComparison(): void {
    const holder = elements.comparisonPreview;
    const visible = atelierState.portrait.subjects.length > 1 &&
      !holder.closest("figure")?.hidden &&
      !holder.classList.contains("is-unselected") &&
      holder.clientWidth > 0 && holder.clientHeight > 0;
    holder.classList.toggle("is-multi-pet-comparison", visible);
    if (!visible) {
      comparisonCanvas?.remove();
      comparisonCanvas = null;
      return;
    }
    if (!comparisonCanvas || !comparisonCanvas.isConnected) {
      comparisonCanvas = document.createElement("canvas");
      comparisonCanvas.className = "multi-pet-comparison-canvas";
      comparisonCanvas.setAttribute("aria-hidden", "true");
      holder.append(comparisonCanvas);
    }
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = holder.clientWidth;
    const height = holder.clientHeight;
    comparisonCanvas.width = Math.max(1, Math.round(width * ratio));
    comparisonCanvas.height = Math.max(1, Math.round(height * ratio));
    const ctx = comparisonCanvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    for (const subject of orderedSubjects()) {
      const item = extracted.get(subject.id);
      if (
        !item || item.file !== subject.photo || !hasGroundShadow(subject.id)
      ) continue;
      const scale = height * BASE_HEIGHT / item.image.height * subject.scale;
      drawGroundShadow(
        ctx,
        item.image,
        subject.position.x * width,
        subject.position.y * height,
        scale,
        subject.id,
      );
    }
    for (const subject of orderedSubjects()) {
      const item = extracted.get(subject.id);
      if (!item || item.file !== subject.photo) continue;
      const scale = height * BASE_HEIGHT / item.image.height * subject.scale;
      ctx.save();
      ctx.translate(subject.position.x * width, subject.position.y * height);
      ctx.rotate(subject.rotation * Math.PI / 180);
      ctx.drawImage(
        item.image,
        -item.image.width * scale / 2,
        -item.image.height * scale / 2,
        item.image.width * scale,
        item.image.height * scale,
      );
      ctx.restore();
    }
  }

  function save(): void {
    const snapshot = atelierState.portrait.subjects.map((subject) => ({
      ...subject,
      position: { ...subject.position },
      referencePhotos: [...subject.referencePhotos],
    }));
    saveQueue = saveQueue.catch(() => {}).then(() =>
      savePortraitSubjects(snapshot)
    )
      .catch(() => {
        status.textContent = t("canvasSaveError");
      });
  }

  function isActive(): boolean {
    // Multi-pet arranging begins BEFORE choosing a physical canvas size.
    return atelierState.portrait.subjects.length > 1 &&
      elements.preview.clientWidth > 0 && elements.preview.clientHeight > 0;
  }

  function destroyStage(): void {
    stage?.destroy();
    stage = null;
    layer = null;
    shapes.clear();
    shadowShapes.clear();
    elements.preview.querySelector(".multi-pet-stage")?.remove();
  }

  function orderedSubjects(): PortraitSubject[] {
    return [...atelierState.portrait.subjects].sort((a, b) =>
      a.layer - b.layer
    );
  }

  function setSelected(id: string): void {
    selectedId = id;
    picker.value = id;
    petCards.querySelectorAll<HTMLButtonElement>("button").forEach((button) =>
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.subjectId === id),
      )
    );
    const subject = atelierState.portrait.subjects.find((item) =>
      item.id === id
    );
    if (!subject) return;
    sizeSlider.value = String(subject.scale);
    shadowToggle.checked = hasGroundShadow(id);
    syncShadowControls(id);
    sizeValue.textContent = `${Math.round(subject.scale * 100)}%`;
    shapes.forEach((shape, shapeId) => {
      shape.stroke(shapeId === id ? "#707330" : "");
      shape.strokeWidth(shapeId === id ? 2 : 0);
      shape.dash(shapeId === id ? [5, 4] : []);
    });
    layer?.batchDraw();
  }

  function applyPositions(): void {
    if (!stage) return;
    const width = stage.width();
    const height = stage.height();
    for (const subject of atelierState.portrait.subjects) {
      const shape = shapes.get(subject.id);
      const item = extracted.get(subject.id);
      if (!shape || !item) continue;
      const base = height * BASE_HEIGHT / item.image.height;
      const actualScale = base * subject.scale;
      shape.position({
        x: subject.position.x * width,
        y: subject.position.y * height,
      });
      shape.scale({ x: actualScale, y: actualScale });
      shape.rotation(subject.rotation);
      const shadow = shadowShapes.get(subject.id);
      if (shadow) {
        const box = groundShadowBounds(
          item.image,
          shape.x(),
          shape.y(),
          actualScale,
          subject.id,
        );
        shadow.position({ x: box.x, y: box.y });
        shadow.size({ width: box.width, height: box.height });
        shadow.visible(hasGroundShadow(subject.id));
        shadow.opacity(getGroundShadowSettings(subject.id).intensity / 100);
      }
    }
    layer?.batchDraw();
    drawComparison();
    document.dispatchEvent(new Event("atelier:composition-changed"));
  }

  function buildStage(): void {
    destroyStage();
    if (!isActive()) return;
    const holder = document.createElement("div");
    holder.className = "multi-pet-stage";
    elements.preview.append(holder);
    stage = new Konva.Stage({
      container: holder,
      width: elements.preview.clientWidth,
      height: elements.preview.clientHeight,
    });
    layer = new Konva.Layer();
    stage.add(layer);

    // All ground shadows are below every pet; no shadow can cover another pet.
    for (const subject of orderedSubjects()) {
      const item = extracted.get(subject.id);
      if (!item || item.file !== subject.photo) continue;
      const shadow = new Konva.Image({
        image: getGroundShadowSprite(item.image),
        listening: false,
        visible: hasGroundShadow(subject.id),
      });
      shadowShapes.set(subject.id, shadow);
      layer.add(shadow);
    }

    for (const subject of orderedSubjects()) {
      const item = extracted.get(subject.id);
      if (!item || item.file !== subject.photo) continue;
      const shape = new Konva.Image({
        image: item.image,
        x: 0,
        y: 0,
        width: item.image.width,
        height: item.image.height,
        offsetX: item.image.width / 2,
        offsetY: item.image.height / 2,
        draggable: !mobileComposition.matches || zoomAdjusting,
        preventDefault: !mobileComposition.matches || zoomAdjusting,
        strokeScaleEnabled: false,
      });
      shape.on("pointerdown tap", () => setSelected(subject.id));
      shape.on("dragmove", () => {
        if (!stage) return;
        subject.position.x = clamp(shape.x() / stage.width(), 0, 1);
        subject.position.y = clamp(shape.y() / stage.height(), 0, 1);
        const shadow = shadowShapes.get(subject.id);
        if (shadow) {
          const actualScale = stage.height() * BASE_HEIGHT / item.image.height *
            subject.scale;
          const box = groundShadowBounds(
            item.image,
            shape.x(),
            shape.y(),
            actualScale,
            subject.id,
          );
          shadow.position({ x: box.x, y: box.y });
          shadow.size({ width: box.width, height: box.height });
          layer?.batchDraw();
        }
        drawComparison();
        document.dispatchEvent(new Event("atelier:composition-changed"));
      });
      shape.on("dragend", () => {
        applyPositions();
        save();
      });
      shapes.set(subject.id, shape);
      layer.add(shape);
    }
    applyPositions();
    if (selectedId && shapes.has(selectedId)) setSelected(selectedId);
    else if (atelierState.portrait.subjects[0]) {
      setSelected(atelierState.portrait.subjects[0].id);
    }
  }

  async function refresh(): Promise<void> {
    const currentRequest = ++requestId;
    const active = isActive();
    const hasSeveralPets = atelierState.portrait.subjects.length > 1;
    tools.hidden = !hasSeveralPets;
    syncZoomLayout();
    if (!hasSeveralPets) {
      shadowDetails.open = false;
      syncAdjustmentLayout();
    }
    elements.preview.classList.toggle("is-multi-pet-active", active);
    elements.preview.classList.toggle(
      "is-multi-pet-before-size",
      active && atelierState.canvas.sizeId === null,
    );
    destroyStage();
    hideInstantPreview();
    // canvasSizePreview replaces preview children on every size change.
    // Reattach the persistent progress UI after that replacement.
    if (active) elements.preview.append(loadingPanel);
    hideLoading();
    drawComparison();
    if (!active) {
      if (!hasSeveralPets) renderPetCards();
      if (hasSeveralPets) {
        status.textContent = t("canvasWaiting");
        picker.replaceChildren();
        atelierState.portrait.subjects.forEach((subject, index) => {
          picker.add(
            new Option(
              subject.name ||
                t("canvasPet").replace("{count}", String(index + 1)),
              subject.id,
            ),
          );
        });
        picker.disabled = true;
        renderPetCards();
        sizeSlider.disabled = true;
        frontButton.disabled = true;
        backButton.disabled = true;
        resetButton.disabled = true;
        shadowToggle.disabled = true;
        shadowDetails.hidden = true;
        shadowDetails.open = false;
        syncAdjustmentLayout();
      }
      return;
    }
    // Disable editing until all pet cutouts are available.
    picker.disabled = true;
    renderPetCards();
    sizeSlider.disabled = true;
    frontButton.disabled = true;
    backButton.disabled = true;
    resetButton.disabled = true;
    shadowToggle.disabled = true;
    shadowDetails.hidden = true;
    shadowDetails.open = false;
    syncAdjustmentLayout();

    status.textContent = t("canvasPreparing");
    const subjects = atelierState.portrait.subjects;
    picker.replaceChildren();
    subjects.forEach((subject, index) => {
      const option = new Option(
        subject.name || t("canvasPet").replace("{count}", String(index + 1)),
        subject.id,
      );
      picker.add(option);
    });

    // Only arrange defaults; never overwrite an existing customer arrangement.
    if (
      subjects.every((subject) =>
        subject.position.x === 0.5 && subject.position.y === 0.5
      )
    ) {
      subjects.forEach((subject, index) => {
        subject.position.x = (index + 1) / (subjects.length + 1);
        subject.position.y = 0.54;
      });
      save();
    }

    const pending = subjects.filter((subject) => {
      const cached = extracted.get(subject.id);
      return cached?.file !== subject.photo;
    });

    // Give immediate feedback on a first visit and when a photograph changes.
    if (pending.length > 0) {
      showInstantPreview();
      setLoading(
        t("canvasPreparingComposition"),
        t("canvasStarting"),
        0,
      );
    }

    let completed = 0;
    for (const subject of pending) {
      if (currentRequest !== requestId) return;
      const petName = subject.name ||
        t("canvasPet").replace(
          "{count}",
          String(subjects.indexOf(subject) + 1),
        );
      setLoading(
        t("canvasPreparingComposition"),
        t("canvasSeparating").replace("{name}", petName).replace(
          "{current}",
          String(completed + 1),
        ).replace("{total}", String(pending.length)),
        Math.round(completed / pending.length * 100),
      );
      try {
        const file = subject.photo;
        const cropped = await prepareSubject(subject);
        // Store completed results even if the layout changed while processing.
        if (
          atelierState.portrait.subjects.some((item) =>
            item.id === subject.id && item.photo === file
          )
        ) {
          extracted.set(subject.id, { file, image: cropped });
        }
        if (currentRequest !== requestId) return;
        completed++;
        setLoading(
          t("canvasPreparingComposition"),
          t("canvasPrepared").replace("{current}", String(completed)).replace(
            "{total}",
            String(pending.length),
          ),
          Math.round(completed / pending.length * 100),
        );
      } catch {
        if (currentRequest !== requestId) return;
        hideLoading();
        status.textContent = t("canvasIsolationError").replace(
          "{name}",
          petName,
        );
        return;
      }
    }
    if (currentRequest !== requestId) return;
    hideInstantPreview();
    buildStage();
    hideLoading();
    picker.disabled = false;
    renderPetCards();
    sizeSlider.disabled = false;
    frontButton.disabled = false;
    backButton.disabled = false;
    resetButton.disabled = false;
    shadowToggle.disabled = false;
    if (selectedId) syncShadowControls(selectedId);
    status.textContent = atelierState.canvas.sizeId === null
      ? t("canvasChooseSize")
      : "";
  }

  document.addEventListener("atelier:language-changed", () => {
    updateToolLabels();
    renderPetCards();
  });
  picker.addEventListener("change", () => setSelected(picker.value));
  shadowToggle.addEventListener("change", () => {
    if (!selectedId) return;
    setGroundShadow(selectedId, shadowToggle.checked);
    syncShadowControls(selectedId);
    const shadow = shadowShapes.get(selectedId);
    shadow?.visible(shadowToggle.checked);
    layer?.batchDraw();
    drawComparison();
    document.dispatchEvent(new Event("atelier:composition-changed"));
  });
  sizeSlider.addEventListener("input", () => {
    const subject = atelierState.portrait.subjects.find((item) =>
      item.id === selectedId
    );
    if (!subject) return;
    subject.scale = clamp(Number(sizeSlider.value), MIN_SCALE, MAX_SCALE);
    sizeValue.textContent = `${Math.round(subject.scale * 100)}%`;
    applyPositions();
  });
  sizeSlider.addEventListener("change", save);

  function moveLayer(direction: -1 | 1): void {
    const subjects = orderedSubjects();
    const index = subjects.findIndex((subject) => subject.id === selectedId);
    const next = index + direction;
    if (index < 0 || next < 0 || next >= subjects.length) return;
    // Reassign all layer numbers. Swapping two numbers can fail if a
    // restored composition contains duplicate or nonsequential values.
    const [selected] = subjects.splice(index, 1);
    subjects.splice(next, 0, selected);
    subjects.forEach((subject, position) => {
      subject.layer = position;
    });
    save();
    buildStage();
  }
  frontButton.addEventListener("click", () => moveLayer(1));
  backButton.addEventListener("click", () => moveLayer(-1));
  resetButton.addEventListener("click", () => {
    const subjects = atelierState.portrait.subjects;
    subjects.forEach((subject, index) => {
      subject.position = { x: (index + 1) / (subjects.length + 1), y: 0.54 };
      subject.scale = 1;
      subject.rotation = 0;
      subject.layer = index;
    });
    save();
    buildStage();
  });

  document.addEventListener("atelier:preview-updated", () => {
    void refresh();
  });
  document.addEventListener("atelier:subjects-changed", () => {
    void refresh();
  });
  const observer = new ResizeObserver(() => {
    if (stage) {
      stage.size({
        width: elements.preview.clientWidth,
        height: elements.preview.clientHeight,
      });
      applyPositions();
    }
    drawComparison();
  });
  observer.observe(elements.preview);
  observer.observe(elements.comparisonPreview);
  void refresh();
}
