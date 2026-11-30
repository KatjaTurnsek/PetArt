import { EnquiryApiError } from "./enquiryApi";
import { getFunctionUrl, SUPABASE_PUBLISHABLE_KEY } from "./supabaseConfig";

/**
 * Portrait Atelier — Enquiry cancellation API.
 *
 * Cancels an unfinished submission without removing
 * the customer's photographs or portrait choices.
 */

export type EnquiryCancellationResult =
    | { status: "cancelled" }
    | { status: "already-completed" };

function isRecord(
    value: unknown,
): value is Record<string, unknown> {
    return (
        typeof value === "object" &&
        value !== null &&
        !Array.isArray(value)
    );
}

/**
 * Requests cancellation using the original submission
 * credentials.
 *
 * Recovery data must only be removed after the server
 * confirms cancellation or successful completion.
 */
export async function cancelEnquiry(
    submissionKey: string,
    uploadToken: string,
): Promise<EnquiryCancellationResult> {
    const response = await fetch(
        getFunctionUrl("cancel-enquiry"),
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                apikey: SUPABASE_PUBLISHABLE_KEY,
            },
            body: JSON.stringify({
                submissionKey,
                uploadToken,
            }),
        },
    );

    if (!response.ok) {
        const message = response.status === 429
            ? "Too many cancellation attempts. Please try again later."
            : response.status === 403
            ? "Your enquiry could not be verified. Please contact Pet Art with Heart."
            : "Your enquiry status could not be confirmed. Please try again.";

        throw new EnquiryApiError(
            message,
            response.status,
        );
    }

    const result: unknown = await response.json();

    if (!isRecord(result) || result.success !== true) {
        throw new Error(
            "The enquiry service returned an unexpected response.",
        );
    }

    if (
        result.cancelled === false &&
        result.alreadyCompleted === true
    ) {
        return {
            status: "already-completed",
        };
    }

    if (
        result.cancelled === true &&
        result.alreadyCompleted !== true
    ) {
        return {
            status: "cancelled",
        };
    }

    throw new Error(
        "The enquiry cancellation status could not be confirmed.",
    );
}
