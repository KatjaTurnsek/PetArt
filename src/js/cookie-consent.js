/* Shared cookie consent preferences for Pet Art with Heart. */

(() => {
  "use strict";

  const STORAGE_KEY = "petart-cookie-consent";
  const CONSENT_VERSION = 1;
  const CONSENT_DURATION = 180 * 24 * 60 * 60 * 1000;

  let temporaryConsent = null;

  /**
   * Check whether a stored consent preference is valid.
   * @param {Object|null} consent
   * @returns {boolean}
   */
  function isValidConsent(consent) {
    return (
      consent !== null &&
      typeof consent === "object" &&
      consent.version === CONSENT_VERSION &&
      typeof consent.analytics === "boolean" &&
      Number.isFinite(consent.expiresAt) &&
      consent.expiresAt > Date.now()
    );
  }

  /**
   * Retrieve the visitor's valid consent preferences.
   * @returns {Object|null}
   */
  function getConsent() {
    if (isValidConsent(temporaryConsent)) {
      return temporaryConsent;
    }

    try {
      const stored = localStorage.getItem(STORAGE_KEY);

      if (!stored) return null;

      const consent = JSON.parse(stored);

      if (!isValidConsent(consent)) {
        localStorage.removeItem(STORAGE_KEY);
        return null;
      }

      return consent;
    } catch {
      return null;
    }
  }

  /**
   * Check whether the visitor has accepted analytics.
   * @returns {boolean}
   */
  function hasAnalyticsConsent() {
    return getConsent()?.analytics === true;
  }

  /**
   * Save and announce updated consent preferences.
   * @param {boolean} analytics
   * @returns {Object}
   */
  function setConsent(analytics) {
    if (typeof analytics !== "boolean") {
      throw new TypeError("Analytics consent must be a boolean.");
    }

    const consent = {
      version: CONSENT_VERSION,
      analytics,
      updatedAt: Date.now(),
      expiresAt: Date.now() + CONSENT_DURATION,
    };

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(consent));
      temporaryConsent = null;
    } catch {
      // Keep analytics disabled when preferences cannot be stored.
      consent.analytics = false;
      temporaryConsent = consent;

      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        // Browser storage is unavailable.
      }
    }

    window.dispatchEvent(
      new CustomEvent("petart:consent-changed", {
        detail: consent,
      })
    );

    return consent;
  }

  window.PetArtConsent = Object.freeze({
    getConsent,
    hasAnalyticsConsent,
    setConsent,
  });
})();
