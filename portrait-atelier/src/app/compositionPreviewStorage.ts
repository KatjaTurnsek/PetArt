const DATABASE_NAME = "portrait-atelier";
const STORE_NAME = "photographs";
const PREVIEW_KEY = "enquiry-composition-preview";

interface StoredCompositionPreview {
    blob?: Blob;
    bytes?: ArrayBuffer;
    signature: string | null;
}

/** Read both the original Blob record and a Safari-safe byte-backed record. */
function restorePreview(value: unknown): Blob | null {
    if (value instanceof Blob) return value;
    if (!value || typeof value !== "object") return null;
    const record = value as Partial<StoredCompositionPreview>;
    if (record.blob instanceof Blob) return record.blob;
    if (record.bytes instanceof ArrayBuffer && record.bytes.byteLength > 8) {
        const header = new Uint8Array(record.bytes, 0, 8);
        if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => header[index] === byte)) {
            return new Blob([record.bytes], { type: "image/png" });
        }
    }
    return null;
}

/**
 * Opens the existing Atelier IndexedDB database.
 */
function openDatabase(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DATABASE_NAME, 1);

        request.onupgradeneeded = () => {
            const database = request.result;

            if (!database.objectStoreNames.contains(STORE_NAME)) {
                database.createObjectStore(STORE_NAME);
            }
        };

        request.onsuccess = () => resolve(request.result);

        request.onerror = () =>
            reject(
                request.error ??
                    new Error("Composition preview storage is unavailable."),
            );
    });
}

/**
 * Saves the latest rendered composition preview.
 */

export async function saveCompositionPreview(
    blob: Blob,
    signature: string | null = null,
): Promise<void> {
    if (blob.size === 0 || blob.type !== "image/png") {
        throw new Error("Invalid composition preview image.");
    }

    try {
        await writePreviewRecord({ blob, signature });
    } catch {
        // WebKit can reject canvas-backed Blob objects. The bytes are identical.
        const bytes = await blob.arrayBuffer();
        await writePreviewRecord({ bytes, signature });
    }
}

async function writePreviewRecord(record: StoredCompositionPreview): Promise<void> {
    const database = await openDatabase();
    try {
        await new Promise<void>((resolve, reject) => {
            const transaction = database.transaction(STORE_NAME, "readwrite");
            transaction.objectStore(STORE_NAME).put(record, PREVIEW_KEY);
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error ?? new Error("Could not save composition preview."));
            transaction.onabort = () => reject(transaction.error ?? new Error("Composition preview save was cancelled."));
        });
    } finally {
        database.close();
    }
}

/**
 * Loads the latest saved composition preview.
 */
export async function loadCompositionPreview(): Promise<Blob | null> {
    const database = await openDatabase();

    try {
        return await new Promise<Blob | null>((resolve, reject) => {
            const transaction = database.transaction(
                STORE_NAME,
                "readonly",
            );

            const request = transaction
                .objectStore(STORE_NAME)
                .get(PREVIEW_KEY);

            request.onsuccess = () => {
                const value: unknown = request.result;

                resolve(restorePreview(value));
            };

            request.onerror = () =>
                reject(
                    request.error ??
                        new Error("Could not load composition preview."),
                );
        });
    } finally {
        database.close();
    }
}

/**
 * Removes a saved preview when it is no longer needed.
 */
export async function clearCompositionPreview(): Promise<void> {
    const database = await openDatabase();

    try {
        await new Promise<void>((resolve, reject) => {
            const transaction = database.transaction(
                STORE_NAME,
                "readwrite",
            );

            transaction.objectStore(STORE_NAME).delete(PREVIEW_KEY);

            transaction.oncomplete = () => resolve();

            transaction.onerror = () =>
                reject(
                    transaction.error ??
                        new Error("Could not remove composition preview."),
                );

            transaction.onabort = () =>
                reject(
                    transaction.error ??
                        new Error("Composition preview removal was cancelled."),
                );
        });
    } finally {
        database.close();
    }
}

/**
 * Loads the signature associated with a saved preview.
 *
 * Older previews without signatures return null and
 * must be captured again before submission.
 */
export async function loadCompositionPreviewSignature(): Promise<
    string | null
> {
    const database = await openDatabase();

    try {
        return await new Promise<string | null>((resolve, reject) => {
            const transaction = database.transaction(
                STORE_NAME,
                "readonly",
            );

            const request = transaction
                .objectStore(STORE_NAME)
                .get(PREVIEW_KEY);

            request.onsuccess = () => {
                const value: unknown = request.result;

                if (
                    typeof value === "object" &&
                    value !== null &&
                    restorePreview(value) !== null &&
                    "signature" in value &&
                    typeof value.signature === "string"
                ) {
                    resolve(value.signature);
                    return;
                }

                resolve(null);
            };

            request.onerror = () =>
                reject(
                    request.error ??
                        new Error("Could not load composition signature."),
                );
        });
    } finally {
        database.close();
    }
}

/**
 * Loads a saved composition preview only when its signature
 * matches the expected composition.
 *
 * Outdated, invalid and unsigned previews return null
 * and must be regenerated.
 */
export async function loadMatchingCompositionPreview(
    expectedSignature: string,
): Promise<Blob | null> {
    const database = await openDatabase();

    try {
        return await new Promise<Blob | null>((resolve, reject) => {
            const transaction = database.transaction(
                STORE_NAME,
                "readonly",
            );

            const request = transaction
                .objectStore(STORE_NAME)
                .get(PREVIEW_KEY);

            request.onsuccess = () => {
                const value: unknown = request.result;

                const blob = restorePreview(value);
                if (
                    typeof value === "object" && value !== null &&
                    blob && blob.size > 0 && blob.type === "image/png" &&
                    "signature" in value && value.signature === expectedSignature
                ) {
                    resolve(blob);
                    return;
                }

                resolve(null);
            };

            request.onerror = () =>
                reject(
                    request.error ??
                        new Error(
                            "Could not verify composition preview.",
                        ),
                );
        });
    } finally {
        database.close();
    }
}
