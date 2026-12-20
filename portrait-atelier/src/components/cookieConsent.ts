import {
  CONSENT_STORAGE_KEY,
  getConsent,
  setConsent,
} from "../app/cookieConsent";
import { cookieTranslations } from "../i18n/cookieTranslations";
import "../styles/cookie-consent.css";

/** Initialise the inline footer preferences independently of consultation state. */
export function initCookieConsent(): void {
  const root = document.querySelector<HTMLElement>("#atelier-consent");
  const panel = document.querySelector<HTMLElement>("#cookie-consent");
  const settings = document.querySelector<HTMLButtonElement>(
    "#cookie-settings",
  );
  const title = document.querySelector<HTMLElement>("#cookie-consent-title");
  const description = document.querySelector<HTMLElement>(
    "#cookie-consent-description",
  );
  const privacy = document.querySelector<HTMLAnchorElement>(
    "#cookie-consent-privacy",
  );
  const accept = document.querySelector<HTMLButtonElement>(
    "#cookie-consent-accept",
  );
  const decline = document.querySelector<HTMLButtonElement>(
    "#cookie-consent-decline",
  );
  if (
    !root || !panel || !settings || !title || !description || !privacy ||
    !accept || !decline
  ) return;

  const translate = (): void => {
    const language = document.documentElement.lang;
    const text =
      cookieTranslations[
        language === "sv" || language === "sl"
          ? language
          : "en"
      ];
    settings.textContent = text.settings;
    title.textContent = text.title;
    description.textContent = text.description;
    privacy.textContent = text.privacyPolicy;
    privacy.href = `https://pet-art.net${text.privacyUrl}`;
    accept.textContent = text.accept;
    decline.textContent = text.decline;
  };

  const showPanel = (open: boolean): void => {
    if (!open && panel.contains(document.activeElement)) settings.focus();
    panel.hidden = !open;
    settings.setAttribute("aria-expanded", String(open));
  };

  const save = (analytics: boolean): void => {
    setConsent(analytics);
    showPanel(false);
    settings.focus();
  };

  settings.addEventListener("click", () => {
    const open = panel.hidden;
    showPanel(Boolean(open));
    if (open) decline.focus();
  });
  accept.addEventListener("click", () => save(true));
  decline.addEventListener("click", () => save(false));
  document.addEventListener("atelier:language-changed", translate);
  window.addEventListener("storage", (event) => {
    if (event.key === CONSENT_STORAGE_KEY || event.key === null) {
      showPanel(!getConsent());
    }
  });
  translate();
  showPanel(!getConsent());
  root.hidden = false;
}
