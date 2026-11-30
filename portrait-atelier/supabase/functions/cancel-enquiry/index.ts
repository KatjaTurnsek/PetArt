import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";

import {
  getRateLimitIdentity,
  hashRateLimitIdentity,
} from "../_shared/security/rateLimitIdentity.ts";

/**
 * Portrait Atelier — Cancel an unfinished enquiry.
 *
 * Authenticates the original submission credentials
 * before requesting atomic cancellation in PostgreSQL.
 *
 * Completed enquiries are never cancelled.
 */

const MAX_BODY_BYTES = 2048;

interface CancellationRequest {
  submissionKey: string;
  uploadToken: string;
}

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
 * Validates the original submission credentials.
 */
function validateCredentials(
  input: unknown,
): CancellationRequest | null {
  if (!isRecord(input)) {
    return null;
  }

  const { submissionKey, uploadToken } = input;

  if (
    typeof submissionKey !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      .test(submissionKey) ||
    typeof uploadToken !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/.test(uploadToken)
  ) {
    return null;
  }

  return {
    submissionKey,
    uploadToken,
  };
}

/**
 * Converts the original upload token into its SHA-256 hash.
 *
 * Raw upload tokens are never stored in PostgreSQL.
 */
async function hashUploadToken(
  token: string,
): Promise<string> {
  const bytes = new TextEncoder().encode(token);

  const digest = await crypto.subtle.digest(
    "SHA-256",
    bytes,
  );

  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export default {
  fetch: withSupabase(
    { auth: "publishable" },
    async (request, ctx) => {
      if (request.method !== "POST") {
        return jsonResponse(
          {
            success: false,
            code: "METHOD_NOT_ALLOWED",
            message: "Use POST.",
          },
          405,
        );
      }

      const contentType = request.headers
        .get("content-type")
        ?.toLowerCase();

      if (!contentType?.includes("application/json")) {
        return jsonResponse(
          {
            success: false,
            code: "UNSUPPORTED_MEDIA_TYPE",
            message: "Send JSON.",
          },
          415,
        );
      }

      const declaredLength = Number(
        request.headers.get("content-length") ?? "0",
      );

      if (declaredLength > MAX_BODY_BYTES) {
        return jsonResponse(
          {
            success: false,
            code: "PAYLOAD_TOO_LARGE",
            message: "Request is too large.",
          },
          413,
        );
      }

      let input: unknown;

      try {
        const raw = await request.text();

        if (
          new TextEncoder().encode(raw).length >
            MAX_BODY_BYTES
        ) {
          return jsonResponse(
            {
              success: false,
              code: "PAYLOAD_TOO_LARGE",
              message: "Request is too large.",
            },
            413,
          );
        }

        input = JSON.parse(raw) as unknown;
      } catch {
        return jsonResponse(
          {
            success: false,
            code: "INVALID_JSON",
            message: "Invalid JSON.",
          },
          400,
        );
      }

      const credentials = validateCredentials(input);

      if (!credentials) {
        return jsonResponse(
          {
            success: false,
            code: "INVALID_CREDENTIALS",
            message: "Invalid enquiry credentials.",
          },
          422,
        );
      }

      try {
        // Identify the visitor without storing their raw IP.
        const identity = getRateLimitIdentity(request);
        const identityHash = await hashRateLimitIdentity(identity);

        // Reserve an independent cancellation allowance.
        const { data: allowed, error: rateLimitError } = await ctx
          .supabaseAdmin
          .rpc(
            "reserve_cancellation_rate_limit",
            {
              p_identity_hash: identityHash,
            },
          );

        if (rateLimitError) {
          return jsonResponse(
            {
              success: false,
              code: "RATE_LIMIT_ERROR",
              message: "The enquiry service is temporarily unavailable.",
            },
            503,
          );
        }

        if (allowed !== true) {
          return jsonResponse(
            {
              success: false,
              code: "RATE_LIMIT_EXCEEDED",
              message:
                "Too many cancellation attempts. Please try again later. " +
                "Your portrait choices and photographs are still saved.",
            },
            429,
          );
        }

        const tokenHash = await hashUploadToken(
          credentials.uploadToken,
        );

        // PostgreSQL synchronises cancellation with
        // enquiry creation and completion.
        const { data: result, error } = await ctx
          .supabaseAdmin
          .rpc(
            "cancel_portrait_enquiry",
            {
              p_submission_key: credentials.submissionKey,
              p_upload_token_hash: tokenHash,
            },
          );

        if (error) {
          return jsonResponse(
            {
              success: false,
              code: "CANCELLATION_FAILED",
              message: "Your enquiry could not be cancelled. Please try again.",
            },
            503,
          );
        }

        switch (result) {
          case "cancelled":
          case "already_cancelled":
            return jsonResponse(
              {
                success: true,
                cancelled: true,
                alreadyCancelled: result === "already_cancelled",
                message: "Your unfinished enquiry has been cancelled.",
              },
              200,
            );

          case "already_completed":
            return jsonResponse(
              {
                success: true,
                cancelled: false,
                alreadyCompleted: true,
                message: "Your enquiry has already been received successfully.",
              },
              200,
            );

          case "unauthorised":
            return jsonResponse(
              {
                success: false,
                code: "UNAUTHORISED",
                message: "Enquiry not authorised.",
              },
              403,
            );

          default:
            return jsonResponse(
              {
                success: false,
                code: "UNEXPECTED_CANCELLATION_RESULT",
                message: "Your enquiry status could not be confirmed.",
              },
              503,
            );
        }
      } catch {
        return jsonResponse(
          {
            success: false,
            code: "CANCELLATION_FAILED",
            message: "Your enquiry could not be cancelled. Please try again.",
          },
          503,
        );
      }
    },
  ),
};
