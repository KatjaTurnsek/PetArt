import { preparePhoto, PhotoPreparationError } from "../app/preparePhoto";
import { EMPTY_PREVIEW_IMAGE } from "../app/emptyPreviewImage";
import { t } from "../i18n";
import { canvasSizes, squareCanvasSizes } from "../app/canvasSizes";
import { calculateCustomPrice } from "../app/canvasPricing";
import { getPetCutoutBlob } from "../app/petCutoutCache";
import { atelierState } from "../app/atelierState";
import { createGuidedAdvice } from "../components/guidedAdvice";
import { isUsingExamplePhotos } from "./photoUpload";
import {
  drawMultiPetComposition,
  preparePetCutout,
} from "../app/multiPetPreview";
import {
  loadBackgroundSelection,
  saveBackgroundSelection,
} from "../app/atelierChoiceStorage";
import { makeBlurredBackground } from "../app/graduatedBackground";
import { reconstructPetBackground } from "../app/reconstructPetBackground";
import { maskSubjectFromBlur } from "../app/maskedBlurBackground";
import { getGroundShadowSettings, hasGroundShadow, singlePetShadowId } from "../app/groundShadow";
import { initSinglePetShadow } from "../components/singlePetShadow";
import { COMPOSITION_REFERENCE_WIDTH, getCoverComposition } from "../app/compositionGeometry";

/**
 * Available background styles.
 */
export type BackgroundPreference =
  | "original"
  | "softened"
  | "neutral"
  | "personal";

/**
 * Curated colours for the neutral background.
 */
export type BackgroundTone = "ivory" | "stone" | "sage" | "umber" | "blue";

/**
 * Customer's background preferences.
 */
export interface BackgroundSelection {
  preference: BackgroundPreference;
  tone: BackgroundTone;
  photo: File | null;
  notes: string;
  blurStrength: "soft" | "natural" | "dreamy";
  blurFade: number; // 0 = blur stays near the top, 100 = reaches the ground
  backgroundZoom: number; // 100–160 percent
  backgroundX: number; // position in preview pixels at 100% width
  backgroundY: number; // position in preview pixels at 100% height
}

/**
 * Background state for the current Atelier session.
 */
export const backgroundSelection: BackgroundSelection = {
  preference: "original",
  tone: "ivory",
  photo: null,
  notes: "",
  blurStrength: "natural",
  blurFade: 55,
  backgroundZoom: 100,
  backgroundX: 0,
  backgroundY: 0,
};

const EXAMPLE_MEADOW_PATHS = [
  `${import.meta.env.BASE_URL}images/examples/example-background-desktop.webp`,
  `${import.meta.env.BASE_URL}images/example-background-desktop.webp`,
];
const EXAMPLE_MEADOW_NAME = "atelier-example-meadow.webp";
const EXAMPLE_MEADOW_TIMESTAMP = 1_700_000_000_000;

const MAX_IMAGE_SIZE = 15 * 1024 * 1024;

const ACCEPTED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

const BACKGROUND_PREFERENCES: BackgroundPreference[] = [
  "original",
  "softened",
  "neutral",
  "personal",
];

let checkPreviewReady = (): boolean => false;

/** Wait for the current artwork before capturing it from the framing stage. */
export async function waitForBackgroundPreview(): Promise<void> {
  const started = Date.now();
  while (!checkPreviewReady()) {
    if (Date.now() - started >= 60000) {
      throw new Error("The portrait preview is not ready.");
    }
    await new Promise<void>(resolve => window.setTimeout(resolve, 100));
  }
}

const BACKGROUND_TONES: BackgroundTone[] = [
  "ivory",
  "stone",
  "sage",
  "umber",
  "blue",
];

/**
 * Initialise Step 4 — Background Visualiser.
 */
export function initBackgroundSelection(): void {
  const preview = document.querySelector<HTMLElement>(
    "#background-live-preview",
  );

  const sceneImage = document.querySelector<HTMLImageElement>(
    "#background-scene-image",
  );

  const subjectImage = document.querySelector<HTMLImageElement>(
    "#background-subject-image",
  );

  const emptyMessage = document.querySelector<HTMLElement>(
    "#background-empty-message",
  );

  const previewFeedback = document.querySelector<HTMLElement>(
    "#background-preview-feedback",
  );

  const options = document.querySelectorAll<HTMLButtonElement>(
    ".background-option",
  );

  const swatches = document.querySelectorAll<HTMLButtonElement>(
    ".background-swatch",
  );

  const swatchPanel = document.querySelector<HTMLElement>(
    "#background-swatches",
  );

  const referencePanel = document.querySelector<HTMLElement>(
    "#background-reference",
  );

  const photoInput = document.querySelector<HTMLInputElement>(
    "#background-photo",
  );

  const uploadPreview = document.querySelector<HTMLElement>(
    "#background-photo-preview",
  );

  const uploadPreviewImage = document.querySelector<HTMLImageElement>(
    "#background-preview-image",
  );

  const removeButton = document.querySelector<HTMLButtonElement>(
    "#remove-background-photo",
  );

  const uploadFeedback = document.querySelector<HTMLElement>(
    "#background-upload-feedback",
  );

  const notesInput = document.querySelector<HTMLTextAreaElement>(
    "#background-notes",
  );
  const fineTune = document.querySelector<HTMLDetailsElement>("#background-finetune");
  const blurStrengthButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>("[data-blur-strength]"),
  );
  const blurFadeInput = document.querySelector<HTMLInputElement>(
    "#background-blur-fade",
  );
  const blurFadeValue = document.querySelector<HTMLOutputElement>(
    "#background-blur-fade-value",
  );
  const personalPosition = document.querySelector<HTMLElement>(
    "#background-personal-position",
  );
  const backgroundZoomInput = document.querySelector<HTMLInputElement>(
    "#background-zoom",
  );
  const backgroundZoomValue = document.querySelector<HTMLOutputElement>(
    "#background-zoom-value",
  );
  const resetAdjustments = document.querySelector<HTMLButtonElement>(
    "#background-reset-adjustments",
  );

  if (
    !preview ||
    !sceneImage ||
    !subjectImage ||
    !emptyMessage ||
    !previewFeedback ||
    !swatchPanel ||
    !referencePanel ||
    !photoInput ||
    !uploadPreview ||
    !uploadPreviewImage ||
    !removeButton ||
    !uploadFeedback ||
    !notesInput ||
    !fineTune ||
    !blurFadeInput ||
    !blurFadeValue ||
    !personalPosition ||
    !backgroundZoomInput ||
    !backgroundZoomValue ||
    !resetAdjustments ||
    blurStrengthButtons.length !== 3 ||
    options.length !== 4 ||
    swatches.length !== 5
  ) {
    throw new Error("Background visualiser elements not found");
  }

  const studioPreview = document.querySelector<HTMLElement>(".background-studio-preview");
  const adjustmentsArea = document.querySelector<HTMLElement>(".background-adjustments-area");
  const fineTuneDone = document.querySelector<HTMLButtonElement>("#background-finetune-done");
  const mobileFineTune = window.matchMedia("(max-width: 899px), (pointer: coarse)");
  const singleShadow = initSinglePetShadow(subjectImage, () => {
    updateComposition();
    if (atelierState.currentStep >= 5) document.dispatchEvent(new Event("atelier:background-preview-ready"));
  });
  const shadowDetails = singleShadow.details;
  const previewAnchor = document.createComment("Background preview position");
  studioPreview?.before(previewAnchor);

  /** Reuse the live preview, keeping it visible during fine-tuning at every viewport. */
  function syncAdjustmentLayout(scrollToControls = false): void {
    if (!studioPreview || !adjustmentsArea || !fineTune) return;
    const active = shadowDetails.open && !shadowDetails.hidden ? shadowDetails :
      fineTune.open && !fineTune.hidden ? fineTune : null;
    adjustmentsArea.classList.toggle("is-adjusting", Boolean(active));
    adjustmentsArea.classList.toggle("is-shadow-adjusting", active === shadowDetails);
    if (active) {
      if (studioPreview.parentElement === active) return;
      active.querySelector(".background-finetune-controls")?.before(studioPreview);
      if (scrollToControls) active.scrollIntoView({ block: "start" });
    } else if (studioPreview.parentElement !== previewAnchor.parentElement) {
      previewAnchor.after(studioPreview);
    }
  }

  fineTune.addEventListener("toggle", () => {
    if (fineTune.open) shadowDetails.open = false;
    syncAdjustmentLayout(true);
    syncFineTune();
  });
  shadowDetails.addEventListener("toggle", () => {
    if (shadowDetails.open) fineTune.open = false;
    syncAdjustmentLayout(true);
    syncFineTune();
  });
  mobileFineTune.addEventListener("change", () => syncFineTune());
  function finishAdjustment(details: HTMLDetailsElement): void {
    details.open = false;
    syncAdjustmentLayout();
    syncFineTune();
    details.querySelector("summary")?.focus({ preventScroll: true });
    studioPreview?.scrollIntoView({ block: "start" });
  }
  fineTuneDone?.addEventListener("click", () => finishAdjustment(fineTune));
  document.getElementById("background-shadow-done")?.addEventListener("click", () => finishAdjustment(shadowDetails));

  // The existing personal-background card doubles as an example-meadow card.
  // Reuse all its existing fine-tuning controls instead of introducing a second editor.
  const personalOption = Array.from(options).find(
    (button) => button.dataset.background === "personal",
  );
  const personalOptionTitle = personalOption?.querySelector<HTMLElement>(
    ".background-option-copy strong",
  );
  const personalOptionDescription = personalOption?.querySelector<HTMLElement>(
    ".background-option-copy span",
  );
  const meadowCredit = document.createElement("p");
  meadowCredit.className = "example-photo-credits";
  meadowCredit.hidden = true;
  meadowCredit.append("Example meadow photo by ");
  const meadowCreditLink = document.createElement("a");
  meadowCreditLink.href =
    "https://unsplash.com/photos/field-of-green-trees--F5ik109zfU";
  meadowCreditLink.textContent = "Madeleine Wilson";
  meadowCreditLink.target = "_blank";
  meadowCreditLink.rel = "noopener noreferrer";
  meadowCredit.append(meadowCreditLink, " on Unsplash.");
  referencePanel.insertAdjacentElement("afterend", meadowCredit);

  // A stable File identity lets existing background caches work across revisits.
  let meadowPromise: Promise<File> | null = null;
  let meadowFile: File | null = null;
  let meadowRequestVersion = 0;
  let meadowLoading = false;

  function loadMeadow(): Promise<File> {
    if (!meadowPromise) {
      meadowPromise = (async () => {
        for (const url of EXAMPLE_MEADOW_PATHS) {
          const response = await fetch(url);
          if (!response.ok) continue;

          const blob = await response.blob();
          if (!blob.type.startsWith("image/") || blob.size === 0) continue;

          // Vite may return index.html for an unknown asset URL.
          // Check the image itself rather than trusting a successful response.
          try {
            const bitmap = await createImageBitmap(blob);
            bitmap.close();
          } catch {
            continue;
          }

          return new File([blob], EXAMPLE_MEADOW_NAME, {
            type: blob.type,
            lastModified: EXAMPLE_MEADOW_TIMESTAMP,
          });
        }
        throw new Error(
          "Example meadow not found. Check that example-background-desktop.webp " +
            "is in public/images/examples/ or public/images/.",
        );
      })().catch((error: unknown) => {
        meadowPromise = null;
        throw error;
      });
    }
    return meadowPromise;
  }

  function selectExampleMeadow(): void {
    if (meadowLoading) return;
    meadowLoading = true;
    const version = ++meadowRequestVersion;
    void loadMeadow()
      .then((file) => {
        meadowFile = file;
        if (
          version !== meadowRequestVersion ||
          !isUsingExamplePhotos() ||
          backgroundSelection.preference !== "personal"
        ) {
          return;
        }
        if (backgroundSelection.photo !== file) {
          backgroundSelection.photo = file;
          persistBackground();
        }
        render();
        document.dispatchEvent(new Event("atelier:background-preview-ready"));
      })
      .catch((error: unknown) => {
        if (version !== meadowRequestVersion || !isUsingExamplePhotos()) return;
        elements.previewFeedback.textContent = error instanceof Error
          ? error.message
          : "The example meadow couldn't be loaded. Please try again.";
      })
      .finally(() => {
        meadowLoading = false;
      });
  }

  /** Keep demo scenery separate from customers' uploaded reference photos. */
  function syncExampleBackground(): void {
    const example = isUsingExamplePhotos();
    if (personalOptionTitle) {
      personalOptionTitle.textContent = example
        ? t("bgExample")
        : t("bgPersonal");
    }
    if (personalOptionDescription) {
      personalOptionDescription.textContent = example
        ? t("bgExampleDesc")
        : t("bgPersonalDesc");
    }
    if (personalOption) {
      personalOption.setAttribute(
        "aria-controls",
        example ? "background-finetune" : "background-reference",
      );
    }
    meadowCredit.hidden = !example ||
      backgroundSelection.preference !== "personal";
    elements.referencePanel.hidden = example ||
      backgroundSelection.preference !== "personal";
    elements.photoInput.disabled = example;

    // A demo image must never silently become a customer's background reference.
    if (!example && backgroundSelection.photo?.name === EXAMPLE_MEADOW_NAME) {
      backgroundSelection.photo = null;
      if (backgroundSelection.preference === "personal") {
        backgroundSelection.preference = "neutral";
      }
      persistBackground();
    }
    if (example && backgroundSelection.preference === "personal") {
      // Never carry a customer-uploaded scenery file into the example session.
      if (backgroundSelection.photo?.name !== EXAMPLE_MEADOW_NAME) {
        backgroundSelection.photo = null;
      }
      if (
        backgroundSelection.photo === null ||
        (meadowFile !== null && backgroundSelection.photo !== meadowFile)
      ) {
        // A restored File may have the same name; load the canonical example asset.
        selectExampleMeadow();
      }
    }
  }

  const elements = {
    preview,
    sceneImage,
    subjectImage,
    emptyMessage,
    previewFeedback,
    swatchPanel,
    referencePanel,
    photoInput,
    uploadPreview,
    uploadPreviewImage,
    removeButton,
    uploadFeedback,
    notesInput,
    fineTune,
    blurFadeInput,
    blurFadeValue,
    personalPosition,
    backgroundZoomInput,
    backgroundZoomValue,
    resetAdjustments,
  };

  // Keep the source image sharp at the bottom; fade in a separately blurred image
  // toward the top. Both layers use identical positioning and object-fit rules.
  const blurredImage = document.createElement("img");
  blurredImage.className = "background-graduated-blur";
  blurredImage.alt = "";
  blurredImage.hidden = true;
  elements.sceneImage.insertAdjacentElement("afterend", blurredImage);

  const blurredUrls = new WeakMap<File, Map<string, string>>();
  const blurredPending = new WeakMap<File, Set<string>>();
  let currentBlurFile: File | null = null;
  let currentBlurStrength = "";

  // Only for the single-pet Softened option. Generated once per photograph,
  // without running segmentation again; all other background modes are untouched.
  const reconstructedScenes = new WeakMap<File, File>();
  const reconstructionPending = new WeakSet<File>();
  const reconstructionFailed = new WeakSet<File>();

  function getReconstructedScene(
    photo: File,
  ): File | null {
    const cached = reconstructedScenes.get(photo);
    if (cached) return cached;
    if (reconstructionPending.has(photo) || reconstructionFailed.has(photo)) {
      return null;
    }

    reconstructionPending.add(photo);
    void getPetCutoutBlob(photo)
      .then((cutout) => reconstructPetBackground(photo, cutout))
      .then((sceneFile) => {
        reconstructedScenes.set(photo, sceneFile);
        if (
          atelierState.portrait.photo === photo &&
          backgroundSelection.preference === "softened"
        ) {
          render();
          document.dispatchEvent(new Event("atelier:background-preview-ready"));
        }
      })
      .catch((error: unknown) => {
        console.error("Could not reconstruct the pet-free background", error);
        reconstructionFailed.add(photo);
        if (
          atelierState.portrait.photo === photo &&
          backgroundSelection.preference === "softened"
        ) {
          elements.previewFeedback.textContent =
            "We couldn't rebuild the scenery for this photograph. Showing the original.";
        }
      })
      .finally(() => reconstructionPending.delete(photo));
    return null;
  }

  function getBlurredUrl(file: File, foregroundUrl?: string): string | null {
    const strength = backgroundSelection.blurStrength;
    const cached = blurredUrls.get(file)?.get(strength);
    if (cached) return cached;

    let pending = blurredPending.get(file);
    if (!pending) {
      pending = new Set<string>();
      blurredPending.set(file, pending);
    }
    if (!pending.has(strength)) {
      pending.add(strength);
      void makeBlurredBackground(file, strength)
        .then(async (url) => {
          if (!foregroundUrl) return url;
          try {
            return await maskSubjectFromBlur(url, foregroundUrl);
          } finally {
            URL.revokeObjectURL(url);
          }
        })
        .then((url) => {
          let versions = blurredUrls.get(file);
          if (!versions) {
            versions = new Map<string, string>();
            blurredUrls.set(file, versions);
          }
          versions.set(strength, url);
          if (currentBlurFile === file && currentBlurStrength === strength) {
            render();
            document.dispatchEvent(new Event("atelier:background-preview-ready"));
          }
        })
        .catch(() => {
          if (currentBlurFile === file && currentBlurStrength === strength) {
            elements.previewFeedback.textContent =
              "The blur couldn't be prepared. Showing the original background.";
          }
        })
        .finally(() => pending?.delete(strength));
    }
    return null;
  }

  function setScenePhoto(file: File | null, originalUrl: string | null, foregroundUrl?: string): void {
    const photographic = backgroundSelection.preference === "softened" ||
      backgroundSelection.preference === "personal";
    blurredImage.hidden = true;
    currentBlurFile = photographic ? file : null;
    currentBlurStrength = backgroundSelection.blurStrength;
    if (!file || !originalUrl) return;

    elements.sceneImage.src = originalUrl;
    elements.sceneImage.hidden = false;
    // Keep the underlying photograph SHARP. Only the graduated overlay
    // is blurred; otherwise the ground stays blurred even at 0%.
    elements.sceneImage.style.filter = "none";
    if (!photographic) return;

    // The softened original uses a pet-free texture with a protected foreground.
    // Personal scenery uses the blurred texture without a pet mask.
    const finalBlurUrl = getBlurredUrl(file, foregroundUrl);
    if (finalBlurUrl) {
      blurredImage.src = finalBlurUrl;
      blurredImage.hidden = false;
    }
  }

  function applyBlurFade(): void {
    const fade = Math.min(100, Math.max(0, backgroundSelection.blurFade));
    // Always fully blurred at the top. At 0 the bottom half stays sharp;
    // at 100 the blurred layer extends all the way toward the ground.
    const start = 0;
    const end = Math.round(35 + fade * 0.65);
    blurredImage.style.maskImage =
      `linear-gradient(to bottom, black ${start}%, transparent ${end}%)`;
    blurredImage.style.webkitMaskImage = blurredImage.style.maskImage;
  }

  function syncFineTune(): void {
    const mode = backgroundSelection.preference;
    const available =
      mode === "personal" &&
      Boolean(backgroundSelection.photo) &&
      !isUsingExamplePhotos();
    elements.fineTune.hidden = !available;
    if (!available) fineTune!.open = false;
    syncAdjustmentLayout();
    elements.personalPosition.hidden = mode !== "personal";
    blurStrengthButtons.forEach((button) => {
      const selected =
        button.dataset.blurStrength === backgroundSelection.blurStrength;
      button.classList.toggle("is-selected", selected);
      button.setAttribute("aria-pressed", String(selected));
    });
    elements.blurFadeInput.value = String(backgroundSelection.blurFade);
    elements.blurFadeValue.textContent = `${backgroundSelection.blurFade}%`;
    elements.backgroundZoomInput.value = String(
      backgroundSelection.backgroundZoom,
    );
    elements.backgroundZoomValue.textContent =
      `${backgroundSelection.backgroundZoom}%`;
    elements.preview.classList.toggle(
      "is-background-draggable",
      mode === "personal" && Boolean(backgroundSelection.photo) &&
        (!mobileFineTune.matches || elements.fineTune.open),
    );
    const hint = document.getElementById("background-drag-hint");
    if (hint) hint.hidden = mobileFineTune.matches || !(mode === "personal" && Boolean(backgroundSelection.photo));
    applyBlurFade();
  }

  // Multi-pet Step 4 uses the same normalized arrangement as Step 3.
  // The overlay is injected so the existing HTML does not need replacing.
  const multiImage = document.createElement("img");
  multiImage.src = EMPTY_PREVIEW_IMAGE;
  multiImage.className = "background-multi-pet-image";
  multiImage.alt = "Your arranged pets";
  multiImage.hidden = true;
  elements.preview.append(multiImage);
  let multiProcessing = false;
  let multiRequest = 0;
  let multiModeWasActive = false;
  let lastMultiPreviewKey = "";

  // Serialize IndexedDB writes; later changes must never be overwritten by earlier saves.
  let saveQueue: Promise<void> = Promise.resolve();
  let hasChangedBackground = false;

  function persistBackground(): void {
    hasChangedBackground = true;
    const snapshot = { ...backgroundSelection };
    saveQueue = saveQueue
      .catch(() => undefined)
      .then(() => saveBackgroundSelection(snapshot))
      .catch(() => {
        elements.uploadFeedback.textContent =
          "Your background is visible, but we couldn't save it for a future visit.";
      });
  }

  function setMultiPreviewImage(canvas: HTMLCanvasElement | null): void {
    if (!canvas) {
      multiImage.hidden = true;
      multiImage.src = EMPTY_PREVIEW_IMAGE;
      lastMultiPreviewKey = "";
      return;
    }
    // toDataURL is synchronous, so the image is updated before navigation.
    multiImage.src = canvas.toDataURL("image/png");
    multiImage.hidden = false;
  }

  async function prepareMultiPets(version: number): Promise<void> {
    if (multiProcessing) return;
    multiProcessing = true;
    try {
      const subjects = [...atelierState.portrait.subjects];
      for (let i = 0; i < subjects.length; i++) {
        if (version !== multiRequest) return;
        elements.previewFeedback.textContent = `Preparing pet ${
          i + 1
        } of ${subjects.length}…`;
        await preparePetCutout(subjects[i]);
      }
      if (version === multiRequest) {
        render();
        document.dispatchEvent(new Event("atelier:background-preview-ready"));
      }
    } catch {
      if (version === multiRequest) {
        elements.previewFeedback.textContent =
          "We couldn't prepare every pet. Please return to Step 3 and check the photographs.";
      }
    } finally {
      multiProcessing = false;
    }
  }

  function renderMultiPets(): void {
    singleShadow.hide();
    syncAdjustmentLayout();
    multiModeWasActive = true;
    const optionsForMultiple = options;
    optionsForMultiple.forEach((button) => {
      const unavailable = button.dataset.background === "original" ||
        button.dataset.background === "softened";
      button.disabled = unavailable;
      button.setAttribute("aria-disabled", String(unavailable));
      button.title = unavailable ? t("bgRestriction") : "";
    });

    if (
      backgroundSelection.preference === "original" ||
      backgroundSelection.preference === "softened"
    ) {
      backgroundSelection.preference = "neutral";
    }
    updateSceneryUrl();
    updateCanvasShape();
    renderOptions();
    renderSceneryUpload();
    elements.preview.dataset.mode = backgroundSelection.preference;
    elements.preview.dataset.display = "multi";
    applyBackgroundEffects();
    syncFineTune();
    elements.sceneImage.hidden = true;
    blurredImage.hidden = true;
    if (
      backgroundSelection.preference === "personal" && sceneryUrl &&
      backgroundSelection.photo
    ) {
      setScenePhoto(backgroundSelection.photo, sceneryUrl);
    }
    applySceneTransform();
    elements.subjectImage.hidden = true;
    elements.emptyMessage.hidden = true;

    // Render at the same aspect ratio as the displayed canvas.
    // Using the element's real height avoids stretching the transparent layer.
    const width = Math.max(1, Math.round(elements.preview.clientWidth || 380));
    const ratio = Number(elements.preview.style.getPropertyValue("--background-aspect")) || 0.8;
    const measuredHeight = elements.preview.clientHeight;
    const height = Math.max(1, Math.round(measuredHeight || width / ratio));
    // A background style change does not alter the pet cutouts or positions.
    // Reuse the prepared overlay until the composition or preview size changes.
    const previewKey = JSON.stringify({
      width,
      height,
      subjects: atelierState.portrait.subjects.map((subject) => ({
        id: subject.id,
        file: [
          subject.photo.name,
          subject.photo.size,
          subject.photo.lastModified,
        ],
        position: subject.position,
        scale: subject.scale,
        rotation: subject.rotation,
        layer: subject.layer,
        groundShadow: hasGroundShadow(subject.id),
        shadowSettings: getGroundShadowSettings(subject.id),
      })),
    });
    const needsDrawing = lastMultiPreviewKey !== previewKey ||
      multiImage.hidden;
    const composite = needsDrawing
      ? drawMultiPetComposition(width, height)
      : null;
    if (needsDrawing && composite) {
      setMultiPreviewImage(composite);
      lastMultiPreviewKey = previewKey;
    } else if (needsDrawing) {
      setMultiPreviewImage(null);
    }
    if (composite || !multiImage.hidden) {
      elements.previewFeedback.textContent =
        backgroundSelection.preference === "personal" && !sceneryUrl
          ? t("bgAddPhoto")
          : "";
    } else {
      elements.previewFeedback.textContent = t("bgPreparingPets");
      if (!multiProcessing) {
        const version = ++multiRequest;
        void prepareMultiPets(version);
      }
    }
  }

  // Original pet photograph.
  let currentPetFile: File | null = null;
  let petUrl: string | null = null;
  let petDimensions: { width: number; height: number } | null = null;

  // Optional uploaded scenery.
  let currentSceneryFile: File | null = null;
  let sceneryUrl: string | null = null;

  // Transparent foreground generated by U²-Netp.
  let maskFile: File | null = null;
  let maskUrl: string | null = null;

  // Avoid processing the same photograph repeatedly.
  let processingFile: File | null = null;
  let failedFile: File | null = null;

  // Prevent outdated processing results from being applied.
  let processingVersion = 0;

  /**
   * Update the pet photograph URL only when the
   * customer chooses a different photograph.
   */
  function updatePetUrl(): void {
    const file = atelierState.portrait.photo;

    if (file === currentPetFile) {
      return;
    }

    if (petUrl) {
      URL.revokeObjectURL(petUrl);
    }

    if (maskUrl) {
      URL.revokeObjectURL(maskUrl);
    }

    currentPetFile = file;

    petUrl = file ? URL.createObjectURL(file) : null;
    petDimensions = null;
    if (file && petUrl) {
      const photo = new Image();
      photo.onload = () => {
        if (currentPetFile !== file) return;
        petDimensions = { width: photo.naturalWidth, height: photo.naturalHeight };
        if (atelierState.portrait.subjects.length <= 1) {
          updateComposition();
          if (atelierState.currentStep >= 4) document.dispatchEvent(new Event("atelier:background-preview-ready"));
        }
      };
      photo.src = petUrl;
    }

    maskFile = null;
    maskUrl = null;
    processingFile = null;
    failedFile = null;

    // Invalidate any processing result from an older photo.
    processingVersion++;
  }

  /**
   * Update the optional scenery photograph URL.
   */
  function updateSceneryUrl(): void {
    const file = backgroundSelection.photo;

    if (file === currentSceneryFile) {
      return;
    }

    if (sceneryUrl) {
      URL.revokeObjectURL(sceneryUrl);
    }

    currentSceneryFile = file;

    sceneryUrl = file ? URL.createObjectURL(file) : null;
  }

  /**
   * Match the preview to the canvas shape
   * and dimensions chosen in Step 3.
   */
  function updateCanvasShape(): void {
    const { width, height, shape } = atelierState.canvas;

    let aspectRatio: number;

    if (width !== null && height !== null && width > 0 && height > 0) {
      aspectRatio = width / height;
    } else {
      switch (shape) {
        case "portrait":
          aspectRatio = 4 / 5;
          break;

        case "landscape":
          aspectRatio = 5 / 4;
          break;

        case "square":
          aspectRatio = 1;
          break;
      }
    }

    elements.preview.style.aspectRatio = String(aspectRatio);
    elements.preview.style.setProperty("--background-aspect", String(aspectRatio));
    const caption = document.getElementById("background-canvas-caption");
    if (caption) {
      const actualShape = width && height ? (width === height ? "square" : width > height ? "landscape" : "portrait") : shape;
      const shapeLabel = t(actualShape === "square" ? "canvasSquare" : actualShape === "landscape" ? "canvasLandscape" : "canvasPortrait");
      const sizeId = atelierState.canvas.sizeId;
      const size = [...canvasSizes, ...squareCanvasSizes].find((item) => item.id === sizeId);
      const amount = sizeId === "custom" && width && height ? calculateCustomPrice(width, height) : size?.price;
      const price = amount == null ? t("canvasRequest") : `${sizeId === "custom" || size?.estimated ? `${t("canvasEstimate")} ` : ""}${amount.toLocaleString("en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 })}`;
      caption.textContent = width && height ? `${width} × ${height} cm · ${shapeLabel} · ${price}` : shapeLabel;
    }
  }

  /**
   * Curated mottled backgrounds for portrait previews.
   */
  const backgroundColours: Record<
    BackgroundTone,
    { top: string; middle: string; bottom: string }
  > = {
    ivory: {
      top: "#EBDCC7",
      middle: "#C5AA8C",
      bottom: "#85705D",
    },
    stone: {
      top: "#E3DED3",
      middle: "#B5A99B",
      bottom: "#6F645A",
    },
    sage: {
      top: "#CCD1B5",
      middle: "#899374",
      bottom: "#454F38",
    },
    umber: {
      top: "#D9B38D",
      middle: "#9A7656",
      bottom: "#503B2D",
    },
    blue: {
      top: "#C6D2D2",
      middle: "#8B9FA6",
      bottom: "#4B626D",
    },
  };

  /**
   * Applies the selected background effect.
   * Keeps visual effects independent of the pet mask.
   */
  function applyBackgroundEffects(): void {
    const mode = backgroundSelection.preference;
    const scene = elements.preview.querySelector<HTMLElement>(
      "#background-scene",
    );

    if (!scene) {
      throw new Error("Background scene element not found");
    }

    // Visual blur is controlled exclusively in src/styles/background.css.
    scene.style.backgroundImage = "";
    scene.style.backgroundColor = "";

    if (mode === "neutral") {
      const colour = backgroundColours[backgroundSelection.tone];

      scene.style.backgroundColor = colour.middle;

      scene.style.backgroundImage = `
    radial-gradient(
      ellipse at 18% 18%,
      rgba(255, 250, 236, 0.38),
      transparent 52%
    ),
    radial-gradient(
      ellipse at 82% 30%,
      rgba(255, 244, 222, 0.22),
      transparent 48%
    ),
    radial-gradient(
      ellipse at 24% 75%,
      rgba(62, 47, 37, 0.18),
      transparent 54%
    ),
    radial-gradient(
      ellipse at 80% 88%,
      rgba(47, 37, 29, 0.24),
      transparent 55%
    ),
    linear-gradient(
      180deg,
      ${colour.top} 0%,
      ${colour.middle} 50%,
      ${colour.bottom} 100%
    )
  `;
    }
  }

  function applySceneTransform(): void {
    const factor = 1.06 * (backgroundSelection.backgroundZoom / 100);

    const x = backgroundSelection.backgroundX;
    const y = backgroundSelection.backgroundY;

    const transform = `translate(${x}%, ${y}%) scale(${factor})`;

    for (const image of [elements.sceneImage, blurredImage]) {
      resetCoverLayer(image);
      image.style.transform = transform;
    }
  }

  /**
   * Applies the composition from Step 3.
   *
   * Original photo and pet foreground use matching
   * positioning. Apply the full source-image cover rectangle to each layer.
   */
  function resetCoverLayer(image: HTMLImageElement): void {
    for (const property of ["left", "right", "top", "bottom", "width", "height", "object-fit", "aspect-ratio", "transform"]) {
      image.style.removeProperty(property);
    }
  }

  function updateComposition(): void {
    const { zoom, offsetX, offsetY } = atelierState.composition;
    const ratio = Number(elements.preview.style.getPropertyValue("--background-aspect")) || 0.8;
    const crop = petDimensions && getCoverComposition(ratio, petDimensions.width, petDimensions.height, zoom, offsetX, offsetY);
    const personalScene = backgroundSelection.preference === "personal" && elements.preview.dataset.display === "composite";
    const layers = personalScene ? [elements.subjectImage] : [elements.sceneImage, blurredImage, elements.subjectImage];
    for (const image of layers) {
      resetCoverLayer(image);
      if (!crop) continue; // CSS cover keeps the preview filled while decoding.
      // Calculate the actual upper-left corner; no translated percentage
      // heights or intrinsic-image centring are needed by WebKit.
      image.style.left = `${(COMPOSITION_REFERENCE_WIDTH - crop.width + 2 * crop.offsetX) / (2 * COMPOSITION_REFERENCE_WIDTH) * 100}%`;
      image.style.top = `${(crop.canvasHeight - crop.height + 2 * crop.offsetY) / (2 * crop.canvasHeight) * 100}%`;
      image.style.right = "auto";
      image.style.bottom = "auto";
      image.style.width = `${crop.width / COMPOSITION_REFERENCE_WIDTH * 100}%`;
      // Resolve height from width and the actual source ratio, rather than a
      // percentage height inside an aspect-ratio-sized containing block.
      image.style.height = "auto";
      image.style.aspectRatio = String(crop.width / crop.height);
      image.style.objectFit = "fill";
    }
    if (personalScene) applySceneTransform();
    singleShadow.render(crop || null,
      !elements.subjectImage.hidden && elements.preview.dataset.display === "composite" &&
      (backgroundSelection.preference === "neutral" || backgroundSelection.preference === "personal"));
    syncAdjustmentLayout();
  }

  /**
   * Generate a transparent pet foreground using
   * our own U²-Netp / ONNX Runtime Web service.
   *
   * The original photograph is never modified.
   */
  async function prepareForeground(file: File, version: number): Promise<void> {
    if (processingFile === file || maskFile === file || failedFile === file) {
      return;
    }

    processingFile = file;

    elements.previewFeedback.textContent = t("bgPreparing");

    try {
      // Calls src/services/backgroundRemoval.ts
      const transparentImage = await getPetCutoutBlob(file);

      // Ignore results from an old photograph.
      if (
        version !== processingVersion || atelierState.portrait.photo !== file
      ) {
        return;
      }

      if (maskUrl) {
        URL.revokeObjectURL(maskUrl);
      }

      maskUrl = URL.createObjectURL(transparentImage);
      maskFile = file;
      failedFile = null;

      render();
      document.dispatchEvent(new Event("atelier:background-preview-ready"));
    } catch {
      if (
        version === processingVersion && atelierState.portrait.photo === file
      ) {
        failedFile = file;

        elements.previewFeedback.textContent =
          "We couldn't separate your pet automatically. " +
          "You can still use your original photograph.";
      }
    } finally {
      if (version === processingVersion) {
        processingFile = null;
      }
    }
  }

  // Guide Me stays beside the selected option, not above the entire screen.
  // This is advice only: it never changes the customer's background preference.
  const guidance = createGuidedAdvice({ id: "background-guidance" });
  guidance.element.classList.add("background-guided-advice");

  /** Updates artist advice without altering the selected background. */
  function updateGuidedAdvice(): void {
    guidance.syncVisibility();
    if (guidance.element.hidden) return;

    const multiplePets = atelierState.portrait.subjects.length > 1;
    const advice: Record<BackgroundPreference, string> = {
      original:
        "Keep the original setting when it is part of the memory you want to preserve. " +
        "I'll make sure your pet remains the focus.",
      softened:
        "Softening the surroundings can draw attention to your pet's expression " +
        "while keeping the feeling of the original photograph.",
      neutral: multiplePets
        ? "A simple, shared background helps bring pets from different photographs " +
          "together naturally, without competing with their expressions."
        : "A softly mottled background is a timeless choice when you want " +
          "your pet's personality to take centre stage.",
      personal: isUsingExamplePhotos()
        ? "Try adjusting the meadow's softness and position to find the feeling you like. " +
          "These are ideas for your portrait, not fixed painting instructions."
        : "A favourite garden or meaningful place can make a portrait even more personal. " +
          "You can upload a separate scenery photograph to explore the idea.",
    };
    guidance.update(advice[backgroundSelection.preference]);

    // Place the note directly after the selected card in the options column.
    const selectedButton = Array.from(options).find(
      (button) => button.dataset.background === backgroundSelection.preference,
    );
    const selectedCard = selectedButton?.closest<HTMLElement>(
      ".background-option-card",
    );
    if (selectedCard) {
      selectedCard.insertAdjacentElement("afterend", guidance.element);
    }
  }

  /**
   * Update selected background cards and swatches.
   */
  function renderOptions(): void {
    options.forEach((button) => {
      const selected =
        button.dataset.background === backgroundSelection.preference;

      button.classList.toggle("is-selected", selected);

      button.setAttribute("aria-pressed", String(selected));
      button.closest(".background-option-card")?.classList.toggle("is-selected", selected);
    });

    swatches.forEach((button) => {
      const selected = button.dataset.tone === backgroundSelection.tone;

      button.classList.toggle("is-selected", selected);

      button.setAttribute("aria-pressed", String(selected));
    });

    elements.swatchPanel.hidden = backgroundSelection.preference !== "neutral";

    elements.referencePanel.hidden = isUsingExamplePhotos() ||
      backgroundSelection.preference !== "personal";

    const restriction = document.getElementById("background-multi-restriction");
    if (restriction) restriction.hidden = atelierState.portrait.subjects.length <= 1;
    elements.preview.dataset.tone = backgroundSelection.tone;
    updateGuidedAdvice();
  }

  /**
   * Display the uploaded scenery thumbnail.
   */
  function renderSceneryUpload(): void {
    const choose = document.getElementById("background-choose-photo");
    if (choose) choose.hidden = Boolean(sceneryUrl);
    if (!sceneryUrl) {
      elements.uploadPreview.hidden = true;

      elements.uploadPreviewImage.src = EMPTY_PREVIEW_IMAGE;
      return;
    }

    elements.uploadPreviewImage.src = sceneryUrl;
    elements.uploadPreview.hidden = false;
  }

  /**
   * Render the original photograph without changes.
   */
  function renderOriginal(): void {
    if (!petUrl) {
      return;
    }

    elements.sceneImage.src = petUrl;
    elements.sceneImage.hidden = false;
    elements.sceneImage.style.filter = "none";
    blurredImage.hidden = true;

    elements.subjectImage.hidden = true;

    elements.preview.dataset.display = "original";

    elements.previewFeedback.textContent = "";

    updateComposition();
  }

  /**
   * Display the current visualisation.
   */
  function render(): void {
    syncExampleBackground();
    if (atelierState.portrait.subjects.length > 1) {
      renderMultiPets();
      return;
    }
    if (multiModeWasActive) {
      multiModeWasActive = false;
      ++multiRequest;
      setMultiPreviewImage(null);
      options.forEach((button) => {
        button.disabled = false;
        button.removeAttribute("aria-disabled");
        button.removeAttribute("title");
      });
    }
    updatePetUrl();
    updateSceneryUrl();
    updateCanvasShape();
    renderOptions();
    renderSceneryUpload();
    syncFineTune();
    blurredImage.hidden = true;

    const mode = backgroundSelection.preference;
    const file = atelierState.portrait.photo;

    elements.preview.dataset.mode = mode;
    // Never leave the previous softened filter applied when changing styles.
    elements.sceneImage.style.filter = "none";
    applyBackgroundEffects();

    if (mode === "original" || mode === "softened" || maskFile !== file || !maskUrl) {
      singleShadow.hide();
      syncAdjustmentLayout();
    }
    const hasPhoto = Boolean(file && petUrl);

    elements.emptyMessage.hidden = hasPhoto;

    if (!hasPhoto || !petUrl) {
      elements.sceneImage.hidden = true;
      elements.subjectImage.hidden = true;

      elements.sceneImage.src = EMPTY_PREVIEW_IMAGE;
      elements.subjectImage.src = EMPTY_PREVIEW_IMAGE;

      elements.previewFeedback.textContent = "";

      return;
    }

    // Original background requires no AI processing.
    if (mode === "original") {
      renderOriginal();
      return;
    }

    const foregroundReady = maskFile === file && maskUrl !== null;

    if (!foregroundReady || !maskUrl) {
      // Keep the photograph visible while
      // the transparent foreground is prepared.
      elements.sceneImage.src = petUrl;
      elements.sceneImage.hidden = false;

      elements.subjectImage.hidden = true;

      elements.preview.dataset.display = "original";

      updateComposition();

      if (file && processingFile !== file && failedFile !== file) {
        const version = processingVersion;

        void prepareForeground(file, version);
      }

      if (failedFile === file) {
        elements.previewFeedback.textContent =
          "Background removal wasn't successful. " +
          "Your original photograph is preserved.";
      }

      return;
    }

    // Foreground is ready.
    elements.preview.dataset.display = "composite";

    if (elements.subjectImage.src !== maskUrl) elements.subjectImage.src = maskUrl;
    elements.subjectImage.hidden = false;

    switch (mode) {
      case "softened": {
        // Reconstruct pet-free scenery before preparing the protected blur.
        const reconstructed = file ? getReconstructedScene(file) : null;
        // Preserve the actual photograph as the sharp base. Only the pet-free,
        // foreground-masked blur is blended over it, so reconstruction artifacts
        // cannot replace the original animal or the sharp lower scenery.
        elements.subjectImage.hidden = true;
        if (reconstructed) {
          setScenePhoto(reconstructed, petUrl, maskUrl);
        } else {
          // Show the original photo while the lightweight local fill runs.
          // Do not render a blurred duplicate of the dog during preparation.
          currentBlurFile = null;
          elements.sceneImage.src = petUrl;
          elements.sceneImage.hidden = false;
          blurredImage.hidden = true;
          if (file && !reconstructionFailed.has(file)) {
            elements.previewFeedback.textContent =
              t("bgPreparingSoft");
          }
        }
        break;
      }

      case "neutral":
        // CSS generates the warm mottled background.
        elements.sceneImage.hidden = true;
        break;

      case "personal":
        if (sceneryUrl && backgroundSelection.photo) {
          setScenePhoto(backgroundSelection.photo, sceneryUrl);
        } else {
          // Show neutral fallback until scenery is uploaded.
          elements.sceneImage.hidden = true;
        }
        break;
    }

    const waitingForScene = mode === "softened" &&
      file &&
      !reconstructedScenes.has(file) &&
      !reconstructionFailed.has(file);
    elements.previewFeedback.textContent = waitingForScene
      ? t("bgPreparingSoft")
      : mode === "softened" && file && reconstructionFailed.has(file)
      ? "We couldn't rebuild the scenery for this photograph. Showing the original."
      : mode === "personal" && !sceneryUrl
      ? t("bgAddPhoto")
      : "";

    updateComposition();
  }

  /**
   * Handle background preference buttons.
   */
  options.forEach((button) => {
    button.addEventListener("click", () => {
      const value = button.dataset.background;

      if (!BACKGROUND_PREFERENCES.includes(value as BackgroundPreference)) {
        return;
      }

      backgroundSelection.preference = value as BackgroundPreference;
      persistBackground();
      render();
    });
  });

  /**
   * Handle neutral background colour variations.
   */
  swatches.forEach((button) => {
    button.addEventListener("click", () => {
      const tone = button.dataset.tone;

      if (!BACKGROUND_TONES.includes(tone as BackgroundTone)) {
        return;
      }

      backgroundSelection.tone = tone as BackgroundTone;
      persistBackground();
      render();
    });
  });

  /**
   * Validate and store the uploaded scenery.
   */
  document.getElementById("background-choose-photo")?.addEventListener("click", () => elements.photoInput.click());
  document.getElementById("background-replace-photo")?.addEventListener("click", () => elements.photoInput.click());
  let sceneryUploadVersion = 0;
  elements.photoInput.addEventListener("change", async () => {
    if (isUsingExamplePhotos()) {
      elements.photoInput.value = "";
      return;
    }
    const selected = elements.photoInput.files?.[0];
    if (!selected) return;
    const version = ++sceneryUploadVersion;
    const previous = backgroundSelection.photo;
    elements.uploadFeedback.textContent = t("photoFilePreparing");
    let file: File;
    try {
      file = await preparePhoto(selected);
    } catch (error) {
      if (version === sceneryUploadVersion) elements.uploadFeedback.textContent = t(
        error instanceof PhotoPreparationError && error.reason === "size" ? "bgSizeError" : "photoDecodeError",
      );
      return;
    } finally {
      if (version === sceneryUploadVersion) elements.photoInput.value = "";
    }
    if (version !== sceneryUploadVersion || atelierState.currentStep !== 4 ||
        backgroundSelection.photo !== previous || backgroundSelection.preference !== "personal") return;

    if (!ACCEPTED_IMAGE_TYPES.has(file.type)) {
      elements.uploadFeedback.textContent =
        t("bgTypeError");

      elements.photoInput.value = "";
      return;
    }

    if (file.size > MAX_IMAGE_SIZE) {
      elements.uploadFeedback.textContent =
        t("bgSizeError");

      elements.photoInput.value = "";
      return;
    }

    backgroundSelection.photo = file;
    persistBackground();

    elements.uploadFeedback.textContent = "";

    render();
  });

  /**
   * Remove the uploaded background reference.
   */
  elements.removeButton.addEventListener("click", () => {
    ++sceneryUploadVersion;
    backgroundSelection.photo = null;
    persistBackground();

    elements.photoInput.value = "";
    elements.uploadFeedback.textContent = "";

    render();
  });

  // Fine-tuning affects only the scenery, never the pet foreground.
  blurStrengthButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const choice = button.dataset.blurStrength;
      if (choice !== "soft" && choice !== "natural" && choice !== "dreamy") {
        return;
      }
      backgroundSelection.blurStrength = choice;
      persistBackground();
      render();
    });
  });

  elements.blurFadeInput.addEventListener("input", () => {
    backgroundSelection.blurFade = Number(elements.blurFadeInput.value);
    applyBlurFade();
    elements.blurFadeValue.textContent = `${backgroundSelection.blurFade}%`;
  });
  elements.blurFadeInput.addEventListener("change", persistBackground);

  elements.backgroundZoomInput.addEventListener("input", () => {
    backgroundSelection.backgroundZoom = Number(
      elements.backgroundZoomInput.value,
    );
    elements.backgroundZoomValue.textContent =
      `${backgroundSelection.backgroundZoom}%`;
    applySceneTransform();
  });
  elements.backgroundZoomInput.addEventListener("change", persistBackground);

  elements.resetAdjustments.addEventListener("click", () => {
    backgroundSelection.blurStrength = "natural";
    backgroundSelection.blurFade = 55;
    backgroundSelection.backgroundZoom = 100;
    backgroundSelection.backgroundX = 0;
    backgroundSelection.backgroundY = 0;
    persistBackground();
    render();
  });

  // Move personal backgrounds directly on the preview. Pointer events also
  // support touch. A drag never changes the pet arrangement.
  let drag: {
    pointerId: number;
    x: number;
    y: number;
    startX: number;
    startY: number;
  } | null = null;
  elements.preview.addEventListener("pointerdown", (event: PointerEvent) => {
    if (
      backgroundSelection.preference !== "personal" ||
      !backgroundSelection.photo ||
      ((mobileFineTune.matches || event.pointerType === "touch") && !elements.fineTune.open)
    ) return;
    drag = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      startX: backgroundSelection.backgroundX,
      startY: backgroundSelection.backgroundY,
    };
    elements.preview.setPointerCapture(event.pointerId);
  });
  elements.preview.addEventListener("pointermove", (event: PointerEvent) => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const width = Math.max(1, elements.preview.clientWidth);
    const height = Math.max(1, elements.preview.clientHeight);
    backgroundSelection.backgroundX = Math.max(
      -35,
      Math.min(35, drag.startX + ((event.clientX - drag.x) / width) * 100),
    );
    backgroundSelection.backgroundY = Math.max(
      -35,
      Math.min(35, drag.startY + ((event.clientY - drag.y) / height) * 100),
    );
    applySceneTransform();
  });
  function finishDrag(event: PointerEvent): void {
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag = null;
    if (elements.preview.hasPointerCapture(event.pointerId)) {
      elements.preview.releasePointerCapture(event.pointerId);
    }
    persistBackground();
  }
  elements.preview.addEventListener("pointerup", finishDrag);
  elements.preview.addEventListener("pointercancel", finishDrag);

  /**
   * Keep the customer's written idea.
   */
  elements.notesInput.addEventListener("input", () => {
    backgroundSelection.notes = elements.notesInput.value;
    persistBackground();
  });

  /**
   * Refresh the preview when entering Step 4.
   */
  document.addEventListener("atelier:background-screen-opened", () => {
    elements.notesInput.value = backgroundSelection.notes;

    render();
  });

  /**
   * Update composition when the preview resizes.
   */
  document.addEventListener("atelier:composition-changed", () => {
    if (atelierState.portrait.subjects.length > 1) render();
  });
  document.addEventListener("atelier:cutout-ready", () => {
    lastMultiPreviewKey = "";
    if (atelierState.portrait.subjects.length > 1) render();
  });
  const resizeObserver = new ResizeObserver(() => {
    if (atelierState.portrait.subjects.length > 1) renderMultiPets();
    else updateComposition();
  });

  resizeObserver.observe(elements.preview);

  // Restore previous background choices and an uploaded scenery file.
  // If the customer changes an option while the database loads, keep their new choice.
  void (async () => {
    try {
      const saved = await loadBackgroundSelection();
      if (!saved || hasChangedBackground) return;
      Object.assign(backgroundSelection, saved);
      backgroundSelection.blurStrength = ["soft", "natural", "dreamy"].includes(
          backgroundSelection.blurStrength,
        )
        ? backgroundSelection.blurStrength
        : "natural";
      backgroundSelection.blurFade =
        Number.isFinite(backgroundSelection.blurFade)
          ? Math.max(0, Math.min(100, backgroundSelection.blurFade))
          : 55;
      backgroundSelection.backgroundZoom =
        Number.isFinite(backgroundSelection.backgroundZoom)
          ? Math.max(100, Math.min(160, backgroundSelection.backgroundZoom))
          : 100;
      backgroundSelection.backgroundX =
        Number.isFinite(backgroundSelection.backgroundX)
          ? backgroundSelection.backgroundX
          : 0;
      backgroundSelection.backgroundY =
        Number.isFinite(backgroundSelection.backgroundY)
          ? backgroundSelection.backgroundY
          : 0;
      elements.notesInput.value = backgroundSelection.notes;
      render();
      document.dispatchEvent(new Event("atelier:background-preview-ready"));
    } catch {
      elements.uploadFeedback.textContent =
        "We couldn't restore your previous background selection.";
    }
  })();

  document.addEventListener("atelier:language-changed", () => {
    if (!document.getElementById("background-screen")?.hidden) render();
  });

  checkPreviewReady = () => {
    const activeImages = Array.from(elements.preview.querySelectorAll<HTMLImageElement>("img"))
      .filter(image => !image.hidden);
    const decoded = (image: HTMLImageElement): boolean =>
      image.complete && image.naturalWidth > 0 && image.currentSrc === image.src &&
      image.src !== EMPTY_PREVIEW_IMAGE;
    if (atelierState.portrait.subjects.length > 1) {
      if (multiImage.hidden || !lastMultiPreviewKey || multiProcessing) return false;
    } else {
      const file = atelierState.portrait.photo;
      if (!file || currentPetFile !== file || !petDimensions) return false;
      if (backgroundSelection.preference !== "original" &&
          (maskFile !== file || !maskUrl || processingFile === file)) return false;
      if (backgroundSelection.preference === "softened" && reconstructionPending.has(file)) return false;
      const subject = atelierState.portrait.subjects[0];
      if (subject && (backgroundSelection.preference === "neutral" || backgroundSelection.preference === "personal")
          && hasGroundShadow(singlePetShadowId(subject.id), false)) {
        const shadow = elements.preview.querySelector<HTMLImageElement>(".background-single-shadow");
        if (!shadow || shadow.hidden || !decoded(shadow)) return false;
      }
    }
    if (currentBlurFile && blurredPending.get(currentBlurFile)?.has(currentBlurStrength)) return false;
    return activeImages.length > 0 && activeImages.every(decoded);
  };

  // Initialise with the current photograph.
  render();
}
