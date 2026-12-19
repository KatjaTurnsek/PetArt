import { t } from "../i18n";
import { closePetCutoutCache } from "../app/petCutoutCache";
import { closeMultiPetPreview } from "../app/multiPetPreview";

const COMPLETION_KEY = "atelierEnquiryCompleted";

let completed = false;
let cleanupPromise: Promise<void> | null = null;

/** A successful consultation remains closed across reloads of this history entry. */
export function hasCompletedEnquiry(): boolean {
  if (completed) return true;

  try {
    return window.history.state?.[COMPLETION_KEY] === true;
  } catch {
    return false;
  }
}

/** Remove only Atelier's completed draft, leaving site preferences intact. */
async function clearDraftStore(
  databaseName: string,
  storeName: string,
): Promise<void> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);

    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(storeName)) {
        request.result.createObjectStore(storeName);
      }
    };

    request.onsuccess = () => resolve(request.result);

    request.onerror = () =>
      reject(request.error ?? new Error("Atelier storage is unavailable."));

    request.onblocked = () => reject(new Error("Atelier storage is blocked."));
  });

  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(storeName, "readwrite");

      transaction.objectStore(storeName).clear();

      transaction.oncomplete = () => resolve();

      transaction.onerror = () =>
        reject(transaction.error ?? new Error("Draft cleanup failed."));

      transaction.onabort = () =>
        reject(transaction.error ?? new Error("Draft cleanup was cancelled."));
    });
  } finally {
    database.close();
  }
}

/**
 * Remove locally stored consultation data after successful submission.
 * Preserve language, consent and unrelated website preferences.
 */
async function clearConsultationDraft(): Promise<void> {
  // Stop preview preparation before closing the underlying cutout cache.
  await closeMultiPetPreview();
  await closePetCutoutCache();

  await Promise.all([
    clearDraftStore("portrait-atelier", "photographs"),
    clearDraftStore("portrait-atelier-room-v1", "assets"),
  ]);

  const draftKeys = [
    "portrait-atelier-canvas-v1",
    "portrait-atelier-frame-v1",
    "portrait-atelier-room-settings-v1",
    "portrait-atelier-room-scale-signature-v1",
    "atelier-example-photos-v1",
  ];

  for (const key of Object.keys(localStorage)) {
    if (
      draftKeys.includes(key) ||
      key.startsWith("atelier:ground-shadow:") ||
      key.startsWith("atelier:ground-shadow-settings:")
    ) {
      localStorage.removeItem(key);
    }
  }

  sessionStorage.removeItem("atelier-current-step");
  sessionStorage.removeItem("atelier-furthest-step");
  sessionStorage.removeItem("portrait-atelier-enquiry-recovery-v1");
}

/**
 * Share an ongoing cleanup operation and allow retrying failed cleanup.
 */
function ensureDraftCleanup(): Promise<void> {
  if (!cleanupPromise) {
    cleanupPromise = clearConsultationDraft().catch((error: unknown) => {
      cleanupPromise = null;
      throw error;
    });
  }

  return cleanupPromise;
}

/** Start a fresh consultation without restoring the completed draft. */
async function startNewConsultation(): Promise<void> {
  await ensureDraftCleanup();

  const state = { ...window.history.state };

  delete state[COMPLETION_KEY];

  window.history.replaceState(state, "");
  window.location.reload();
}

/** On the completed screen the wordmark starts a new consultation. */
function configureWelcomeAction(): void {
  const brand = document.querySelector<HTMLAnchorElement>("a.atelier-brand");

  if (!brand) return;

  const button = document.createElement("button");

  button.type = "button";
  button.className = `${brand.className} confirmation-welcome-action`;
  button.dataset.i18nLabel = "confirmationWelcome";
  button.setAttribute("aria-label", t("confirmationWelcome"));

  button.append(...Array.from(brand.childNodes));
  brand.replaceWith(button);

  button.addEventListener("click", async () => {
    button.disabled = true;

    try {
      await startNewConsultation();
    } catch (error: unknown) {
      console.error("Could not reset completed Atelier draft", error);

      button.disabled = false;
      window.alert(t("confirmationResetError"));
    }
  });
}

/** Show only after server-confirmed completion, not after upload alone. */
export function showConfirmation(): void {
  completed = true;

  try {
    window.history.replaceState(
      {
        ...window.history.state,
        [COMPLETION_KEY]: true,
      },
      "",
    );
  } catch {
    // The current view remains locked if history state is unavailable.
  }

  const screen = document.querySelector<HTMLElement>("#confirmation-screen");

  if (!screen) return;

  configureWelcomeAction();

  document
    .querySelectorAll<HTMLElement>("#atelier-main > section")
    .forEach((section) => {
      section.hidden = section !== screen;
      section.inert = section !== screen;
    });

  const progress = document.querySelector<HTMLElement>(".atelier-progress");

  if (progress) {
    progress.hidden = true;
    progress.inert = true;
  }

  const main = document.querySelector<HTMLElement>("#atelier-main");

  main?.removeAttribute("data-atelier-initialising");

  if (main) {
    main.inert = false;
  }

  window.scrollTo({
    top: 0,
    behavior: "instant",
  });

  document
    .querySelector<HTMLElement>("#confirmation-heading")
    ?.focus({ preventScroll: true });

  // Local cleanup must never invalidate a successful enquiry.
  void ensureDraftCleanup().catch((error: unknown) => {
    console.error("Could not clear completed Atelier draft", error);
  });
}
