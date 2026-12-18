import { en } from "./en";
import { sv } from "./sv";
import { sl } from "./sl";

const messages = { en, sv, sl };
export type Language = keyof typeof messages;
export type TranslationKey = keyof typeof en;
const STORAGE_KEY = "atelier-language";
let language: Language = "en";
const destinations = {
  en: { home: "/", contact: "/html/contact-pet-portrait-artist.html" },
  sv: { home: "/se/", contact: "/se/kontakta-djurportratt-konstnar.html" },
  sl: { home: "/si/", contact: "/si/kontakt.html" },
};

function isLanguage(value: string | null): value is Language {
  return value === "en" || value === "sv" || value === "sl";
}

/** Retrieve a message in the current language. */
export function t(key: TranslationKey): string {
  return messages[language][key];
}

/** Update progress text without altering navigation state. */
export function translateProgress(step: number): void {
  const status = document.querySelector("#atelier-progress-status");
  const label = document.querySelector("#atelier-current-label");
  const key = `stage${step}` as TranslationKey;
  if (status) status.textContent = t("step").replace("{step}", String(step));
  if (label) label.textContent = t(key) ?? t("stage1");
  const toggle = document.querySelector("#atelier-menu-toggle");
  toggle?.setAttribute("aria-label", t(toggle.getAttribute("aria-expanded") === "true" ? "hideMenu" : "showMenu"));
}

/** Apply translations without replacing interactive elements or application state. */
export function setLanguage(next: Language): void {
  language = next;
  document.documentElement.lang = next;
  const attributes = { "data-i18n": null, "data-i18n-label": "aria-label", "data-i18n-alt": "alt", "data-i18n-placeholder": "placeholder" } as const;
  for (const [marker, attribute] of Object.entries(attributes)) {
    document.querySelectorAll<HTMLElement>(`[${marker}]`).forEach((element) => {
      const key = element.getAttribute(marker) as TranslationKey;
      if (!Object.hasOwn(en, key)) return;
      if (attribute) element.setAttribute(attribute, t(key));
      else element.textContent = t(key);
    });
  }
  document.querySelectorAll<HTMLAnchorElement>("[data-site-link]").forEach((link) => {
    const path = link.dataset.siteLink === "contact" ? destinations[next].contact : destinations[next].home;
    link.href = `https://pet-art.net${path}`;
  });
  document.querySelectorAll<HTMLButtonElement>("[data-language]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.language === next));
  });
  document.querySelector('meta[name="description"]')?.setAttribute("content", t("description"));
  const current = Number(document.querySelector<HTMLElement>('.atelier-progress-step[aria-current="step"]')?.dataset.step ?? 1);
  translateProgress(current);
  try { localStorage.setItem(STORAGE_KEY, next); } catch { /* Optional persistence may be blocked by browser settings. */ }
  const url = new URL(window.location.href);
  url.searchParams.set("lang", next);
  window.history.replaceState(window.history.state, "", url);
  document.dispatchEvent(new CustomEvent("atelier:language-changed", { detail: { language: next } }));
}

/** Initialise the selector, preferring explicit website language over stored preference. */
export function initLanguage(): void {
  const requested = new URLSearchParams(location.search).get("lang");
  let saved: string | null = null;
  try { saved = localStorage.getItem(STORAGE_KEY); } catch { /* Storage is optional. */ }
  document.querySelectorAll<HTMLButtonElement>("[data-language]").forEach((button) => {
    button.addEventListener("click", () => {
      const next = button.dataset.language ?? null;
      if (isLanguage(next)) setLanguage(next);
    });
  });
  setLanguage(isLanguage(requested) ? requested : isLanguage(saved) ? saved : "en");
}
