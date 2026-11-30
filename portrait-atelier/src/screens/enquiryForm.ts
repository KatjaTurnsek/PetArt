import { atelierState } from "../app/atelierState";
import {
  createEnquiryPayload,
  EnquiryApiError,
  type EnquiryResponse,
  submitEnquiry,
} from "../app/enquiryApi";
import { uploadReference } from "../app/referenceUploadApi";
import {
  collectEnquiryReferences,
  type EnquiryReference,
} from "../app/collectEnquiryReferences";
import {
  clearEnquiryProgress,
  loadEnquiryProgress,
  type SavedEnquiryProgress,
  saveEnquiryProgress,
} from "../app/enquiryRecoveryStorage";
import { createReferenceFingerprint } from "../app/referenceFingerprint";
import {
  loadEnquiryBackground,
  saveEnquiryBackground,
} from "../app/photoStorage";
import { isUsingExamplePhotos } from "./photoUpload";
import { completeEnquiry } from "../app/enquiryCompletionApi";

import {
  loadMatchingCompositionPreview,
} from "../app/compositionPreviewStorage";
import { getCompositionPreviewSignature } from "../app/compositionPreviewSignature";
import { uploadCompositionPreview } from "../app/compositionPreviewUploadApi";

const MAX_BACKGROUND_SIZE = 15 * 1024 * 1024;
const MAX_REFERENCES = 20;

const ALLOWED_BACKGROUND_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

interface PendingReference extends EnquiryReference {
  uploadId: string;
  fingerprint: string;
}

function createUploadToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));

  const binary = Array.from(
    bytes,
    (byte) => String.fromCharCode(byte),
  ).join("");

  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

/**
 * Step 7 — Submit an enquiry and its reference photographs.
 *
 * Preserves unfinished submissions in sessionStorage.
 * Photograph files remain in IndexedDB.
 */
export function initEnquiryForm(): void {
  const form = document.querySelector<HTMLFormElement>(
    "#atelier-enquiry-form",
  );

  const honeypot = document.querySelector<HTMLInputElement>(
    "#enquiry-website",
  );

  const name = document.querySelector<HTMLInputElement>(
    "#enquiry-name",
  );

  const email = document.querySelector<HTMLInputElement>(
    "#enquiry-email",
  );

  const message = document.querySelector<HTMLTextAreaElement>(
    "#enquiry-message",
  );

  const backgroundInput = document.querySelector<HTMLInputElement>(
    "#enquiry-background-file",
  );

  const backgroundSection = document.querySelector<HTMLElement>(
    "#enquiry-extra-background",
  );

  const backgroundFeedback = document.querySelector<HTMLElement>(
    "#enquiry-background-feedback",
  );

  const fileRow = document.querySelector<HTMLElement>(
    "#enquiry-file-row",
  );

  const filename = document.querySelector<HTMLElement>(
    "#enquiry-file-name",
  );

  const removeBackground = document.querySelector<HTMLButtonElement>(
    "#enquiry-remove-background",
  );

  const exampleNote = document.querySelector<HTMLElement>(
    "#enquiry-example-note",
  );

  const submit = document.querySelector<HTMLButtonElement>(
    "#summary-enquiry",
  );

  const status = document.querySelector<HTMLElement>(
    "#enquiry-form-status",
  );

  if (
    !form ||
    !honeypot ||
    !name ||
    !email ||
    !message ||
    !backgroundInput ||
    !backgroundSection ||
    !backgroundFeedback ||
    !fileRow ||
    !filename ||
    !removeBackground ||
    !exampleNote ||
    !submit ||
    !status
  ) {
    throw new Error("Enquiry form elements not found.");
  }

  // Keep validated elements together so nested handlers
  // retain non-null types.
  const view = {
    form,
    honeypot,
    name,
    email,
    message,
    backgroundInput,
    backgroundSection,
    backgroundFeedback,
    fileRow,
    filename,
    removeBackground,
    exampleNote,
    submit,
    status,
  };

  let progress: SavedEnquiryProgress | null = loadEnquiryProgress();

  let isSubmitting = false;
  let isComplete = false;
  let backgroundChanged = false;
  let backgroundSave: Promise<void> = Promise.resolve();

  /**
   * Keep the original enquiry details visible when
   * recovering an unfinished submission.
   */
  if (progress) {
    view.name.value = progress.payload.customerName;
    view.email.value = progress.payload.customerEmail;
    view.message.value = progress.payload.customerMessage;

    atelierState.enquiry.name = view.name.value;
    atelierState.enquiry.email = view.email.value;
    atelierState.enquiry.message = view.message.value;

    view.status.textContent = "An unfinished enquiry was found. " +
      "Submit again to resume where you left off.";
  } else {
    view.name.value = atelierState.enquiry.name;
    view.email.value = atelierState.enquiry.email;
    view.message.value = atelierState.enquiry.message;
  }

  /**
   * Once submission begins, its original details
   * must remain unchanged during retries.
   */
  function updateFormLock(): void {
    const locked = progress !== null || isSubmitting;

    view.name.readOnly = locked;
    view.email.readOnly = locked;
    view.message.readOnly = locked;
    view.backgroundInput.disabled = locked;
    view.removeBackground.disabled = locked;
  }

  view.name.addEventListener("input", () => {
    if (!progress) {
      atelierState.enquiry.name = view.name.value;
    }
  });

  view.email.addEventListener("input", () => {
    if (!progress) {
      atelierState.enquiry.email = view.email.value;
    }
  });

  view.message.addEventListener("input", () => {
    if (!progress) {
      atelierState.enquiry.message = view.message.value;
    }
  });

  function updateFileView(): void {
    const file = atelierState.enquiry.additionalBackground;

    view.fileRow.hidden = file === null;
    view.filename.textContent = file?.name ?? "";
  }

  function syncExampleMode(): void {
    const usingExamples = isUsingExamplePhotos();

    view.backgroundSection.hidden = usingExamples;
    view.exampleNote.hidden = !usingExamples;

    updateFileView();
  }

  /**
   * Serialize background writes to prevent an older
   * save from overwriting a newer selection.
   */
  function persistBackground(file: File | null): void {
    backgroundSave = backgroundSave.then(() => saveEnquiryBackground(file));

    void backgroundSave.catch(() => {
      view.backgroundFeedback.textContent =
        "This photograph could not be saved for recovery. " +
        "Please try selecting it again.";
    });
  }

  const backgroundRestore = (async (): Promise<void> => {
    try {
      const saved = await loadEnquiryBackground();

      if (!backgroundChanged) {
        atelierState.enquiry.additionalBackground = saved;
        updateFileView();
      }
    } catch {
      view.backgroundFeedback.textContent =
        "A previously selected background photograph " +
        "could not be restored.";
    }
  })();

  view.backgroundInput.addEventListener("change", () => {
    if (progress || isSubmitting) return;

    view.backgroundFeedback.textContent = "";

    const file = view.backgroundInput.files?.[0];

    if (!file) return;

    if (!ALLOWED_BACKGROUND_TYPES.has(file.type)) {
      view.backgroundFeedback.textContent =
        "Please choose a JPG, PNG or WebP photograph.";

      view.backgroundInput.value = "";
      return;
    }

    if (file.size === 0 || file.size > MAX_BACKGROUND_SIZE) {
      view.backgroundFeedback.textContent =
        "Please choose a photograph smaller than 15 MB.";

      view.backgroundInput.value = "";
      return;
    }

    backgroundChanged = true;
    atelierState.enquiry.additionalBackground = file;

    persistBackground(file);
    updateFileView();
  });

  view.removeBackground.addEventListener("click", () => {
    if (progress || isSubmitting) return;

    backgroundChanged = true;
    atelierState.enquiry.additionalBackground = null;

    view.backgroundInput.value = "";
    view.backgroundFeedback.textContent = "";

    persistBackground(null);
    updateFileView();
  });

  /**
   * Match every restored photograph to its original
   * key and SHA-256 fingerprint before uploading.
   */
  async function prepareReferences(
    saved: SavedEnquiryProgress,
  ): Promise<PendingReference[]> {
    const references = collectEnquiryReferences(atelierState);

    if (references.length !== saved.references.length) {
      throw new Error(
        "Your selected photographs no longer match the " +
          "unfinished enquiry. Please restore the original " +
          "photographs before retrying.",
      );
    }

    const pending: PendingReference[] = [];

    const savedByKey = new Map(
      saved.references.map((reference) => [
        reference.key,
        reference,
      ]),
    );

    if (savedByKey.size !== saved.references.length) {
      throw new Error(
        "Saved photograph references are invalid.",
      );
    }

    for (const reference of references) {
      const original = savedByKey.get(reference.key);

      if (!original) {
        throw new Error(
          "The selected photographs have changed. " +
            "Please restore the original photographs.",
        );
      }

      const fingerprint = await createReferenceFingerprint(
        reference.file,
      );

      if (fingerprint !== original.fingerprint) {
        throw new Error(
          `The photograph "${reference.file.name}" ` +
            "has changed since submission. Please restore " +
            "the original photograph before retrying.",
        );
      }

      pending.push({
        ...reference,
        fingerprint,
        uploadId: original.uploadId,
      });
    }

    return pending;
  }

  /**
   * Create and persist the complete upload manifest
   * before making the first network request.
   */
  async function createProgress(
    compositionSignature: string,
  ): Promise<{
    saved: SavedEnquiryProgress;
    references: PendingReference[];
  }> {
    const references = collectEnquiryReferences(atelierState);

    if (references.length === 0) {
      throw new Error(
        "Please add at least one pet photograph.",
      );
    }

    if (references.length > MAX_REFERENCES) {
      throw new Error(
        "Please select no more than 20 reference photographs.",
      );
    }

    const prepared: PendingReference[] = [];

    for (const reference of references) {
      prepared.push({
        ...reference,
        uploadId: crypto.randomUUID(),
        fingerprint: await createReferenceFingerprint(
          reference.file,
        ),
      });
    }

    const submissionKey = crypto.randomUUID();
    const uploadToken = createUploadToken();

    const saved: SavedEnquiryProgress = {
      submissionKey,
      uploadToken,

      payload: createEnquiryPayload(
        atelierState,
        submissionKey,
        uploadToken,
        references.length,
        view.honeypot.value,
      ),

      enquiry: null,

      references: prepared.map((reference) => ({
        key: reference.key,
        uploadId: reference.uploadId,
        fingerprint: reference.fingerprint,
      })),

      completedUploadIds: [],
      compositionSignature,
    };

    saveEnquiryProgress(saved);

    return {
      saved,
      references: prepared,
    };
  }

  /**
   * Submits or resumes an enquiry.
   *
   * Verifies that the composition preview matches
   * the customer's choices throughout the submission.
   */
  async function sendEnquiry(): Promise<void> {
    if (isSubmitting || isComplete) return;

    isSubmitting = true;
    view.submit.disabled = true;
    updateFormLock();

    try {
      await backgroundRestore;
      await backgroundSave;

      if (isUsingExamplePhotos()) {
        throw new Error(
          "Please choose your own pet photographs " +
            "before sending an enquiry.",
        );
      }

      if (atelierState.portrait.subjects.length === 0) {
        throw new Error(
          "Please add at least one pet photograph " +
            "before submitting.",
        );
      }

      if (!view.form.reportValidity()) return;

      // Verify the portrait preview before creating an enquiry
      // or uploading any original photographs.
      const submissionSignature = getCompositionPreviewSignature();

      const savedPreview = await loadMatchingCompositionPreview(
        submissionSignature,
      );

      if (
        !savedPreview ||
        submissionSignature !== getCompositionPreviewSignature()
      ) {
        throw new Error(
          "Your portrait preview needs updating. " +
            "Please return to the framing step and click Continue " +
            "before submitting your enquiry.",
        );
      }

      // Protect the original composition during recovery.
      if (progress) {
        if (!progress.compositionSignature) {
          throw new Error(
            "This unfinished enquiry uses an older recovery format. " +
              "Please contact Pet Art with Heart for assistance.",
          );
        }

        if (progress.compositionSignature !== submissionSignature) {
          throw new Error(
            "Your portrait has changed since this enquiry was started. " +
              "Please restore your original portrait choices before retrying.",
          );
        }
      }

      let pendingReferences: PendingReference[];

      if (progress) {
        view.status.textContent = "Checking your saved photographs…";

        pendingReferences = await prepareReferences(progress);
      } else {
        view.status.textContent = "Preparing your photographs…";

        const prepared = await createProgress(
          submissionSignature,
        );

        progress = prepared.saved;
        pendingReferences = prepared.references;

        updateFormLock();
      }

      const saved = progress;

      if (!saved) {
        throw new Error(
          "The enquiry could not be prepared.",
        );
      }

      if (
        saved.enquiry &&
        Date.parse(saved.enquiry.uploadExpiresAt) <= Date.now()
      ) {
        throw new Error(
          "The upload period for this enquiry has expired. " +
            "Please contact Pet Art with Heart for assistance.",
        );
      }

      if (!saved.enquiry) {
        view.status.textContent = "Saving your enquiry…";

        saved.enquiry = await submitEnquiry(saved.payload);

        // Persist the server response before uploading files.
        saveEnquiryProgress(saved);
      }

      const enquiry: EnquiryResponse = saved.enquiry;

      const completed = new Set(
        saved.completedUploadIds,
      );

      for (
        let index = 0;
        index < pendingReferences.length;
        index += 1
      ) {
        const reference = pendingReferences[index];

        if (completed.has(reference.uploadId)) {
          continue;
        }

        view.status.textContent = `Uploading photograph ${index + 1} ` +
          `of ${pendingReferences.length}…`;

        await uploadReference(
          reference.file,
          reference.type,
          enquiry,
          reference.uploadId,
        );

        completed.add(reference.uploadId);

        saved.completedUploadIds = Array.from(completed);

        // A retry can reuse the same uploadId safely.
        saveEnquiryProgress(saved);
      }

      view.status.textContent = "Preparing your composition preview…";

      // Verify that the composition still matches the choices
      // recorded when this submission attempt began.
      const compositionPreview = await loadMatchingCompositionPreview(
        submissionSignature,
      );

      if (
        !compositionPreview ||
        submissionSignature !== getCompositionPreviewSignature()
      ) {
        throw new Error(
          "Your portrait has changed since submission began. " +
            "Please return to the framing step and click Continue " +
            "to save your latest composition before submitting.",
        );
      }

      view.status.textContent = "Uploading your composition preview…";

      // Upload the verified composition independently
      // of the original reference photographs.
      await uploadCompositionPreview(
        compositionPreview,
        enquiry,
      );

      // Prevent completion if choices changed during the upload.
      if (
        submissionSignature !== getCompositionPreviewSignature()
      ) {
        throw new Error(
          "Your portrait changed during submission. " +
            "Please review your composition before retrying.",
        );
      }

      view.status.textContent = "Verifying your photographs and composition…";

      // Supabase must confirm completion before we show success.
      await completeEnquiry(enquiry);

      isComplete = true;

      // Remove temporary credentials only after confirmation.
      clearEnquiryProgress();
      progress = null;

      view.status.textContent = "Your enquiry and photographs have been " +
        "saved successfully.";

      view.submit.textContent = "Enquiry submitted";
    } catch (error: unknown) {
      const detail = error instanceof Error
        ? error.message
        : "Something went wrong. Please try again.";

      const isPermanentRejection = error instanceof EnquiryApiError &&
        (error.status === 422 || error.status === 409);

      // Rejected unsaved enquiries must not get trapped in recovery.
      if (
        isPermanentRejection &&
        progress?.enquiry === null
      ) {
        clearEnquiryProgress();
        progress = null;
      }

      view.status.textContent = error instanceof EnquiryApiError &&
          error.status === 429
        ? detail
        : progress
        ? `${detail} Your submission progress has been ` +
          "preserved. You can retry."
        : detail;
    } finally {
      isSubmitting = false;
      view.submit.disabled = isComplete;

      updateFormLock();
    }
  }

  view.form.addEventListener("submit", (event) => {
    event.preventDefault();

    if (isSubmitting || isComplete) return;

    void sendEnquiry();
  });

  // Production launch still requires security and privacy review.
  view.submit.disabled = false;

  document.addEventListener(
    "atelier:summary-screen-opened",
    syncExampleMode,
  );

  syncExampleMode();
  updateFormLock();
}
