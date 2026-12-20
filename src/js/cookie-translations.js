/* Cookie consent translations — English, Swedish and Slovenian. */

(() => {
  "use strict";

  const translations = {
    en: {
      title: "Cookie preferences",
      description:
        "Optional analytics cookies help me understand and improve your experience.",
      accept: "Accept",
      decline: "Decline",
      settings: "Cookie settings",
      privacyPolicy: "Privacy & cookie policy",
      privacyUrl: "/html/terms-privacy.html",
    },

    sv: {
      title: "Cookieinställningar",
      description:
        "Valfria analyscookies hjälper mig att förstå och förbättra din upplevelse.",
      accept: "Godkänn",
      decline: "Avböj",
      settings: "Cookieinställningar",
      privacyPolicy: "Integritets- och cookiepolicy",
      privacyUrl: "/se/villkor.html",
    },

    sl: {
      title: "Nastavitve piškotkov",
      description:
        "Neobvezni analitični piškotki mi pomagajo razumeti in izboljšati vašo izkušnjo.",
      accept: "Sprejmi",
      decline: "Zavrni",
      settings: "Nastavitve piškotkov",
      privacyPolicy: "Politika zasebnosti in piškotkov",
      privacyUrl: "/si/pogoji-poslovanja.html",
    },
  };

  /**
   * Retrieve cookie consent translations.
   * @param {string} language
   * @returns {Object}
   */
  function getTranslations(language = "en") {
    return translations[language] || translations.en;
  }

  window.PetArtCookieTranslations = Object.freeze({
    getTranslations,
  });
})();
