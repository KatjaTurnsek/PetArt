import { t, translateProgress } from "../i18n";

const TOTAL_STAGES = 7;

function setMenuOpen(open: boolean): void {
  const toggle = document.querySelector<HTMLButtonElement>("#atelier-menu-toggle");
  const menu = document.querySelector<HTMLOListElement>("#atelier-stage-menu");
  if (!toggle || !menu) return;
  toggle.setAttribute("aria-expanded", String(open));
  toggle.setAttribute("aria-label", t(open ? "hideMenu" : "showMenu"));
  menu.hidden = !open;
}

/** Keep the mobile menu aligned with the existing navigation guards. */
export function updateStageMenu(step: number, canNavigate: (target: number) => boolean, closeMenu = true): void {
  translateProgress(step);
  document.querySelectorAll<HTMLButtonElement>("[data-menu-step]").forEach((button) => {
    const target = Number(button.dataset.menuStep);
    const available = canNavigate(target);
    button.disabled = !available;
    button.classList.toggle("is-next", available && target === step + 1);
    if (target === step) button.setAttribute("aria-current", "step");
    else button.removeAttribute("aria-current");
  });
  if (closeMenu) setMenuOpen(false);
}

/** Expand/collapse the mobile stage list; reuse the original step handlers. */
export function initStageMenu(): void {
  const toggle = document.querySelector<HTMLButtonElement>("#atelier-menu-toggle");
  const menu = document.querySelector<HTMLOListElement>("#atelier-stage-menu");
  if (!toggle || !menu) return;
  toggle.addEventListener("click", () => setMenuOpen(toggle.getAttribute("aria-expanded") !== "true"));
  menu.querySelectorAll<HTMLButtonElement>("[data-menu-step]").forEach((button) => {
    button.addEventListener("click", () => {
      const target = Number(button.dataset.menuStep);
      if (!Number.isInteger(target) || target < 1 || target > TOTAL_STAGES) return;
      setMenuOpen(false);
      toggle.focus();
      document.querySelector<HTMLButtonElement>(`.atelier-progress-step[data-step="${target}"]`)?.click();
    });
  });
  document.querySelector(".atelier-progress")?.addEventListener("keydown", (event) => {
    if (event instanceof KeyboardEvent && event.key === "Escape" && !menu.hidden) {
      setMenuOpen(false);
      toggle.focus();
    }
  });
  window.matchMedia("(min-width: 900px)").addEventListener("change", (event) => {
    if (event.matches) setMenuOpen(false);
  });
}
