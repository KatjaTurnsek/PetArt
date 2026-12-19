const EXAMPLE_CUTOUTS = {
    "atelier-example-dog.webp": {
        hash:
            "ddcf374e76eb1c2bf9e400956db9de227d4b7af661f0ce507a6f71f47447f46f",
        path: "images/example-dog-cutout.webp",
    },
    "atelier-example-cat.webp": {
        hash:
            "69c48173cf40f79a5b2ecabc76a148e4ba8af14fc1c7ff9de09bff8381d660b7",
        path: "images/example-cat-cutout.webp",
    },
} as const;

type ExampleName = keyof typeof EXAMPLE_CUTOUTS;

/**
 * Returns a prepared transparent cutout for a verified example
 * photograph, or null when normal AI processing is required.
 */
export async function loadExampleCutout(
    file: File,
): Promise<Blob | null> {
    if (
        !Object.prototype.hasOwnProperty.call(
            EXAMPLE_CUTOUTS,
            file.name,
        ) ||
        file.type !== "image/webp" ||
        file.lastModified !== 0 ||
        !globalThis.crypto?.subtle
    ) {
        return null;
    }

    const example = EXAMPLE_CUTOUTS[file.name as ExampleName];

    try {
        const digest = await crypto.subtle.digest(
            "SHA-256",
            await file.arrayBuffer(),
        );

        const hash = Array.from(new Uint8Array(digest))
            .map((byte) => byte.toString(16).padStart(2, "0"))
            .join("");

        if (hash !== example.hash) return null;

        const response = await fetch(
            `${import.meta.env.BASE_URL}${example.path}`,
        );

        if (!response.ok) return null;

        const blob = await response.blob();

        if (blob.type !== "image/webp" || blob.size === 0) {
            return null;
        }

        const bitmap = await createImageBitmap(blob);
        bitmap.close();

        return blob;
    } catch {
        // Prepared assets are optional.
        // The existing AI pipeline remains the fallback.
        return null;
    }
}
