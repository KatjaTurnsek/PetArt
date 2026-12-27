/* Shared navigation, copyright, contact links and tracking. */
(() => {
  "use strict";

  // Copyright year
  const currentYear = String(new Date().getFullYear());

  document.querySelectorAll(".copyright").forEach((element) => {
    element.textContent = element.textContent.replace(
      /(©\s*)\d{4}/,
      (_, prefix) => prefix + currentYear
    );
  });

  // Language and analytics
  const language = document.body.dataset.language || "en";
  const sv = language === "sv";
  const translate = (en, se, sl) => (language === "sl" ? sl : sv ? se : en);

  const track = (name, parameters = {}) => {
    if (window.PetArtConsent?.hasAnalyticsConsent() && typeof window.gtag === "function") {
      window.gtag("event", name, parameters);
    }
  };

  // Desktop portrait disclosure. Keep native details keyboard behaviour.
  const portraitNav = document.querySelector(".desktop-nav .portrait-nav");

  if (portraitNav) {
    const summary = portraitNav.querySelector("summary");

    document.addEventListener("pointerdown", (event) => {
      if (portraitNav.open && !portraitNav.contains(event.target)) {
        portraitNav.open = false;
      }
    });

    portraitNav.addEventListener("focusout", (event) => {
      if (portraitNav.open && !portraitNav.contains(event.relatedTarget)) {
        portraitNav.open = false;
      }
    });

    portraitNav.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && portraitNav.open) {
        event.preventDefault();
        event.stopPropagation();
        portraitNav.open = false;
        summary?.focus();
      }
    });

    window.matchMedia("(min-width: 1024px)").addEventListener("change", (event) => {
      if (!event.matches) portraitNav.open = false;
    });
  }

  // Mobile navigation
  const menu = document.getElementById("mobile-menu");
  const menuToggle = document.querySelector(".menu-toggle");

  if (menu && menuToggle && typeof menu.showModal === "function") {
    const closeMenu = menu.querySelector(".close-menu");

    const close = () => {
      menu.close();
      menuToggle.setAttribute("aria-expanded", "false");
    };

    menu.setAttribute("autofocus", "");

    menuToggle.addEventListener("click", () => {
      menu.showModal();
      const menuBody = menu.querySelector(".mobile-menu-body");
      if (menuBody) menuBody.scrollTop = 0;
      menuToggle.setAttribute("aria-expanded", "true");
    });

    closeMenu.addEventListener("click", close);

    menu.addEventListener("close", () => {
      menuToggle.setAttribute("aria-expanded", "false");
      menuToggle.focus({ preventScroll: true });
    });

    menu.querySelectorAll("a").forEach((a) => {
      a.addEventListener("click", close);
    });

    window.matchMedia("(min-width: 1024px)").addEventListener("change", (event) => {
      if (event.matches && menu.open) close();
    });
  }

  // SMS link
  const sms = document.getElementById("smsLink");

  if (sms) {
    const body = translate(
      "Hi Katja, I would like to discuss a pet portrait.",
      "Hej Katja, jag vill gärna diskutera ett djurporträtt.",
      "Pozdravljena, Katja, zanima me portret mojega ljubljenčka."
    );

    const separator = /iPad|iPhone|iPod/.test(navigator.userAgent) ? "&" : "?";

    sms.href = "sms:+46730785744" + separator + "body=" + encodeURIComponent(body);
  }

  // Contact tracking
  document
    .querySelectorAll('a[href^="mailto:"], a[href^="sms:"], a[href^="https://wa.me/"]')
    .forEach((a) => {
      a.addEventListener("click", () => {
        const channel = a.href.startsWith("mailto:")
          ? "email"
          : a.href.startsWith("sms:")
            ? "sms"
            : "whatsapp";

        track("contact_click", {
          contact_channel: channel,
          page_language: language,
        });
      });
    });

  document
    .querySelectorAll(
      'a[href*="contact-pet-portrait-artist"], a[href*="kontakta-djurportratt-konstnar"], a[href*="/si/kontakt.html"]'
    )
    .forEach((a) => {
      a.addEventListener("click", () => {
        track("enquiry_click", { page_language: language });
      });
    });

  // Measure commercial navigation without collecting reference photos or contact details.
  const categoryByPath = new Map([
    ["/html/custom-dog-portraits.html", "dog"],
    ["/se/hundportratt-i-olja.html", "dog"],
    ["/si/oljni-portreti-psov.html", "dog"],
    ["/html/custom-cat-portraits.html", "cat"],
    ["/se/kattportratt-i-olja.html", "cat"],
    ["/si/oljni-portreti-mack.html", "cat"],
    ["/html/custom-horse-portraits.html", "horse"],
    ["/se/hastportratt-i-olja.html", "horse"],
    ["/si/oljni-portreti-konj.html", "horse"],
    ["/html/multiple-pet-portraits.html", "multiple_pet"],
    ["/se/flera-djur-i-samma-portratt.html", "multiple_pet"],
    ["/si/portreti-vec-zivali.html", "multiple_pet"],
  ]);

  document.querySelectorAll("a[href]").forEach((anchor) => {
    const category = anchor.origin === window.location.origin
      ? categoryByPath.get(anchor.pathname)
      : undefined;

    if (category) {
      anchor.addEventListener("click", () => {
        track("portrait_category_click", {
          portrait_category: category,
          page_language: language,
        });
      });
    }

    if (anchor.hostname === "pet-art.net" && anchor.pathname === "/portrait-atelier/") {
      anchor.addEventListener("click", () => {
        track("portrait_atelier_click", { page_language: language });
      });
    }
  });
})();
