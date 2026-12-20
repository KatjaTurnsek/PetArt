/** Local draft activity metadata; no analytics or personal content is recorded. */
export const DRAFT_ACTIVITY_KEY = "portrait-atelier-draft-activity-v1";
const WRITE_INTERVAL_MS = 60_000;

/** Record an interaction, limiting storage writes during continuous editing. */
function recordDraftActivity(): void {
  try {
    const now = Date.now();
    const previous = Number(localStorage.getItem(DRAFT_ACTIVITY_KEY));

    if (previous > 0 && previous <= now && now - previous < WRITE_INTERVAL_MS) {
      return;
    }

    localStorage.setItem(DRAFT_ACTIVITY_KEY, String(now));
  } catch {
    // Optional metadata must not prevent consultation editing.
  }
}

/** Observe trusted interactions only, not automatic restore or render events. */
export function initDraftActivityTracking(isCompleted: () => boolean): void {
  function handleInteraction(event: Event): void {
    if (!event.isTrusted || isCompleted() || !(event.target instanceof Element)) return;

    const target = event.target;
    const editingScreen = target.closest(
      "#photo-screen, #canvas-screen, #background-screen, #frame-screen, #room-screen, #summary-screen",
    );
    const startsOrNavigates = target.closest(
      '[data-choice], .atelier-progress-step:not([data-step="1"]), .atelier-menu-step:not([data-menu-step="1"])',
    );

    if (event.type === "click" && startsOrNavigates) {
      recordDraftActivity();
      return;
    }

    if (!editingScreen) return;

    if (
      (event.type === "click" && target.closest('button, input, select, textarea, label, [role="button"]')) ||
      ((event.type === "input" || event.type === "change") && target.closest("input, select, textarea")) ||
      (event.type === "pointerup" && target.closest("canvas, #background-live-preview, #room-preview")) ||
      event.type === "drop"
    ) {
      recordDraftActivity();
    }
  }

  // Capture before navigation or editing handlers change the visible screen.
  for (const type of ["click", "input", "change", "pointerup", "drop"]) {
    document.addEventListener(type, handleInteraction, true);
  }
}
