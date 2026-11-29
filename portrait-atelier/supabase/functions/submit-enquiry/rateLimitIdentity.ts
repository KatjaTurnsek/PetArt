/**
 * Creates a pseudonymous rate-limit identifier.
 *
 * Uses HMAC-SHA-256 with a server-side secret.
 * The original identity is never stored in PostgreSQL.
 */
export async function hashRateLimitIdentity(identity: string): Promise<string> {
  const secret = Deno.env.get("ENQUIRY_RATE_LIMIT_SECRET");

  if (!secret || !/^[0-9a-f]{64}$/i.test(secret)) {
    throw new Error("Enquiry rate-limit secret is missing or invalid.");
  }

  const encoder = new TextEncoder();

  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    {
      name: "HMAC",
      hash: "SHA-256",
    },
    false,
    ["sign"]
  );

  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(identity));

  return Array.from(new Uint8Array(signature))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Gets the visitor identity used for rate limiting.
 *
 * Production requires a client address supplied by
 * the trusted Supabase/Cloudflare infrastructure.
 *
 * Local testing uses one shared identity, enabled
 * explicitly through the local environment file.
 */
export function getRateLimitIdentity(request: Request): string {
  if (Deno.env.get("ENQUIRY_RATE_LIMIT_LOCAL") === "true") {
    return "local-development";
  }

  const clientIp = request.headers.get("cf-connecting-ip");

  if (!clientIp || clientIp.includes(",")) {
    throw new Error("Trusted visitor identity is unavailable.");
  }

  return clientIp.trim();
}
