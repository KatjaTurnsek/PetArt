import { DRAFT_ACTIVITY_KEY } from "./consultationDraftActivity";
import { ENQUIRY_PROTECTION_KEY } from "./enquiryRecoveryStorage";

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

/** Clear persisted consultation data while preserving unrelated preferences.
 * Callers must first ensure that no consultation storage writers are active.
 */
export async function clearStoredConsultationDraft(): Promise<void> {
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
    DRAFT_ACTIVITY_KEY,
    ENQUIRY_PROTECTION_KEY,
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

