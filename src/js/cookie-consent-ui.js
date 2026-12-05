/* Cookie consent interface for Pet Art with Heart. */

(() => {
  "use strict";

  const consent = window.PetArtConsent;
  const translations = window.PetArtCookieTranslations;

  const banner = document.getElementById("cookie-consent");

  if (!consent || !translations || !banner) return;

  const language = document.body.dataset.language || document.documentElement.lang || "en";

  const text = translations.getTranslations(language);

  const title = document.getElementById("cookie-consent-title");
  const description = document.getElementById("cookie-consent-description");
  const privacy = document.getElementById("cookie-consent-privacy");
  const accept = document.getElementById("cookie-consent-accept");
  const decline = document.getElementById("cookie-consent-decline");

  const settings = document.querySelectorAll("[data-cookie-settings]");

  // Populate translated content.
  title.textContent = text.title;
  description.textContent = text.description;

  privacy.textContent = text.privacyPolicy;
  privacy.href = text.privacyUrl;

  accept.textContent = text.accept;
  decline.textContent = text.decline;

  /**
   * Show the consent section.
   */
  function showConsent() {
    banner.hidden = false;
  }

  /**
   * Hide the consent section.
   */
  function hideConsent() {
    banner.hidden = true;
  }

  /**
   * Save the visitor's preference.
   * @param {boolean} analytics
   */
  /**
   * Save the visitor's preference without changing scroll position.
   * @param {boolean} analytics
   */
  function saveConsent(analytics) {
    try {
      consent.setConsent(analytics);
      hideConsent();

      settings[0]?.focus({ preventScroll: true });
    } catch (error) {
      console.warn("Unable to save cookie preferences.", error);
    }
  }

  // Consent actions.
  accept.addEventListener("click", () => saveConsent(true));
  decline.addEventListener("click", () => saveConsent(false));

  // Permanent footer settings controls.
  settings.forEach((element) => {
    element.textContent = text.settings;

    element.addEventListener("click", () => {
      showConsent();
      accept.focus({ preventScroll: true });
    });
  });

  // Synchronise preferences across browser tabs.
  window.addEventListener("storage", (event) => {
    if (event.key === "petart-cookie-consent" || event.key === null) {
      if (consent.getConsent()) {
        hideConsent();
      } else {
        showConsent();
      }
    }
  });

  // Show consent options to visitors without a valid preference.
  if (!consent.getConsent()) {
    showConsent();
  }
})();
