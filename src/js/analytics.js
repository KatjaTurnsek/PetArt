/* Google Analytics 4 — Basic Consent Mode v2. */

(() => {
  "use strict";

  const GA_ID = "G-4BP4G6562F";
  const DISABLE_KEY = `ga-disable-${GA_ID}`;

  const doNotTrack =
    navigator.doNotTrack === "1" || window.doNotTrack === "1" || navigator.msDoNotTrack === "1";

  let initialized = false;

  // Disable analytics by default.
  window[DISABLE_KEY] = true;

  /**
   * Remove accessible Google Analytics cookies.
   */
  function removeAnalyticsCookies() {
    const hostname = window.location.hostname;

    document.cookie.split(";").forEach((cookie) => {
      const name = cookie.split("=")[0].trim();

      if (name === "_ga" || name.startsWith("_ga_")) {
        const expired = `${name}=; Max-Age=0; path=/`;

        document.cookie = expired;
        document.cookie = `${expired}; domain=${hostname}`;
        document.cookie = `${expired}; domain=.${hostname}`;

        if (hostname === "pet-art.net" || hostname.endsWith(".pet-art.net")) {
          document.cookie = `${expired}; domain=.pet-art.net`;
        }
      }
    });
  }

  /**
   * Load Google Analytics only after explicit consent.
   */
  function initializeAnalytics() {
    if (initialized || doNotTrack || !window.PetArtConsent?.hasAnalyticsConsent()) {
      return;
    }

    initialized = true;
    window[DISABLE_KEY] = false;

    window.dataLayer = window.dataLayer || [];

    window.gtag = function () {
      window.dataLayer.push(arguments);
    };

    window.gtag("consent", "default", {
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
      analytics_storage: "denied",
    });

    window.gtag("consent", "update", {
      analytics_storage: "granted",
    });

    window.gtag("js", new Date());

    // Attach website language and page identifiers to analytics events.
    window.gtag("config", GA_ID, {
      send_page_view: true,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      site_language: document.body.dataset.language || "en",
      site_page: document.body.dataset.page || "unknown",
    });

    const script = document.createElement("script");

    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA_ID)}`;

    document.head.appendChild(script);
  }

  /**
   * Disable analytics and remove existing cookies.
   */
  function disableAnalytics() {
    window[DISABLE_KEY] = true;

    removeAnalyticsCookies();

    if (!initialized) return;

    window.gtag = undefined;

    // Reload only when persistent consent can be verified.
    try {
      const stored = localStorage.getItem("petart-cookie-consent");
      const consent = stored ? JSON.parse(stored) : null;

      if (consent?.analytics === false) {
        window.location.reload();
      }
    } catch {
      // Keep analytics disabled without reloading.
    }
  }

  /**
   * Synchronise analytics with current consent preferences.
   */
  function synchronizeAnalytics() {
    if (!doNotTrack && window.PetArtConsent?.hasAnalyticsConsent()) {
      initializeAnalytics();
    } else {
      disableAnalytics();
    }
  }

  window.addEventListener("petart:consent-changed", synchronizeAnalytics);

  // Synchronise consent changes across browser tabs.
  window.addEventListener("storage", (event) => {
    if (event.key === "petart-cookie-consent" || event.key === null) {
      synchronizeAnalytics();
    }
  });

  synchronizeAnalytics();
})();
