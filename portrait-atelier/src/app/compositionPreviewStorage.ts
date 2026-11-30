const DATABASE_NAME = "portrait-atelier";
const STORE_NAME = "photographs";
const PREVIEW_KEY = "enquiry-composition-preview";

interface StoredCompositionPreview {
    blob: Blob;
    signature: string | null;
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

    const database = await openDatabase();

    try {
        await new Promise<void>((resolve, reject) => {
            const transaction = database.transaction(
                STORE_NAME,
                "readwrite",
            );

            const record: StoredCompositionPreview = {
                blob,
                signature,
            };

            transaction.objectStore(STORE_NAME).put(
                record,
                PREVIEW_KEY,
            );

            transaction.oncomplete = () => resolve();

            transaction.onerror = () =>
                reject(
                    transaction.error ??
                        new Error("Could not save composition preview."),
                );

            transaction.onabort = () =>
                reject(
                    transaction.error ??
                        new Error("Composition preview save was cancelled."),
                );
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

                // Support older previews saved directly as Blob objects.
                if (value instanceof Blob) {
                    resolve(value);
                    return;
                }

                if (
                    typeof value === "object" &&
                    value !== null &&
                    "blob" in value &&
                    value.blob instanceof Blob
                ) {
                    resolve(value.blob);
                    return;
                }

                resolve(null);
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
                    "blob" in value &&
                    value.blob instanceof Blob &&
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

                if (
                    typeof value === "object" &&
                    value !== null &&
                    "blob" in value &&
                    value.blob instanceof Blob &&
                    value.blob.size > 0 &&
                    value.blob.type === "image/png" &&
                    "signature" in value &&
                    value.signature === expectedSignature
                ) {
                    resolve(value.blob);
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
