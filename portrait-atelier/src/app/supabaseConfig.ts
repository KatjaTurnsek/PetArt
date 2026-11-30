/**
 * Portrait Atelier — Shared Supabase API configuration.
 *
 * Uses Vite environment variables to support local
 * development and production deployments.
 *
 * Only public configuration belongs in this module.
 */

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim();

export const SUPABASE_PUBLISHABLE_KEY = import.meta.env
    .VITE_SUPABASE_PUBLISHABLE_KEY?.trim();

if (!supabaseUrl || !SUPABASE_PUBLISHABLE_KEY) {
    throw new Error("Supabase configuration is missing.");
}

const baseUrl = new URL(supabaseUrl);

if (
    baseUrl.protocol !== "https:" &&
    !(
        baseUrl.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(baseUrl.hostname)
    )
) {
    throw new Error("Invalid Supabase API URL.");
}

/**
 * Returns the endpoint for a Supabase Edge Function.
 */
export function getFunctionUrl(functionName: string): string {
    return new URL(
        `/functions/v1/${functionName}`,
        baseUrl,
    ).toString();
}
