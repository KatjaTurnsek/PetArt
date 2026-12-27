import { CONSENT_STORAGE_KEY, getConsent } from "./cookieConsent";

const MEASUREMENT_ID = "G-4BP4G6562F";
const DISABLE_KEY = `ga-disable-${MEASUREMENT_ID}` as const;
const MAX_TIMEOUT = 2_147_483_647;

type AnalyticsWindow = Window & {
  [DISABLE_KEY]?: boolean;
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
  doNotTrack?: string;
};

const analyticsWindow = window as AnalyticsWindow;
let initialized = false;
let script: HTMLScriptElement | null = null;
let loaded = false;
let configured = false;
let enabled = false;
let expiryTimer: number | undefined;

function doNotTrack(): boolean {
  const browser = navigator as Navigator & { msDoNotTrack?: string };
  return [navigator.doNotTrack, analyticsWindow.doNotTrack, browser.msDoNotTrack]
    .some((value) => value === "1" || value === "yes");
}

/** Remove accessible GA cookies at the root and Atelier paths. */
function removeAnalyticsCookies(): void {
  const hostname = location.hostname;
  const paths = new Set(["/", location.pathname]);
  const segments = location.pathname.split("/").filter(Boolean);
  for (let index = 1; index <= segments.length; index += 1) {
    const path = `/${segments.slice(0, index).join("/")}`;
    paths.add(path);
    paths.add(`${path}/`);
  }
  const domains = ["", `; Domain=${hostname}`];
  if (hostname === "pet-art.net" || hostname.endsWith(".pet-art.net")) {
    domains.push("; Domain=pet-art.net");
  }
  try {
    for (const cookie of document.cookie.split(";")) {
      const name = cookie.split("=")[0].trim();
      if (name !== "_ga" && !name.startsWith("_ga_")) continue;
      for (const path of paths) {
        for (const domain of domains) {
          document.cookie = `${name}=; Max-Age=0; Path=${path}${domain}`;
        }
      }
    }
  } catch { /* Cookie access may be restricted by the browser. */ }
}

function disableAnalytics(): void {
  analyticsWindow[DISABLE_KEY] = true;
  if (enabled) {
    enabled = false;
    analyticsWindow.gtag?.("consent", "update", { analytics_storage: "denied" });
  }
  removeAnalyticsCookies();
}

function enableAnalytics(): void {
  if (!loaded || enabled) return;
  analyticsWindow[DISABLE_KEY] = false;
  enabled = true;
  analyticsWindow.gtag?.("consent", "update", { analytics_storage: "granted" });
  if (configured) return;
  configured = true;
  analyticsWindow.gtag?.("config", MEASUREMENT_ID, {
    send_page_view: true,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    page_location: `${location.origin}${location.pathname}`,
    page_referrer: document.referrer ? safeReferrer(document.referrer) : "",
    page_title: "Portrait Atelier",
    site_page: "portrait-atelier",
    site_language: document.documentElement.lang,
    ...(location.hostname === "localhost" || location.hostname === "127.0.0.1"
      ? { debug_mode: true } : {}),
  });
}

function safeReferrer(value: string): string {
  try { return new URL(value).origin + "/"; }
  catch { return ""; }
}

function loadAnalytics(): void {
  if (script) return;
  analyticsWindow.dataLayer = analyticsWindow.dataLayer || [];
  // Google requires the standard arguments-object queue format.
  analyticsWindow.gtag = function () {
    analyticsWindow.dataLayer?.push(arguments);
  };
  analyticsWindow.gtag("consent", "default", {
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
    analytics_storage: "denied",
  });
  analyticsWindow.gtag("js", new Date());
  script = document.createElement("script");
  script.async = true;
  script.referrerPolicy = "no-referrer";
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(MEASUREMENT_ID)}`;
  script.addEventListener("load", () => {
    loaded = true;
    synchronizeAnalytics();
  }, { once: true });
  script.addEventListener("error", () => {
    analyticsWindow[DISABLE_KEY] = true;
    script?.remove();
    script = null;
  }, { once: true });
  document.head.appendChild(script);
}

function synchronizeAnalytics(): void {
  window.clearTimeout(expiryTimer);
  const consent = getConsent();
  if (doNotTrack() || consent?.analytics !== true) {
    disableAnalytics();
    return;
  }
  if (loaded) enableAnalytics();
  else loadAnalytics();
  expiryTimer = window.setTimeout(synchronizeAnalytics,
    Math.min(MAX_TIMEOUT, Math.max(0, consent.expiresAt - Date.now())));
}

/** Connect optional analytics to shared consent without reloading the Atelier. */
export function initAnalytics(): void {
  if (initialized) return;
  initialized = true;
  analyticsWindow[DISABLE_KEY] = true;
  window.addEventListener("petart:consent-changed", synchronizeAnalytics);
  window.addEventListener("storage", (event) => {
    if (event.key === CONSENT_STORAGE_KEY || event.key === null) synchronizeAnalytics();
  });
  window.addEventListener("pageshow", synchronizeAnalytics);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) synchronizeAnalytics();
  });
  synchronizeAnalytics();
}

const trackedEnquiryKeys = new Set<string>();

/**
 * Records a server-confirmed enquiry once per submission.
 * No enquiry identifiers or customer details are sent to GA4.
 */
export function trackCompletedEnquiry(submissionKey: string): void {
  try {
    const consent = getConsent();

    if (
      !enabled ||
      !configured ||
      doNotTrack() ||
      consent?.analytics !== true ||
      consent.expiresAt <= Date.now() ||
      analyticsWindow[DISABLE_KEY] !== false ||
      typeof analyticsWindow.gtag !== "function" ||
      trackedEnquiryKeys.has(submissionKey)
    ) {
      return;
    }

    const marker = `portrait-atelier-lead-${submissionKey}`;

    try {
      if (sessionStorage.getItem(marker) === "1") return;
      sessionStorage.setItem(marker, "1");
    } catch {
      // Fall back to in-memory protection if storage is unavailable.
    }

    trackedEnquiryKeys.add(submissionKey);

    analyticsWindow.gtag("event", "generate_lead", {
      method: "portrait_atelier",
      page_language: document.documentElement.lang,
      send_to: MEASUREMENT_ID,
    });
  } catch {
    // Analytics must never interrupt a confirmed enquiry.
  }
}
