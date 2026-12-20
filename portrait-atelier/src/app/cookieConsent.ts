/* Compatible with the Pet Art with Heart version 1 consent record. */
export const CONSENT_STORAGE_KEY = "petart-cookie-consent";
const CONSENT_VERSION = 1;
const CONSENT_DURATION = 180 * 24 * 60 * 60 * 1000;

interface Consent {
  version: number;
  analytics: boolean;
  updatedAt: number;
  expiresAt: number;
}

let temporaryConsent: Consent | null = null;

function isValidConsent(value: unknown): value is Consent {
  if (!value || typeof value !== "object") return false;
  const consent = value as Partial<Consent>;
  return consent.version === CONSENT_VERSION &&
    typeof consent.analytics === "boolean" &&
    typeof consent.expiresAt === "number" &&
    Number.isFinite(consent.expiresAt) && consent.expiresAt > Date.now();
}

/** Read the shared, unexpired consent preference. */
export function getConsent(): Consent | null {
  if (isValidConsent(temporaryConsent)) return temporaryConsent;
  try {
    const stored = localStorage.getItem(CONSENT_STORAGE_KEY);
    if (!stored) return null;
    const consent: unknown = JSON.parse(stored);
    if (isValidConsent(consent)) return consent;
    localStorage.removeItem(CONSENT_STORAGE_KEY);
  } catch { /* Storage may be unavailable; analytics remains disabled. */ }
  return null;
}

/** Persist a preference, failing closed when storage is unavailable. */
export function setConsent(analytics: boolean): Consent {
  const now = Date.now();
  const consent: Consent = { version: CONSENT_VERSION, analytics, updatedAt: now, expiresAt: now + CONSENT_DURATION };
  try {
    localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(consent));
    temporaryConsent = null;
  } catch {
    consent.analytics = false;
    temporaryConsent = consent;
    try { localStorage.removeItem(CONSENT_STORAGE_KEY); } catch { /* Storage unavailable. */ }
  }
  window.dispatchEvent(new CustomEvent("petart:consent-changed", { detail: consent }));
  return consent;
}
