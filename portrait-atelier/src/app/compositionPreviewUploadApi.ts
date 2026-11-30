import type { EnquiryResponse } from "./enquiryApi";
import { getFunctionUrl, SUPABASE_PUBLISHABLE_KEY } from "./supabaseConfig";

const MAX_PREVIEW_BYTES = 5 * 1024 * 1024;

/**
 * Uploads the customer's completed portrait composition
 * separately from the original reference photographs.
 *
 * The preview is stored in a private Supabase bucket
 * and does not count towards reference upload limits.
 */
export async function uploadCompositionPreview(
    blob: Blob,
    enquiry: EnquiryResponse,
): Promise<void> {
    if (
        blob.type !== "image/png" ||
        blob.size === 0 ||
        blob.size > MAX_PREVIEW_BYTES
    ) {
        throw new Error(
            "The portrait preview must be a PNG smaller than 5 MB.",
        );
    }

    const formData = new FormData();

    formData.append("enquiryId", enquiry.enquiryId);
    formData.append("uploadToken", enquiry.uploadToken);

    formData.append(
        "file",
        blob,
        "portrait-composition.png",
    );

    const response = await fetch(
        getFunctionUrl("upload-composition-preview"),
        {
            method: "POST",
            headers: {
                apikey: SUPABASE_PUBLISHABLE_KEY,
            },
            body: formData,
        },
    );

    if (!response.ok) {
        throw new Error(
            "The portrait preview could not be uploaded. Please try again.",
        );
    }

    const result: unknown = await response.json();

    if (
        typeof result !== "object" ||
        result === null ||
        !("success" in result) ||
        result.success !== true
    ) {
        throw new Error(
            "The preview upload service returned an unexpected response.",
        );
    }
}
