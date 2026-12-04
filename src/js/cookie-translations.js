/* Cookie consent translations — English, Swedish and Slovenian. */

(() => {
  "use strict";

  const translations = {
    en: {
      title: "Cookie preferences",
      description:
        "I use optional analytics cookies to understand how visitors use my website and improve their experience.",
      accept: "Accept",
      decline: "Decline",
      settings: "Cookie settings",
      privacyPolicy: "Privacy & cookie policy",
      privacyUrl: "/html/terms-privacy.html",
    },

    sv: {
      title: "Cookieinställningar",
      description:
        "Jag använder valfria analyscookies för att förstå hur besökare använder min webbplats och förbättra besöksupplevelsen.",
      accept: "Godkänn",
      decline: "Avböj",
      settings: "Cookieinställningar",
      privacyPolicy: "Integritets- och cookiepolicy",
      privacyUrl: "/se/villkor.html",
    },

    sl: {
      title: "Nastavitve piškotkov",
      description:
        "Uporabljam neobvezne analitične piškotke za boljše razumevanje uporabe spletne strani in izboljšanje uporabniške izkušnje.",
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
