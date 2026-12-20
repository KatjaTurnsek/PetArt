/** Exclusive ownership of the shared browser consultation draft. */
const DRAFT_LOCK_NAME = "portrait-atelier-consultation-draft-v1";

export type DraftLockResult = "acquired" | "busy" | "unavailable";

/** Hold the lock for this document's lifetime, including pending storage work. */
export function acquireConsultationDraftLock(): Promise<DraftLockResult> {
  return new Promise((resolve) => {
    if (!navigator.locks || typeof navigator.locks.request !== "function") {
      resolve("unavailable");
      return;
    }

    void navigator.locks.request(
      DRAFT_LOCK_NAME,
      { mode: "exclusive", ifAvailable: true },
      (lock) => {
        if (!lock) {
          resolve("busy");
          return;
        }

        resolve("acquired");

        // The browser releases the lock when the document is destroyed.
        // Do not release it early while asynchronous storage writers may run.
        return new Promise<void>(() => {});
      },
    ).catch(() => resolve("unavailable"));
  });
}

/** Explain why editing is unavailable without restoring or modifying the draft. */
export function showDraftLockFeedback(result: Exclude<DraftLockResult, "acquired">): void {
  document.querySelectorAll<HTMLElement>("[data-atelier-initialising]")
    .forEach((element) => {
      element.hidden = true;
      element.inert = true;
      element.style.display = "none";
    });

  const feedback = document.querySelector<HTMLElement>("#atelier-startup-error");
  if (!feedback) return;

  const messages = {
    busy: {
      en: "Portrait Atelier is already open in another tab. Close that tab and refresh this page to continue your consultation.",
      sv: "Porträttateljén är redan öppen i en annan flik. Stäng den fliken och ladda om den här sidan för att fortsätta din konsultation.",
      sl: "Portretni atelje je že odprt v drugem zavihku. Zaprite ta zavihek in osvežite to stran, da nadaljujete posvet.",
    },
    unavailable: {
      en: "Portrait Atelier could not safely open your consultation. Please try again in an up-to-date browser.",
      sv: "Porträttateljén kunde inte öppna din konsultation på ett säkert sätt. Försök igen i en uppdaterad webbläsare.",
      sl: "Portretni atelje ni mogel varno odpreti vašega posveta. Poskusite znova v posodobljenem brskalniku.",
    },
  };

  function updateFeedback(): void {
    const language = document.documentElement.lang;
    const text = messages[result];
    if (feedback) feedback.textContent = language === "sv" ? text.sv : language === "sl" ? text.sl : text.en;
  }

  updateFeedback();
  feedback.hidden = false;
  document.addEventListener("atelier:language-changed", updateFeedback);
}
