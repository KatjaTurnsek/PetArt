import "../styles/discard-dialog.css";
import { DRAFT_ACTIVITY_KEY } from "./consultationDraftActivity";
import { clearStoredConsultationDraft } from "./consultationDraftStorage";
import { isEnquiryDraftProtected } from "./enquiryRecoveryStorage";

const DRAFT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const DISCARD_REQUEST_KEY = "portrait-atelier-discard-request-v1";

const messages = {
  en: {
    label: "Discard consultation",
    title: "Discard consultation?",
    keep: "Keep consultation",
    confirm: "Your saved photographs and portrait choices will be removed from this browser. This cannot be undone.",
    protected: "This consultation has an unfinished enquiry. Please resume or cancel it on the review screen before discarding the consultation. If recovery is no longer available, contact the artist.",
    busy: "Please finish the current operation before discarding your consultation.",
    error: "Your consultation could not be cleared. Please try again.",
  },
  sv: {
    label: "Radera konsultation",
    title: "Radera konsultation?",
    keep: "Behåll konsultationen",
    confirm: "Dina sparade foton och porträttval tas bort från den här webbläsaren. Detta kan inte ångras.",
    protected: "Konsultationen har en oavslutad förfrågan. Återuppta eller avbryt den på översiktssidan innan du raderar konsultationen. Kontakta konstnären om förfrågan inte längre kan återställas.",
    busy: "Slutför den pågående åtgärden innan du raderar konsultationen.",
    error: "Konsultationen kunde inte raderas. Försök igen.",
  },
  sl: {
    label: "Izbriši posvet",
    title: "Izbrišem posvet?",
    keep: "Obdrži posvet",
    confirm: "Shranjene fotografije in izbire portreta bodo odstranjene iz tega brskalnika. Tega ni mogoče razveljaviti.",
    protected: "Posvet ima nedokončano povpraševanje. Pred izbrisom posveta ga nadaljujte ali prekličite na strani s pregledom. Če obnovitev ni več mogoča, se obrnite na umetnico.",
    busy: "Pred izbrisom posveta dokončajte trenutno opravilo.",
    error: "Posveta ni bilo mogoče izbrisati. Poskusite znova.",
  },
};

function getMessages(): typeof messages.en {
  const language = document.documentElement.lang;
  return language === "sv" ? messages.sv : language === "sl" ? messages.sl : messages.en;
}

/** Run only with exclusive draft ownership, before restoring any screen. */
export async function prepareConsultationDraft(): Promise<void> {
  const discardRequested = sessionStorage.getItem(DISCARD_REQUEST_KEY) === "1";
  let lastActivity: number;
  try {
    lastActivity = Number(localStorage.getItem(DRAFT_ACTIVITY_KEY));
  } catch (error: unknown) {
    // If metadata cannot be read, do not automatically delete anything.
    if (discardRequested) throw error;
    return;
  }
  const expired = Number.isSafeInteger(lastActivity) && lastActivity > 0 &&
    Date.now() - lastActivity >= DRAFT_RETENTION_MS;

  if (!discardRequested && !expired) return;

  if (isEnquiryDraftProtected()) {
    if (discardRequested) {
      sessionStorage.removeItem(DISCARD_REQUEST_KEY);
      window.alert(getMessages().protected);
    }
    return;
  }

  // Cleanup before screen initialization avoids races with preview/storage writers.
  await clearStoredConsultationDraft();
  sessionStorage.removeItem(DISCARD_REQUEST_KEY);
}

/** Request a fresh startup so the current document and its writers are destroyed. */
export function initDraftDiscard(isBusy: () => boolean): void {
  const actions = document.querySelector<HTMLElement>("#atelier-draft-actions");
  const button = document.querySelector<HTMLButtonElement>("#atelier-discard-draft");
  const dialog = document.querySelector<HTMLDialogElement>("#atelier-discard-dialog");
  const title = document.querySelector<HTMLElement>("#atelier-discard-title");
  const description = document.querySelector<HTMLElement>("#atelier-discard-description");
  const keep = dialog?.querySelector<HTMLButtonElement>('button[value="cancel"]');
  const discard = dialog?.querySelector<HTMLButtonElement>('button[value="discard"]');
  if (!actions || !button || !dialog || !title || !description || !keep || !discard) return;

  function updateLabel(): void {
    const text = getMessages();
    if (button) button.textContent = text.label;
    if (title) title.textContent = text.title;
    if (description) description.textContent = text.confirm;
    if (keep) keep.textContent = text.keep;
    if (discard) discard.textContent = text.label;
  }

  updateLabel();
  actions.hidden = false;
  document.addEventListener("atelier:language-changed", updateLabel);

  function canDiscard(): boolean {
    const text = getMessages();
    // The form is read-only throughout preparation, submission and cancellation.
    const enquiryName = document.querySelector<HTMLInputElement>("#enquiry-name");
    try {
      if (isEnquiryDraftProtected()) {
        window.alert(text.protected);
        return false;
      }
      if (isBusy() || enquiryName?.readOnly) {
        window.alert(text.busy);
        return false;
      }
      return true;
    } catch (error: unknown) {
      console.error("Could not check Atelier draft protection", error);
      window.alert(text.error);
      return false;
    }
  }

  button.addEventListener("click", () => {
    if (!canDiscard() || dialog.open) return;
    dialog.returnValue = "cancel";
    dialog.showModal();
    keep.focus();
  });

  dialog.addEventListener("close", () => {
    button.focus();
    if (dialog.returnValue !== "discard" || !canDiscard()) return;
    const text = getMessages();
    try {

      sessionStorage.setItem(DISCARD_REQUEST_KEY, "1");
      button.disabled = true;
      const main = document.querySelector<HTMLElement>("#atelier-main");
      if (main) main.inert = true;
      window.location.reload();
    } catch (error: unknown) {
      console.error("Could not request Atelier draft cleanup", error);
      window.alert(text.error);
    }
  });
}
