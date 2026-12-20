/** Explicit multipart encoding for a single retry when browser FormData is rejected. */
export function createReferenceMultipart(
  fields: Readonly<Record<"enquiryId" | "uploadToken" | "referenceType" | "uploadId", string>>,
  file: { blob: Blob; filename: string },
): { body: Blob; contentType: string } {
  const boundary = `Atelier-${crypto.randomUUID()}`;
  const parts: BlobPart[] = [];
  // Field names are fixed by the API; values are IDs, token and reference type.
  for (const [name, value] of Object.entries(fields)) {
    parts.push(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`);
  }
  // Both the filename and MIME type come from validated image bytes.
  parts.push(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.filename}"\r\nContent-Type: ${file.blob.type}\r\n\r\n`, file.blob, `\r\n--${boundary}--\r\n`);
  return {
    body: new Blob(parts),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}
