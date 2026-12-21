import "./style.css";
import { initAnalytics } from "./app/analytics";
import { initCookieConsent } from "./components/cookieConsent";
import { initLanguage, translateProgress, t } from "./i18n";
import { initAtelierIcons } from "./components/atelierIcons";
import { initStageMenu, updateStageMenu } from "./components/atelierStageMenu";
import "./styles/frameSelection.css";
import "./styles/roomVisualiser.css";
import "./styles/canvasDimensions.css";

import { acquireConsultationDraftLock, showDraftLockFeedback } from "./app/consultationDraftLock";
import { initDraftActivityTracking } from "./app/consultationDraftActivity";
import { prepareConsultationDraft, initDraftDiscard } from "./app/consultationDraftLifecycle";
import { atelierState } from "./app/atelierState";
import { loadPhoto } from "./app/photoStorage";

import { initPhotoUpload } from "./screens/photoUpload";
import { initCanvasSizeSelection } from "./screens/canvasSize";
import { updateCanvasPreviews } from "./screens/canvasShape";
import { initCanvasSizePreview } from "./screens/canvasSizePreview";
import { initCanvasComposition } from "./screens/canvasComposition";
import { initCanvasDimensions } from "./components/canvasDimensions";
import { initBackgroundSelection, waitForBackgroundPreview } from "./screens/backgroundSelection";
import { initFrameSelection } from "./screens/frameSelection";
import { initRoomVisualiser } from "./screens/roomVisualiser";
import { initPortraitSummary } from "./screens/portraitSummary";
import { initEnquiryForm } from "./screens/enquiryForm";

import { captureCompositionPreview } from "./app/compositionPreviewExport";
import { getCompositionPreviewSignature } from "./app/compositionPreviewSignature";

import {
  loadMatchingCompositionPreview,
  saveCompositionPreview,
} from "./app/compositionPreviewStorage";

import "./styles/enquiryForm.css";
import "./styles/portraitSummary.css";
import "./styles/confirmation.css";
import { hasCompletedEnquiry, showConfirmation } from "./screens/confirmation";

const TOTAL_STEPS = 7;
const STORAGE_KEY = "atelier-current-step";
const VISITED_STEP_STORAGE_KEY = "atelier-furthest-step";

let furthestVisitedStep = 1;
let isCapturingPreview = false;

/**
 * Checks whether a step exists in the current Atelier.
 */
function isValidStep(step: number): boolean {
  return Number.isInteger(step) && step >= 1 && step <= TOTAL_STEPS;
}

const CONTINUE_BUTTONS: Record<number, string> = {
  2: "#photo-continue",
  3: "#canvas-continue",
  4: "#background-continue",
  5: "#frame-continue",
  6: "#room-continue",
};

/** Read the actual Continue control; never bypass a screen's validation. */
function getContinueButton(step: number): HTMLButtonElement | null {
  const selector = CONTINUE_BUTTONS[step];
  return selector ? document.querySelector<HTMLButtonElement>(selector) : null;
}

/** Previously visited steps and the immediate next available step are navigable. */
function canNavigateTo(target: number): boolean {
  const current = atelierState.currentStep;
  if (!isValidStep(target) || isCapturingPreview || hasCompletedEnquiry()) return false;
  if (target === current) return true;
  if (current === 7 && document.querySelector<HTMLInputElement>("#enquiry-name")?.readOnly) return false;
  if (target > current) {
    const next = getContinueButton(current);
    if (next?.disabled) return false;
  }
  return target <= furthestVisitedStep || target === current + 1;
}

/** Sync both navigation surfaces without closing an open mobile menu. */
function syncProgressAvailability(closeMenu = false): void {
  const step = atelierState.currentStep;
  document.querySelectorAll<HTMLButtonElement>(".atelier-progress-step").forEach(button => {
    const target = Number(button.dataset.step);
    const available = canNavigateTo(target);
    button.disabled = !available;
    button.classList.toggle("is-next", available && target === step + 1);
  });
  updateStageMenu(step, canNavigateTo, closeMenu);
}

/**
 * Updates the Atelier progress indicator.
 */
function updateProgress(step: number): void {
  const buttons = document.querySelectorAll<HTMLButtonElement>(
    ".atelier-progress-step",
  );

  const status = document.querySelector<HTMLElement>(
    "#atelier-progress-status",
  );

  if (!status || buttons.length !== TOTAL_STEPS) {
    throw new Error("Atelier progress elements not found");
  }

  buttons.forEach((button) => {
    const buttonStep = Number(button.dataset.step);
    const isCurrent = buttonStep === step;
    const isCompleted = buttonStep < step;

    button.classList.toggle("is-current", isCurrent);
    button.classList.toggle("is-completed", isCompleted);

    if (isCurrent) {
      button.setAttribute("aria-current", "step");
    } else {
      button.removeAttribute("aria-current");
    }
  });

  translateProgress(step);

  syncProgressAvailability(true);
}

/**
 * Displays the requested Atelier screen.
 * All other screens remain in the DOM but are hidden.
 */
function goToStep(step: number): void {
  if (hasCompletedEnquiry() || !isValidStep(step)) {
    return;
  }

  const welcomeScreen = document.querySelector<HTMLElement>(
    ".atelier-welcome",
  );

  const photoScreen = document.querySelector<HTMLElement>(
    "#photo-screen",
  );

  const canvasScreen = document.querySelector<HTMLElement>(
    "#canvas-screen",
  );

  const backgroundScreen = document.querySelector<HTMLElement>(
    "#background-screen",
  );

  const frameScreen = document.querySelector<HTMLElement>(
    "#frame-screen",
  );

  const roomScreen = document.querySelector<HTMLElement>(
    "#room-screen",
  );

  const summaryScreen = document.querySelector<HTMLElement>(
    "#summary-screen",
  );

  if (
    !welcomeScreen ||
    !photoScreen ||
    !canvasScreen ||
    !backgroundScreen ||
    !frameScreen ||
    !roomScreen ||
    !summaryScreen
  ) {
    throw new Error("Atelier screens not found");
  }

  // Show only the requested screen.
  welcomeScreen.hidden = step !== 1;
  photoScreen.hidden = step !== 2;
  canvasScreen.hidden = step !== 3;
  backgroundScreen.hidden = step !== 4;
  frameScreen.hidden = step !== 5;
  roomScreen.hidden = step !== 6;
  summaryScreen.hidden = step !== 7;

  // Update the active step.
  atelierState.currentStep = step;

  // Track the furthest visited stage.
  furthestVisitedStep = Math.max(furthestVisitedStep, step);

  sessionStorage.setItem(
    VISITED_STEP_STORAGE_KEY,
    String(furthestVisitedStep),
  );

  // Display additional artist guidance in guided mode.
  const photoGuidance = document.querySelector<HTMLElement>(
    "#photo-guidance",
  );

  if (photoGuidance) {
    photoGuidance.hidden = atelierState.mode !== "guided";
  }

  // Update progress indicator.
  updateProgress(step);

  // Remember the current step during this browser session.
  sessionStorage.setItem(STORAGE_KEY, String(step));

  // Refresh the photograph upload screen.
  if (step === 2) {
    document.dispatchEvent(
      new Event("atelier:photo-screen-opened"),
    );
  }

  // Refresh canvas previews when returning to Step 3.
  if (step === 3) {
    updateCanvasPreviews();

    document.dispatchEvent(
      new Event("atelier:canvas-screen-opened"),
    );
  }

  if (step === 4) {
    document.dispatchEvent(
      new Event("atelier:background-screen-opened"),
    );
  }

  if (step === 5) {
    document.dispatchEvent(new Event("atelier:background-screen-opened"));
    document.dispatchEvent(
      new Event("atelier:frame-screen-opened"),
    );
  }

  if (step === 6) {
    document.dispatchEvent(
      new Event("atelier:room-screen-opened"),
    );
  }

  if (step === 7) {
    document.dispatchEvent(
      new Event("atelier:summary-screen-opened"),
    );
  }

  // Make the current screen visible from the top.
  window.scrollTo({
    top: 0,
    behavior: "auto",
  });
}

/**
 * Reuses a matching composition preview or generates
 * a new one before navigating to a later Atelier stage.
 */
async function capturePreviewAndNavigate(
  targetStep: number,
): Promise<void> {
  if (
    isCapturingPreview ||
    atelierState.currentStep !== 5 ||
    !isValidStep(targetStep) ||
    targetStep <= 5
  ) {
    return;
  }

  const frameContinue = document.querySelector<HTMLButtonElement>(
    "#frame-continue",
  );

  const frameBack = document.querySelector<HTMLButtonElement>(
    "#frame-back",
  );

  const feedback = document.querySelector<HTMLElement>(
    "#frame-feedback",
  );

  isCapturingPreview = true;

  if (frameContinue) {
    frameContinue.disabled = true;
  }

  if (frameBack) {
    frameBack.disabled = true;
  }
  syncProgressAvailability();

  try {
    const signatureBefore = getCompositionPreviewSignature();

    // Check whether an up-to-date preview already exists.
    const existingPreview = await loadMatchingCompositionPreview(
      signatureBefore,
    );

    if (signatureBefore !== getCompositionPreviewSignature()) {
      throw new Error(
        "Your portrait changed during verification. Please try again.",
      );
    }

    // Reuse the saved preview when nothing has changed.
    if (existingPreview) {
      if (atelierState.currentStep === 5) {
        goToStep(targetStep);
      }

      return;
    }

    // If a customer jumped over the background stage, wait for the current
    // cutouts and visual layers before cloning and exporting the artwork.
    if (feedback) feedback.textContent = t("bgPreparing");
    await waitForBackgroundPreview();
    if (signatureBefore !== getCompositionPreviewSignature()) {
      throw new Error("Your portrait changed during preparation. Please try again.");
    }
    document.dispatchEvent(new Event("atelier:frame-screen-opened"));

    // Generate a new preview only when necessary.
    const preview = await captureCompositionPreview();

    const signatureAfter = getCompositionPreviewSignature();

    if (signatureBefore !== signatureAfter) {
      throw new Error(
        "Your portrait changed during capture. Please try again.",
      );
    }

    await saveCompositionPreview(preview, signatureAfter);

    // Verify both the stored PNG and its matching signature.
    const verifiedPreview = await loadMatchingCompositionPreview(
      signatureAfter,
    );

    if (!verifiedPreview) {
      throw new Error(
        "The saved composition preview could not be verified.",
      );
    }

    if (signatureAfter !== getCompositionPreviewSignature()) {
      throw new Error(
        "Your portrait changed during storage. Please try again.",
      );
    }

    if (atelierState.currentStep === 5) {
      goToStep(targetStep);
    }
  } catch {
    if (feedback) {
      feedback.textContent =
        "We couldn't save your portrait preview. Please try again.";
    }
  } finally {
    isCapturingPreview = false;

    if (frameContinue) {
      frameContinue.disabled = false;
    }

    if (frameBack) {
      frameBack.disabled = false;
    }
    syncProgressAvailability();
  }
}

/**
 * Adjacent forward navigation delegates to the same Continue control.
 * Visited-stage shortcuts retain their existing preview-capture safeguard.
 */
function initProgressNavigation(): void {
  const buttons = document.querySelectorAll<HTMLButtonElement>(
    ".atelier-progress-step",
  );

  buttons.forEach((button) => {
    button.addEventListener("click", () => {
      const step = Number(button.dataset.step);
      const currentStep = atelierState.currentStep;

      if (step === currentStep || !canNavigateTo(step)) return;

      if (step === currentStep + 1) {
        if (currentStep === 1) {
          // A direct Photographs shortcut keeps the current mode (Explore by default).
          goToStep(2);
        } else {
          getContinueButton(currentStep)?.click();
        }
        return;
      }

      // Moving forward across framing requires preview capture.
      if (currentStep <= 5 && step > 5) {
        if (currentStep < 5) {
          goToStep(5);
        }

        void capturePreviewAndNavigate(step);

        return;
      }

      goToStep(step);
    });
  });

  // Screens can disable Continue as choices change. Keep the shortcuts
  // synchronised, including changes made while the mobile menu is open.
  const observer = new MutationObserver(() => syncProgressAvailability());
  for (const selector of Object.values(CONTINUE_BUTTONS)) {
    const button = document.querySelector<HTMLButtonElement>(selector);
    if (button) observer.observe(button, { attributes: true, attributeFilter: ["disabled"] });
  }
  const enquiryName = document.querySelector<HTMLInputElement>("#enquiry-name");
  if (enquiryName) observer.observe(enquiryName, { attributes: true, attributeFilter: ["readonly"] });
}

/**
 * Handles canvas shape selection.
 * Preserves the selected canvas size unless
 * the customer chooses a different shape.
 */
function initCanvasShapeSelection(): void {
  const shapeButtons = document.querySelectorAll<HTMLButtonElement>(
    ".shape-option",
  );

  type CanvasShape = "portrait" | "landscape" | "square";

  function selectShape(shape: CanvasShape): void {
    const shapeChanged = atelierState.canvas.shape !== shape;

    shapeButtons.forEach((button) => {
      const selected = button.dataset.shape === shape;

      button.classList.toggle("is-selected", selected);
      button.setAttribute("aria-pressed", String(selected));
    });

    atelierState.canvas.shape = shape;

    // Reset dimensions only when changing shape.
    if (shapeChanged) {
      atelierState.canvas.width = null;
      atelierState.canvas.height = null;
      atelierState.canvas.sizeId = null;
    }

    // Inform size and preview modules.
    document.dispatchEvent(
      new Event("atelier:shape-changed"),
    );
  }

  shapeButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const shape = button.dataset.shape;

      if (
        shape !== "portrait" &&
        shape !== "landscape" &&
        shape !== "square"
      ) {
        return;
      }

      selectShape(shape);
    });
  });

  // Synchronise the initial shape selection.
  selectShape(atelierState.canvas.shape);
}

/**
 * Connects the navigation buttons between
 * the Atelier screens.
 */
function initNavigation(): void {
  // Step 1 → Step 2
  // Both modes share the same screens and preserve customer selections.
  const choiceButtons = document.querySelectorAll<HTMLButtonElement>(
    "[data-choice]",
  );

  choiceButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const choice = button.dataset.choice;

      if (choice !== "create" && choice !== "guided") {
        return;
      }

      atelierState.mode = choice;

      goToStep(2);
    });
  });

  // Step 2 → Step 1
  document
    .querySelector<HTMLButtonElement>("#photo-back")
    ?.addEventListener("click", () => {
      goToStep(1);
    });

  // Step 2 → Step 3
  document
    .querySelector<HTMLButtonElement>("#photo-continue")
    ?.addEventListener("click", () => {
      goToStep(3);
    });

  // Step 3 → Step 2
  document
    .querySelector<HTMLButtonElement>("#canvas-back")
    ?.addEventListener("click", () => {
      goToStep(2);
    });

  // Step 3 → Step 4
  document
    .querySelector<HTMLButtonElement>("#canvas-continue")
    ?.addEventListener("click", () => {
      goToStep(4);
    });

  // Step 4 → Step 3
  document
    .querySelector<HTMLButtonElement>("#background-back")
    ?.addEventListener("click", () => {
      goToStep(3);
    });

  // Step 4 → Step 5
  document
    .querySelector<HTMLButtonElement>("#background-continue")
    ?.addEventListener("click", () => {
      goToStep(5);
    });

  // Step 5 → Step 4
  document
    .querySelector<HTMLButtonElement>("#frame-back")
    ?.addEventListener("click", () => {
      if (isCapturingPreview) {
        return;
      }

      goToStep(4);
    });

  // Step 5 → Step 6
  // Use the shared composition capture function.
  document
    .querySelector<HTMLButtonElement>("#frame-continue")
    ?.addEventListener("click", () => {
      void capturePreviewAndNavigate(6);
    });

  // Step 6 → Step 5
  document
    .querySelector<HTMLButtonElement>("#room-back")
    ?.addEventListener("click", () => {
      goToStep(5);
    });

  // Step 6 → Step 7
  document
    .querySelector<HTMLButtonElement>("#room-continue")
    ?.addEventListener("click", () => {
      goToStep(7);
    });

  // Review shortcuts return to existing steps without clearing choices.
  document.querySelectorAll<HTMLButtonElement>("[data-review-step]").forEach((button) => {
    button.addEventListener("click", () => {
      const step = Number(button.dataset.reviewStep);
      if (atelierState.currentStep === 7 && step >= 2 && step <= 6 && isValidStep(step)) {
        goToStep(step);
      }
    });
  });

  // Step 7 → Step 6
  document
    .querySelector<HTMLButtonElement>("#summary-back")
    ?.addEventListener("click", () => {
      goToStep(6);
    });
}

/**
 * Initialises the Atelier and restores the
 * previously uploaded photograph before
 * showing the customer's saved screen.
 */
async function startAtelier(): Promise<void> {
  // Navigation
  initAtelierIcons();
  initLanguage();
  initCookieConsent();
  initAnalytics();

  // Acquire exclusive draft access before any restoration or cleanup.
  const draftLock = await acquireConsultationDraftLock();
  if (draftLock !== "acquired") {
    showDraftLockFeedback(draftLock);
    return;
  }

  // Reacquire ownership if a browser restores this document from history.
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) window.location.reload();
  });

  initStageMenu();
  if (hasCompletedEnquiry()) {
    showConfirmation();
    return;
  }
  // No screen storage writers have been started yet.
  await prepareConsultationDraft();
  initProgressNavigation();
  initNavigation();

  // Step 2 restores multiple pets asynchronously from IndexedDB.
  // Step 5 copies Step 4's preview, so it must refresh AFTER
  // restored pets and cutouts are ready.
  // Keep one refresh per animation frame.
  let pendingFrameRefresh = 0;

  function refreshFramingAfterPhotoRestore(): void {
    if (
      (atelierState.currentStep !== 5 &&
        atelierState.currentStep !== 6) ||
      pendingFrameRefresh !== 0
    ) {
      return;
    }

    pendingFrameRefresh = window.requestAnimationFrame(() => {
      pendingFrameRefresh = 0;

      if (
        atelierState.currentStep !== 5 &&
        atelierState.currentStep !== 6
      ) {
        return;
      }

      // Step 4 builds the current multi-pet composition
      // synchronously when ready.
      document.dispatchEvent(
        new Event("atelier:background-screen-opened"),
      );

      // Step 5 can now clone the up-to-date preview,
      // not its pre-restore state.
      document.dispatchEvent(
        new Event("atelier:frame-screen-opened"),
      );

      if (atelierState.currentStep === 6) {
        document.dispatchEvent(
          new Event("atelier:room-portrait-changed"),
        );
      }
    });
  }

  document.addEventListener(
    "atelier:subjects-changed",
    refreshFramingAfterPhotoRestore,
  );

  document.addEventListener(
    "atelier:cutout-ready",
    refreshFramingAfterPhotoRestore,
  );

  // Step 2 — Photograph
  initPhotoUpload();

  // Step 3 — Canvas and composition
  initCanvasSizeSelection();
  initCanvasShapeSelection();
  initCanvasSizePreview();
  initCanvasComposition();

  // Step 4 — Background preferences
  initBackgroundSelection();

  // Step 5 — Frame preview
  initFrameSelection();

  // Step 6 — Room visualisation
  initRoomVisualiser();

  // Step 7 — Read-only portrait review
  initPortraitSummary();
  initEnquiryForm();

  initCanvasDimensions();

  // Restore the uploaded photograph from IndexedDB.
  try {
    atelierState.portrait.photo = await loadPhoto();
  } catch {
    document.dispatchEvent(new Event("atelier:photo-restore-error"));
  }

  // Restore the last visited step.
  const savedStep = Number(
    sessionStorage.getItem(STORAGE_KEY),
  );

  const initialStep = isValidStep(savedStep) ? savedStep : 1;

  // Restore the furthest visited stage.
  const savedFurthestStep = Number(
    sessionStorage.getItem(VISITED_STEP_STORAGE_KEY),
  );

  furthestVisitedStep = isValidStep(savedFurthestStep)
    ? Math.max(savedFurthestStep, initialStep)
    : initialStep;

  goToStep(initialStep);

  // The wordmark returns to Welcome without resetting the current draft.
  // Confirmation replaces this link with its own fresh-consultation action.
  document.querySelector<HTMLAnchorElement>("a.atelier-brand")
    ?.addEventListener("click", (event) => {
      event.preventDefault();
      if (hasCompletedEnquiry() || isCapturingPreview) return;

      // Do not leave an enquiry while its submission or recovery is locked.
      const enquiryName = document.querySelector<HTMLInputElement>("#enquiry-name");
      if (atelierState.currentStep === 7 && enquiryName?.readOnly) return;

      goToStep(1);
      document.querySelector<HTMLElement>("#welcome-heading")
        ?.focus({ preventScroll: true });
    });

  initDraftActivityTracking(hasCompletedEnquiry);
  initDraftDiscard(() => isCapturingPreview || hasCompletedEnquiry());

  // Reveal the restored screen and progress navigation together.
  document.querySelectorAll<HTMLElement>("[data-atelier-initialising]")
    .forEach((element) => {
      element.removeAttribute("data-atelier-initialising");
      element.inert = false;
    });
}

void startAtelier().catch((error: unknown) => {
  // Never expose a partially initialised workspace.
  console.error("Atelier initialisation failed", error);
  document.querySelectorAll<HTMLElement>("[data-atelier-initialising]")
    .forEach((element) => {
      element.hidden = true;
      element.style.display = "none";
    });

  const feedback = document.querySelector<HTMLElement>("#atelier-startup-error");
  if (feedback) {
    const language = document.documentElement.lang;
    feedback.textContent = language === "sv"
      ? "Porträttateljén kunde inte starta. Ladda om sidan för att försöka igen."
      : language === "sl"
        ? "Portretnega ateljeja ni bilo mogoče zagnati. Osvežite stran in poskusite znova."
        : "Portrait Atelier could not start. Refresh the page to try again.";
    feedback.hidden = false;
  }
});
