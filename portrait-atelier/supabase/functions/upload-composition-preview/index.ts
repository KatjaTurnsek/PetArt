import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";

/**
 * Portrait Atelier — Composition preview upload.
 *
 * Stores one PNG preview per enquiry.
 * Original reference photographs remain separate.
 */

const BUCKET_NAME = "portrait-composition-previews";
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_REQUEST_BYTES = MAX_FILE_BYTES + 1024 * 1024;

interface StoredPreview {
  enquiry_id: string;
  storage_path: string;
  content_type: string;
  file_size: number;
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function isUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value,
    )
  );
}

function validUploadToken(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[A-Za-z0-9_-]{43}$/.test(value)
  );
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new Uint8Array(bytes),
  );

  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function hasPngSignature(bytes: Uint8Array): boolean {
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];

  return signature.every(
    (value, index) => bytes[index] === value,
  );
}

function matchesPreview(
  existing: StoredPreview,
  enquiryId: string,
  storagePath: string,
  fileSize: number,
): boolean {
  return (
    existing.enquiry_id === enquiryId &&
    existing.storage_path === storagePath &&
    existing.content_type === "image/png" &&
    existing.file_size === fileSize
  );
}

export default {
  fetch: withSupabase(
    { auth: "publishable" },
    async (request, ctx) => {
      if (request.method !== "POST") {
        return jsonResponse(
          { success: false, message: "Method not allowed." },
          405,
        );
      }

      const contentType = request.headers.get("content-type") ?? "";

      if (
        !contentType.toLowerCase().startsWith(
          "multipart/form-data",
        )
      ) {
        return jsonResponse(
          {
            success: false,
            message: "Please upload the composition as form data.",
          },
          415,
        );
      }

      const declaredLength = Number(
        request.headers.get("content-length") ?? "0",
      );

      if (declaredLength > MAX_REQUEST_BYTES) {
        return jsonResponse(
          { success: false, message: "Preview is too large." },
          413,
        );
      }

      let formData: FormData;

      try {
        formData = await request.formData();
      } catch {
        return jsonResponse(
          { success: false, message: "Could not read preview upload." },
          400,
        );
      }

      const enquiryId = formData.get("enquiryId");
      const uploadToken = formData.get("uploadToken");
      const file = formData.get("file");

      if (!isUuid(enquiryId) || !validUploadToken(uploadToken)) {
        return jsonResponse(
          {
            success: false,
            message: "Upload permission is invalid.",
          },
          403,
        );
      }

      if (
        !(file instanceof File) ||
        file.type !== "image/png" ||
        file.size < 1 ||
        file.size > MAX_FILE_BYTES
      ) {
        return jsonResponse(
          {
            success: false,
            message: "Please upload a PNG preview under 5 MB.",
          },
          422,
        );
      }

      const imageBytes = new Uint8Array(
        await file.arrayBuffer(),
      );

      if (!hasPngSignature(imageBytes)) {
        return jsonResponse(
          {
            success: false,
            message: "The uploaded image is not a valid PNG.",
          },
          422,
        );
      }

      const tokenHash = await sha256(
        new TextEncoder().encode(uploadToken),
      );

      // Authenticate before accessing private enquiry data.
      const { data: enquiry, error: enquiryError } = await ctx.supabaseAdmin
        .from("portrait_enquiries")
        .select("id, completed_at")
        .eq("id", enquiryId)
        .eq("upload_token_hash", tokenHash)
        .gt("upload_expires_at", new Date().toISOString())
        .maybeSingle();

      if (enquiryError) {
        return jsonResponse(
          {
            success: false,
            message: "Could not verify upload permission.",
          },
          500,
        );
      }

      if (!enquiry) {
        return jsonResponse(
          {
            success: false,
            message: "Upload permission is invalid or expired.",
          },
          403,
        );
      }

      // Content-addressed path: retries of identical
      // images use exactly the same storage location.
      const imageHash = await sha256(imageBytes);

      const storagePath = `${enquiryId}/composition-preview-${imageHash}.png`;

      const { data: existing, error: lookupError } = await ctx.supabaseAdmin
        .from("portrait_composition_previews")
        .select(
          "enquiry_id, storage_path, content_type, file_size",
        )
        .eq("enquiry_id", enquiryId)
        .maybeSingle();

      if (lookupError) {
        return jsonResponse(
          {
            success: false,
            message: "Could not check the existing preview.",
          },
          500,
        );
      }

      if (existing) {
        if (
          !matchesPreview(
            existing as StoredPreview,
            enquiryId,
            storagePath,
            file.size,
          )
        ) {
          return jsonResponse(
            {
              success: false,
              message: "A different composition preview is already saved " +
                "for this enquiry.",
            },
            409,
          );
        }

        return jsonResponse(
          {
            success: true,
            reused: true,
            message: "Previously uploaded preview recognised.",
          },
          200,
        );
      }

      if (enquiry.completed_at !== null) {
        return jsonResponse(
          {
            success: false,
            message: "This enquiry has already been completed.",
          },
          409,
        );
      }

      const storage = ctx.supabaseAdmin.storage.from(BUCKET_NAME);

      // Never overwrite an existing preview.
      const { error: uploadError } = await storage.upload(
        storagePath,
        file,
        {
          contentType: "image/png",
          upsert: false,
        },
      );

      if (uploadError) {
        // A previous interrupted request may have uploaded
        // the image before recording it in the database.
        // Verify the stored bytes before recovering.
        const { data: storedFile, error: downloadError } = await storage
          .download(storagePath);

        if (downloadError || !storedFile) {
          return jsonResponse(
            {
              success: false,
              message: "Could not save the preview. Please retry.",
            },
            409,
          );
        }

        const storedBytes = new Uint8Array(
          await storedFile.arrayBuffer(),
        );

        if (
          storedBytes.length !== imageBytes.length ||
          await sha256(storedBytes) !== imageHash
        ) {
          return jsonResponse(
            {
              success: false,
              message: "The stored preview does not match this upload.",
            },
            409,
          );
        }
      }

      const { error: recordError } = await ctx.supabaseAdmin
        .from("portrait_composition_previews")
        .insert({
          enquiry_id: enquiryId,
          storage_path: storagePath,
          content_type: "image/png",
          file_size: file.size,
        });

      if (recordError) {
        // A concurrent retry may have recorded the same preview.
        const { data: recorded } = await ctx.supabaseAdmin
          .from("portrait_composition_previews")
          .select(
            "enquiry_id, storage_path, content_type, file_size",
          )
          .eq("enquiry_id", enquiryId)
          .maybeSingle();

        if (
          recorded &&
          matchesPreview(
            recorded as StoredPreview,
            enquiryId,
            storagePath,
            file.size,
          )
        ) {
          return jsonResponse(
            {
              success: true,
              reused: true,
              message: "Composition preview already recorded.",
            },
            200,
          );
        }

        return jsonResponse(
          {
            success: false,
            message:
              "Preview uploaded but could not be recorded. Please retry.",
          },
          500,
        );
      }

      return jsonResponse(
        {
          success: true,
          reused: false,
          message: "Composition preview saved successfully.",
        },
        201,
      );
    },
  ),
};
