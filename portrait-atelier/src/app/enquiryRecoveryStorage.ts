
import type {
    EnquiryPayload,
    EnquiryResponse,
  } from "./enquiryApi";

const STORAGE_KEY = "portrait-atelier-enquiry-recovery-v1";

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
  }

/**
 * Saves unfinished enquiry progress for recovery
 * after a browser refresh in the same tab.
 *
 * Never stores photograph files in sessionStorage.
 */
export function saveEnquiryProgress(
  progress: SavedEnquiryProgress,
): void {
  sessionStorage.setItem(
    STORAGE_KEY,
    JSON.stringify(progress),
  );
}

/**
 * Restores saved enquiry progress.
 * Invalid or incomplete data is not trusted.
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

    if (
      typeof progress.submissionKey !== "string" ||
      typeof progress.uploadToken !== "string" ||
      !Array.isArray(progress.references) ||
      !Array.isArray(progress.completedUploadIds) ||
      !progress.references.every(
        (reference) =>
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
}
