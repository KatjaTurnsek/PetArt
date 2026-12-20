import { createReferenceMultipart } from "./referenceMultipart";
import { createReferenceUploadBlob, PhotoPreparationError } from "./preparePhoto";
import { t } from "../i18n";
import type { EnquiryResponse } from "./enquiryApi";
import { getFunctionUrl, SUPABASE_PUBLISHABLE_KEY } from "./supabaseConfig";

export type ReferenceType = "pet" | "background";

export interface UploadReferenceResponse {
  referenceId: string;
  referenceType: ReferenceType;
  filePath: string;
  fileSize: number;
}

/**
 * Uploads a photograph to the private Supabase Storage bucket
 * through our authenticated enquiry upload endpoint.
 */
export async function uploadReference(
  file: File,
  referenceType: ReferenceType,
  enquiry: EnquiryResponse,
  uploadId: string,
): Promise<UploadReferenceResponse> {
  let upload: Awaited<ReturnType<typeof createReferenceUploadBlob>>;
  try {
    upload = await createReferenceUploadBlob(file);
  } catch (error) {
    throw new Error(t(error instanceof PhotoPreparationError && error.reason === "size"
      ? "photoInvalidSize" : "photoDecodeError"));
  }
  const fields = {
    enquiryId: enquiry.enquiryId,
    uploadToken: enquiry.uploadToken,
    referenceType,
    uploadId,
  };
  const formData = new FormData();
  for (const [name, value] of Object.entries(fields)) formData.append(name, value);
  formData.append("file", upload.blob, upload.filename);
  const url = getFunctionUrl("upload-reference");
  const headers = { apikey: SUPABASE_PUBLISHABLE_KEY };
  let response = await fetch(url, { method: "POST", headers, body: formData });

  // The endpoint returns 400 when multipart parsing fails. Retry once with
  // explicit serialization, using the same credentials and idempotent upload ID.
  if (response.status === 400) {
    const multipart = createReferenceMultipart(fields, upload);
    response = await fetch(url, {
      method: "POST",
      headers: { ...headers, "Content-Type": multipart.contentType },
      body: multipart.body,
    });
  }

  if (!response.ok) {
    throw new Error(t(response.status === 400 ? "referenceUploadReadError" :
      response.status === 413 ? "photoInvalidSize" : "referenceUploadError"));
  }

  const result: unknown = await response.json();

  if (
    typeof result !== "object" ||
    result === null ||
    !("uploaded" in result) ||
    result.uploaded !== true ||
    !("referenceId" in result) ||
    typeof result.referenceId !== "string" ||
    !("referenceType" in result) ||
    result.referenceType !== referenceType ||
    !("filePath" in result) ||
    typeof result.filePath !== "string" ||
    !("fileSize" in result) ||
    typeof result.fileSize !== "number"
  ) {
    throw new Error(
      "The upload service returned an unexpected response.",
    );
  }

  return {
    referenceId: result.referenceId,
    referenceType,
    filePath: result.filePath,
    fileSize: result.fileSize,
  };
}
