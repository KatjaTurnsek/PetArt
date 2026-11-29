import type { EnquiryResponse } from "./enquiryApi";

/**
 * Requests server-side verification of an enquiry.
 *
 * Photographs must already have been uploaded.
 * A failed request can be retried safely.
 */
export async function completeEnquiry(
    enquiry: EnquiryResponse,
): Promise<void> {
    const response = await fetch(
        "http://127.0.0.1:54321/functions/v1/complete-enquiry",
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "apikey": "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH",
            },
            body: JSON.stringify({
                enquiryId: enquiry.enquiryId,
                uploadToken: enquiry.uploadToken,
            }),
        },
    );

    if (!response.ok) {
        const message = response.status === 409
            ? "Some photographs are still missing. Please try again."
            : response.status === 403
            ? "Your enquiry upload permission has expired or is invalid."
            : "Your enquiry could not be finalised. Please try again.";

        throw new Error(message);
    }

    const result: unknown = await response.json();

    if (
        typeof result !== "object" ||
        result === null ||
        !("completed" in result) ||
        result.completed !== true
    ) {
        throw new Error(
            "The enquiry service did not confirm completion.",
        );
    }
}
