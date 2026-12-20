import type { EnquiryPayload, EnquiryResponse } from "./enquiryApi";

const STORAGE_KEY = "portrait-atelier-enquiry-recovery-v1";
export const ENQUIRY_PROTECTION_KEY = "portrait-atelier-enquiry-protection-v1";
const ORPHAN_PROTECTION_MS = 30 * 24 * 60 * 60 * 1000;

/** Protect recovery in this tab, or recently interrupted uploads in another tab.
 * An expired marker is not evidence that the server enquiry was cancelled.
 */
export function isEnquiryDraftProtected(): boolean {
  // Read the raw record: even an older or invalid record should not be silently erased.
  if (sessionStorage.getItem(STORAGE_KEY) !== null) return true;

  const marker = localStorage.getItem(ENQUIRY_PROTECTION_KEY);
  if (marker === null) return false;

  const timestamp = Number(marker);
  const now = Date.now();
  if (!Number.isSafeInteger(timestamp) || timestamp <= 0 || timestamp > now) {
    // Unknown age: start a conservative protection period instead of deleting.
    localStorage.setItem(ENQUIRY_PROTECTION_KEY, String(now));
    return true;
  }

  // Without a recovery record, stop protecting the local draft after 30 days.
  // This is well beyond the current 24-hour server upload window.
  return now - timestamp < ORPHAN_PROTECTION_MS;
}

export interface SavedEnquiryReference {
  key: string;
  uploadId: string;
  fingerprint: string;
}

export interface SavedEnquiryProgress {
  submissionKey: string;
  uploadToken: string;
  payload: EnquiryPayload;
  enquiry: EnquiryResponse | null;
  references: SavedEnquiryReference[];
  completedUploadIds: string[];
  compositionSignature?: string;
}

/**
 * Saves unfinished enquiry progress for recovery
 * after a browser refresh in the same tab.
 *
 * Includes the composition signature when available.
 * Never stores photograph files in sessionStorage.
 */
export function saveEnquiryProgress(
  progress: SavedEnquiryProgress,
): void {
  // Persist the non-sensitive marker before any server request can begin.
  localStorage.setItem(ENQUIRY_PROTECTION_KEY, String(Date.now()));
  sessionStorage.setItem(
    STORAGE_KEY,
    JSON.stringify(progress),
  );
}

/**
 * Restores saved enquiry progress.
 * Invalid or incomplete data is not trusted.
 *
 * Older recovery records without a composition signature
 * remain readable for compatibility.
 */
export function loadEnquiryProgress(): SavedEnquiryProgress | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);

    if (!raw) return null;

    const value: unknown = JSON.parse(raw);

    if (typeof value !== "object" || value === null) {
      return null;
    }

    const progress = value as Partial<SavedEnquiryProgress>;

    // Validate the original enquiry payload.
    if (
      typeof progress.payload !== "object" ||
      progress.payload === null ||
      progress.payload.submissionKey !== progress.submissionKey ||
      progress.payload.uploadToken !== progress.uploadToken ||
      typeof progress.payload.customerName !== "string" ||
      typeof progress.payload.customerEmail !== "string" ||
      typeof progress.payload.customerMessage !== "string" ||
      typeof progress.payload.portraitChoices !== "object" ||
      progress.payload.portraitChoices === null ||
      Array.isArray(progress.payload.portraitChoices)
    ) {
      return null;
    }

    // Validate the submission credentials and reference manifest.
    if (
      typeof progress.submissionKey !== "string" ||
      typeof progress.uploadToken !== "string" ||
      !Array.isArray(progress.references) ||
      !Array.isArray(progress.completedUploadIds) ||
      !progress.references.every(
        (reference) =>
          typeof reference === "object" &&
          reference !== null &&
          typeof reference.key === "string" &&
          typeof reference.uploadId === "string" &&
          typeof reference.fingerprint === "string",
      ) ||
      !progress.completedUploadIds.every(
        (id) => typeof id === "string",
      )
    ) {
      return null;
    }

    // Validate the composition signature when present.
    // Older recovery records may not contain this property.
    if (
      progress.compositionSignature !== undefined &&
      (
        typeof progress.compositionSignature !== "string" ||
        progress.compositionSignature.trim().length === 0
      )
    ) {
      return null;
    }

    // Validate the server response for an existing enquiry.
    if (
      progress.enquiry !== null &&
      (
        typeof progress.enquiry !== "object" ||
        !progress.enquiry ||
        typeof progress.enquiry.enquiryId !== "string" ||
        typeof progress.enquiry.uploadToken !== "string" ||
        typeof progress.enquiry.uploadExpiresAt !== "string"
      )
    ) {
      return null;
    }

    return progress as SavedEnquiryProgress;
  } catch {
    return null;
  }
}

/**
 * Removes temporary credentials and upload progress
 * after the completed enquiry no longer needs recovery.
 */
export function clearEnquiryProgress(): void {
  sessionStorage.removeItem(STORAGE_KEY);
  try {
    localStorage.removeItem(ENQUIRY_PROTECTION_KEY);
  } catch (error: unknown) {
    // A stale marker is conservative; it must not invalidate server completion.
    console.warn("Atelier recovery protection could not be cleared.", error);
  }
}
