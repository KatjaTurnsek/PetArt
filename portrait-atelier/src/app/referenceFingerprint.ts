/**
 * Creates a SHA-256 fingerprint from a photograph's contents.
 *
 * The fingerprint helps verify that a restored photograph
 * matches the original upload after a browser refresh.
 *
 * The photograph itself never leaves the browser
 * during this calculation.
 */
export async function createReferenceFingerprint(file: File): Promise<string> {
  const content = await file.arrayBuffer();

  const digest = await crypto.subtle.digest("SHA-256", content);

  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}
