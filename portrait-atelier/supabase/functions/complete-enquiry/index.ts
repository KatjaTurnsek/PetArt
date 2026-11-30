import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";

/**
 * Portrait Atelier — Complete an enquiry.
 *
 * Authenticates the upload token before asking PostgreSQL
 * to verify and complete the enquiry.
 *
 * Triggers independent artist and customer emails
 * after successful completion.
 */

interface CompletionRequest {
  enquiryId: string;
  uploadToken: string;
}

type CompletionEmailFunction =
  | "send-enquiry-notification"
  | "send-customer-confirmation";

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
): Response {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}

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
 * The original upload token is never stored in the database.
 * Compare its SHA-256 hash with the saved hash.
 */
async function hashUploadToken(token: string): Promise<string> {
  const bytes = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest("SHA-256", bytes);

  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Requests an email notification from a server-only Edge Function.
 *
 * The secret API key is never exposed to the customer's browser.
 * Email delivery failures must never undo a completed enquiry.
 */
async function sendCompletionEmail(
  enquiryId: string,
  functionName: CompletionEmailFunction,
): Promise<void> {
  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");

    const secretKeysJson = Deno.env.get("SUPABASE_SECRET_KEYS");

    const secretKeys: unknown = secretKeysJson
      ? JSON.parse(secretKeysJson)
      : null;

    const namedSecret = isRecord(secretKeys) &&
        typeof secretKeys.default === "string"
      ? secretKeys.default
      : null;

    const secretKey = namedSecret ?? Deno.env.get("SUPABASE_SECRET_KEY");

    if (!supabaseUrl || !secretKey) {
      throw new Error("Email service is not configured.");
    }

    const endpoint = new URL(
      `/functions/v1/${functionName}`,
      supabaseUrl,
    );

    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "apikey": secretKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ enquiryId }),
      signal: AbortSignal.timeout(45000),
    });

    if (!response.ok) {
      throw new Error(
        `Email service returned HTTP ${response.status}.`,
      );
    }
  } catch (error: unknown) {
    // The enquiry remains completed even if email delivery fails.
    // Unsent emails can be recovered independently.
    console.error(
      `${functionName} failed:`,
      error instanceof Error ? error.message : "Unknown error",
    );
  }
}

export default {
  fetch: withSupabase(
    { auth: "publishable" },
    async (request, ctx) => {
      if (request.method !== "POST") {
        return jsonResponse(
          { success: false, message: "Use POST." },
          405,
        );
      }

      const contentType = request.headers
        .get("content-type")
        ?.toLowerCase();

      if (!contentType?.includes("application/json")) {
        return jsonResponse(
          { success: false, message: "Send JSON." },
          415,
        );
      }

      let input: unknown;

      try {
        const raw = await request.text();

        if (new TextEncoder().encode(raw).length > 4096) {
          return jsonResponse(
            { success: false, message: "Request is too large." },
            413,
          );
        }

        input = JSON.parse(raw) as unknown;
      } catch {
        return jsonResponse(
          { success: false, message: "Invalid JSON." },
          400,
        );
      }

      if (!isRecord(input)) {
        return jsonResponse(
          { success: false, message: "Invalid request." },
          422,
        );
      }

      const { enquiryId, uploadToken } = input;

      if (
        typeof enquiryId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
          .test(enquiryId) ||
        typeof uploadToken !== "string" ||
        !/^[A-Za-z0-9_-]{43}$/.test(uploadToken)
      ) {
        return jsonResponse(
          {
            success: false,
            message: "Invalid enquiry credentials.",
          },
          422,
        );
      }

      const credentials: CompletionRequest = {
        enquiryId,
        uploadToken,
      };

      try {
        const tokenHash = await hashUploadToken(
          credentials.uploadToken,
        );

        const { data: enquiry, error: lookupError } = await ctx
          .supabaseAdmin
          .from("portrait_enquiries")
          .select(
            "id, upload_token_hash, upload_expires_at",
          )
          .eq("id", credentials.enquiryId)
          .maybeSingle();

        if (lookupError) {
          return jsonResponse(
            {
              success: false,
              message: "Enquiry lookup failed.",
            },
            503,
          );
        }

        if (
          !enquiry ||
          enquiry.upload_token_hash !== tokenHash
        ) {
          return jsonResponse(
            {
              success: false,
              message: "Enquiry not authorised.",
            },
            403,
          );
        }

        if (
          !enquiry.upload_expires_at ||
          Date.parse(enquiry.upload_expires_at) <= Date.now()
        ) {
          return jsonResponse(
            {
              success: false,
              message: "Upload permission expired.",
            },
            403,
          );
        }

        // The database verifies the required photographs
        // and composition before completing the enquiry.
        const { data: completed, error: completionError } = await ctx
          .supabaseAdmin
          .rpc(
            "complete_portrait_enquiry",
            {
              p_enquiry_id: credentials.enquiryId,
            },
          );

        if (completionError) {
          return jsonResponse(
            {
              success: false,
              message: "Enquiry completion failed.",
            },
            503,
          );
        }

        if (completed !== true) {
          return jsonResponse(
            {
              success: false,
              code: "PHOTOGRAPHS_INCOMPLETE",
              message: "Not all expected photographs are uploaded.",
            },
            409,
          );
        }

        // The enquiry is complete.
        // Attempt both emails independently and in parallel.
        // Email failures must not undo the completed enquiry.
        await Promise.all([
          sendCompletionEmail(
            credentials.enquiryId,
            "send-enquiry-notification",
          ),
          sendCompletionEmail(
            credentials.enquiryId,
            "send-customer-confirmation",
          ),
        ]);

        return jsonResponse(
          {
            success: true,
            completed: true,
            enquiryId: credentials.enquiryId,
          },
          200,
        );
      } catch {
        return jsonResponse(
          {
            success: false,
            message: "The enquiry could not be completed.",
          },
          503,
        );
      }
    },
  ),
};
