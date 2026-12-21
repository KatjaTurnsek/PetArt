import { preparePhoto, PhotoPreparationError } from "../app/preparePhoto";
import { t, type TranslationKey } from "../i18n";
import { initAtelierIcons } from "../components/atelierIcons";
import {
  getPetCutoutStatus,
  type PetCutoutStatus,
  preloadPetCutouts,
} from "../app/multiPetPreview";
import { atelierState, createPortraitSubject } from "../app/atelierState";
import type { PortraitSubject } from "../app/atelierState";
import {
  deletePhoto,
  loadPhoto,
  loadPortraitSubjects,
  savePhoto,
  savePortraitSubjects,
} from "../app/photoStorage";

const MAX_FILE_SIZE = 15 * 1024 * 1024;
const MAX_PETS = 3;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const EXAMPLE_STORAGE_KEY = "atelier-example-photos-v1";
const EXAMPLE_FILENAMES = new Set([
  "atelier-example-dog.webp",
  "atelier-example-cat.webp",
]);

/** Identifies a demonstration session for the future enquiry flow. */
export function isUsingExamplePhotos(): boolean {
  try {
    return (
      localStorage.getItem(EXAMPLE_STORAGE_KEY) === "true" &&
      atelierState.portrait.subjects.length > 0 &&
      atelierState.portrait.subjects.every((subject) =>
        EXAMPLE_FILENAMES.has(subject.photo.name)
      )
    );
  } catch {
    return false;
  }
}

type UploadMode = "one" | "several";

/**
 * Step 2 — One pet or several pets.
 * Existing single-pet screens continue to use portrait.photo.
 * Later, the composition editor will use portrait.subjects.
 */
export function initPhotoUpload(): void {
  const photoInput = document.querySelector<HTMLInputElement>("#pet-photo");
  const uploadLabel = document.querySelector<HTMLElement>(
    ".photo-upload-label",
  );
  const uploadTitle = document.querySelector<HTMLElement>(
    "#photo-upload-title",
  );
  const uploadDescription = document.querySelector<HTMLElement>(
    "#photo-upload-description",
  );
  const list = document.querySelector<HTMLElement>("#pet-photo-list");
  const feedback = document.querySelector<HTMLElement>("#upload-feedback");
  const assistance = document.querySelector<HTMLElement>(
    "#photo-assistance-note",
  );
  const modeButtons = document.querySelectorAll<HTMLButtonElement>(
    "[data-pet-count]",
  );
  const exampleButton = document.querySelector<HTMLButtonElement>(
    "#use-example",
  );

  if (
    !photoInput ||
    !uploadLabel ||
    !uploadTitle ||
    !uploadDescription ||
    !list ||
    !feedback ||
    !assistance ||
    !exampleButton ||
    modeButtons.length !== 2
  ) {
    throw new Error("Photograph upload elements not found");
  }

  const elements = {
    photoInput,
    uploadLabel,
    uploadTitle,
    uploadDescription,
    list,
    feedback,
    assistance,
  };

  let mode: UploadMode = "one";
  let hasLocalEdits = false;
  const previewUrls = new Map<File, string>();
  let saveQueue: Promise<void> = Promise.resolve();
  let exampleLoadVersion = 0;
  let exampleFilesPromise: Promise<{ dog: File; cat: File }> | null = null;

  // The example prompt and button belong together in the existing markup.
  const exampleChoice = exampleButton.closest<HTMLElement>(
    ".photo-alternative",
  );
  if (!exampleChoice) {
    throw new Error("Example photograph choice container not found");
  }

  /** Keep example status separate from customer-uploaded photographs. */
  function setExampleMode(active: boolean): void {
    try {
      if (active) localStorage.setItem(EXAMPLE_STORAGE_KEY, "true");
      else localStorage.removeItem(EXAMPLE_STORAGE_KEY);
    } catch {
      // Optional browser storage; filenames still identify the example assets.
    }
  }

  // Photo credits are displayed only when the built-in photographs are used.
  const credits = document.createElement("p");
  credits.className = "example-photo-credits";
  credits.hidden = true;
  credits.append("Example photos: dog by ");
  const dogCredit = document.createElement("a");
  dogCredit.href =
    "https://unsplash.com/photos/a-small-dog-wearing-a-green-bandana-_hoAqzp39tk";
  dogCredit.textContent = "Karsten Winegeart";
  dogCredit.target = "_blank";
  dogCredit.rel = "noopener noreferrer";
  credits.append(dogCredit, " and cat by ");
  const catCredit = document.createElement("a");
  catCredit.href =
    "https://unsplash.com/photos/orange-and-white-tabby-cat-ng9yenZfeuI";
  catCredit.textContent = "Kabo";
  catCredit.target = "_blank";
  catCredit.rel = "noopener noreferrer";
  credits.append(catCredit, ", and scenery by ");
  const sceneryCredit = document.createElement("a");
  sceneryCredit.href =
    "https://unsplash.com/photos/field-of-green-trees--F5ik109zfU";
  sceneryCredit.textContent = "Madeleine Wilson";
  sceneryCredit.target = "_blank";
  sceneryCredit.rel = "noopener noreferrer";
  credits.append(sceneryCredit, " on Unsplash. For demonstration only.");
  // Keep attribution visible even while the Try an example choice is hidden.
  exampleChoice.insertAdjacentElement("afterend", credits);

  /** Add progress feedback inside the photo preview, not as a separate panel. */
  function createPreparationBadge(subjectId: string): HTMLElement {
    const badge = document.createElement("span");
    badge.className = "photo-preparation-badge";
    badge.dataset.subjectId = subjectId;
    badge.setAttribute("role", "status");
    badge.setAttribute("aria-live", "polite");
    return badge;
  }

  function updatePreparationBadges(): void {
    const subjects = atelierState.portrait.subjects;
    const labels: Record<PetCutoutStatus, string> = {
      idle: t("photoIdle"),
      preparing: t("photoPreparing"),
      ready: t("photoReady"),
      error: t("photoError"),
    };
    for (
      const badge of Array.from(
        document.querySelectorAll<HTMLElement>(".photo-preparation-badge"),
      )
    ) {
      const subject = subjects.find((item) =>
        item.id === badge.dataset.subjectId
      );
      if (!subject) continue;
      const state = getPetCutoutStatus(subject);
      badge.dataset.status = state;
      if (badge.textContent !== labels[state]) {
        badge.textContent = labels[state];
      }
    }
  }

  // Keep the add control available while existing pets are being prepared.
  document.addEventListener("atelier:cutout-status", updatePreparationBadges);

  /** Release thumbnails only when their photographs are no longer in use. */
  function releaseUnusedPreviewUrls(subjects: PortraitSubject[]): void {
    const activeFiles = new Set(subjects.map((subject) => subject.photo));

    for (const [file, url] of previewUrls) {
      if (!activeFiles.has(file)) {
        URL.revokeObjectURL(url);
        previewUrls.delete(file);
      }
    }
  }

  /** Reuse the same URL while a photograph remains in the consultation. */
  function getPreviewUrl(file: File): string {
    const existing = previewUrls.get(file);
    if (existing) return existing;

    const url = URL.createObjectURL(file);
    previewUrls.set(file, url);
    return url;
  }

  function synchroniseLegacyPhoto(): void {
    const subjects = atelierState.portrait.subjects;
    atelierState.portrait.photo = subjects[0]?.photo ?? null;
    atelierState.portrait.numberOfPets = subjects.length || null;
  }

  /** Serialise writes so a quick sequence of edits cannot restore old data. */
  function persist(): void {
    const snapshot = [...atelierState.portrait.subjects];
    const firstPhoto = snapshot[0]?.photo ?? null;

    saveQueue = saveQueue
      .catch(() => {
        // A previous write failed; still attempt the latest one.
      })
      .then(async () => {
        await savePortraitSubjects(snapshot);
        if (firstPhoto) {
          await savePhoto(firstPhoto);
        } else {
          await deletePhoto();
        }
      })
      .catch(() => {
        announce("photoSaveError");
      });
  }

  let lastFeedback: { key: TranslationKey; count?: number } | null = null;
  function announce(key: TranslationKey | "", count?: number): void {
    lastFeedback = key ? { key, count } : null;

    const petCountFeedback = document.querySelector<HTMLElement>(
      "#pet-count-feedback",
    );

    const message = key ? t(key).replace("{count}", String(count ?? "")) : "";

    const isPetCountMessage = key === "photoRemoveExtra";

    if (petCountFeedback) {
      petCountFeedback.textContent = isPetCountMessage ? message : "";
    }

    elements.feedback.textContent = isPetCountMessage ? "" : message;
  }

  function makeButton(
    text: string,
    className: string,
    action: () => void,
  ): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = text;
    button.addEventListener("click", action);
    return button;
  }

  /** Render cards with DOM elements, not HTML strings. */
  function renderSubjects(subjects: PortraitSubject[]): void {
    elements.list.replaceChildren();
    releaseUnusedPreviewUrls(subjects);

    for (let index = 0; index < subjects.length; index++) {
      const subject = subjects[index];
      const card = document.createElement("article");
      card.className = "pet-photo-card";

      const image = document.createElement("img");
      image.src = getPreviewUrl(subject.photo);
      image.alt = subject.name
        ? t("photoNamedAlt").replace("{name}", subject.name)
        : t("photoAlt").replace("{count}", String(index + 1));
      const imageFrame = document.createElement("div");
      imageFrame.className = "pet-photo-image-frame";
      imageFrame.append(image, createPreparationBadge(subject.id));
      card.append(imageFrame);

      const details = document.createElement("div");
      details.className = "pet-photo-details";

      const label = document.createElement("label");
      label.htmlFor = `pet-name-${subject.id}`;
      label.textContent = t("photoNameLabel").replace(
        "{count}",
        String(index + 1),
      );

      const nameInput = document.createElement("input");
      nameInput.type = "text";
      nameInput.id = `pet-name-${subject.id}`;
      nameInput.maxLength = 60;
      nameInput.placeholder = t("photoName");
      nameInput.value = subject.name;
      nameInput.addEventListener("input", () => {
        subject.name = nameInput.value.trim();
      });
      nameInput.addEventListener("change", () => {
        persist();
      });

      const filename = document.createElement("small");
      filename.className = "pet-photo-filename";
      filename.textContent = subject.photo.name;

      const removeButton = makeButton(
        t("photoRemove"),
        "pet-photo-remove",
        () => {
          ++exampleLoadVersion;
          hasLocalEdits = true;
          atelierState.portrait.subjects = atelierState.portrait.subjects
            .filter(
              (entry) => entry.id !== subject.id,
            );
          synchroniseLegacyPhoto();
          if (atelierState.portrait.subjects.length === 0) {
            setExampleMode(false);
          }
          persist();
          render();
          document.dispatchEvent(new Event("atelier:subjects-changed"));
          announce("photoRemoved");
          const nextControl = elements.list.querySelector<HTMLButtonElement>(
            ".pet-photo-remove",
          );
          (nextControl ?? elements.photoInput).focus();
        },
      );

      removeButton.setAttribute(
        "aria-label",
        `${t("photoRemove")} ${index + 1}`,
      );
      removeButton.title = t("photoRemove");
      const trash = document.createElement("i");
      trash.dataset.lucide = "trash-2";
      trash.setAttribute("aria-hidden", "true");
      removeButton.replaceChildren(trash);
      details.append(label, nameInput, filename, removeButton);
      if (mode === "one") {
        const change = makeButton(t("photoChange"), "pet-photo-change", () => {
          elements.photoInput.value = "";
          elements.photoInput.click();
        });
        details.append(change);
      }
      card.append(details);
      elements.list.append(card);
    }
  }

  function render(): void {
    const subjects = atelierState.portrait.subjects;
    if (subjects.length > 1) mode = "several";

    modeButtons.forEach((button) => {
      const selected = button.dataset.petCount === mode;
      button.classList.toggle("is-selected", selected);
      button.setAttribute("aria-pressed", String(selected));
    });

    elements.photoInput.multiple = mode === "several";
    elements.assistance.hidden = mode !== "several" || subjects.length > 0;

    const hasSinglePhoto = mode === "one" && subjects.length === 1;
    elements.list.hidden = subjects.length === 0;
    elements.uploadLabel.hidden = hasSinglePhoto ||
      (mode === "several" && subjects.length >= MAX_PETS);
    elements.photoInput.tabIndex = elements.uploadLabel.hidden ? -1 : 0;
    elements.photoInput.setAttribute(
      "aria-describedby",
      subjects.length
        ? "photo-formats-added upload-feedback"
        : "photo-format-note upload-feedback",
    );
    renderSubjects(subjects);

    updatePreparationBadges();
    const usingExamples = isUsingExamplePhotos();
    credits.hidden = !usingExamples;
    if (exampleChoice) {
      exampleChoice.hidden = subjects.length > 0;
    }

    const count = subjects.length;
    elements.uploadLabel.classList.toggle(
      "is-compact",
      count > 0 && mode === "several",
    );
    const heading = document.querySelector<HTMLElement>(".photo-list-heading");
    const countStatus = document.querySelector<HTMLElement>(
      "#photo-count-status",
    );
    const slots = document.querySelector<HTMLElement>("#photo-slots");
    const formats = document.querySelector<HTMLElement>(".photo-formats-added");
    if (heading) heading.hidden = count === 0;
    if (countStatus) {
      countStatus.textContent = mode === "several"
        ? t("photoAdded").replace("{count}", String(count))
        : "";
    }
    if (slots) {
      slots.textContent = count === 2
        ? t("photoSlot")
        : t("photoSlots").replace("{count}", String(MAX_PETS - count));
    }
    if (formats) formats.hidden = count === 0;
    elements.uploadTitle.textContent = t(
      mode === "several" ? count ? "photoAdd" : "photoPickMany" : "photoPick",
    );
    elements.uploadDescription.textContent = t(
      mode === "several" ? "photoManyDesc" : "photoPickDesc",
    );
    credits.replaceChildren(
      t("photoCreditsStart"),
      dogCredit,
      t("photoCreditsCat"),
      catCredit,
      t("photoCreditsScenery"),
      sceneryCredit,
      t("photoCreditsEnd"),
    );
    initAtelierIcons();
  }

  function validPhoto(file: File): boolean {
    if (!ALLOWED_TYPES.has(file.type)) {
      announce("photoInvalidType");
      return false;
    }
    if (file.size > MAX_FILE_SIZE) {
      announce("photoInvalidSize");
      return false;
    }
    return true;
  }

  let preparingPhotos = false;

  async function prepareAndHandlePhotos(files: File[]): Promise<void> {
    if (!files.length || preparingPhotos) return;
    const available = mode === "one" ? 1 : (isUsingExamplePhotos() ? MAX_PETS : MAX_PETS - atelierState.portrait.subjects.length);
    if (files.length > available) {
      announce("photoAvailable", available);
      elements.photoInput.value = "";
      return;
    }
    preparingPhotos = true;
    const originalMode = mode;
    const originalSubjects = atelierState.portrait.subjects.slice();
    const originalExampleVersion = exampleLoadVersion;
    elements.photoInput.disabled = true;
    announce("photoFilePreparing");
    try {
      const prepared: File[] = [];
      for (const file of files) prepared.push(await preparePhoto(file));
      if (atelierState.currentStep !== 2 || originalMode !== mode ||
          exampleLoadVersion !== originalExampleVersion ||
          originalSubjects.length !== atelierState.portrait.subjects.length ||
          originalSubjects.some((subject, i) => subject !== atelierState.portrait.subjects[i])) return;
      handlePhotos(prepared);
    } catch (error) {
      const reason = error instanceof PhotoPreparationError ? error.reason : "decode";
      announce(reason === "size" ? "photoInvalidSize" : reason === "type" ? "photoInvalidType" : "photoDecodeError");
    } finally {
      preparingPhotos = false;
      elements.photoInput.value = "";
      elements.photoInput.disabled = false;
      if (lastFeedback?.key === "photoFilePreparing") announce("");
      render();
    }
  }

  function handlePhotos(files: File[]): void {
    if (files.length === 0) return;
    if (!files.every(validPhoto)) return;
    // Validate capacity before discarding example photographs.
    if (
      mode === "several" &&
      files.length >
        (isUsingExamplePhotos()
          ? MAX_PETS
          : MAX_PETS - atelierState.portrait.subjects.length)
    ) {
      announce(
        "photoAvailable",
        isUsingExamplePhotos()
          ? MAX_PETS
          : MAX_PETS - atelierState.portrait.subjects.length,
      );
      return;
    }
    ++exampleLoadVersion;
    if (exampleButton) {
      exampleButton.disabled = false;
    }
    // Uploading the customer's own photographs replaces example animals;
    // the two sources must never be mixed in an enquiry.
    if (isUsingExamplePhotos()) {
      atelierState.portrait.subjects = [];
      setExampleMode(false);
    }

    if (mode === "one") {
      const original = atelierState.portrait.subjects[0];
      const replacement = createPortraitSubject(files[0], original?.name ?? "");
      // Preserve a subject's ID/position when changing just its photo.
      if (original) {
        replacement.id = original.id;
        replacement.position = { ...original.position };
        replacement.scale = original.scale;
        replacement.rotation = original.rotation;
        replacement.layer = original.layer;
        replacement.referencePhotos = original.referencePhotos;
      }
      atelierState.portrait.subjects = [replacement];
    } else {
      const available = MAX_PETS - atelierState.portrait.subjects.length;
      if (available <= 0) {
        announce("photoLimit");
        return;
      }
      if (files.length > available) {
        announce("photoAvailable", available);
        return;
      }
      for (const file of files) {
        const subject = createPortraitSubject(file);
        atelierState.portrait.subjects.push(subject);
      }
    }

    hasLocalEdits = true;
    setExampleMode(false);
    synchroniseLegacyPhoto();
    persist();
    render();
    document.dispatchEvent(new Event("atelier:subjects-changed"));
    preloadPetCutouts();
    announce(
      atelierState.portrait.subjects.length === 1
        ? "photoSuccess"
        : "photoSuccessMany",
      atelierState.portrait.subjects.length,
    );
  }

  /**
   * Load a verified example image. Vite may return index.html with HTTP 200 when
   * a missing asset URL is requested, so checking response.ok is not enough.
   * Support both public/images/examples/ and public/images/ layouts.
   */
  async function loadExampleFile(
    filename: string,
    exampleName: string,
  ): Promise<File> {
    const base = import.meta.env.BASE_URL;
    const paths = [
      `${base}images/examples/${filename}`,
      `${base}images/${filename}`,
    ];

    for (const path of paths) {
      const response = await fetch(path);
      if (!response.ok) continue;

      const blob = await response.blob();
      const mimeType = blob.type.toLowerCase();
      if (!mimeType.startsWith("image/")) continue;

      // Verify the actual WebP file signature, not just its HTTP MIME type.
      const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
      const signature = Array.from(header, (byte) => String.fromCharCode(byte))
        .join("");
      if (!signature.startsWith("RIFF") || signature.slice(8, 12) !== "WEBP") {
        continue;
      }

      // The file must also be decodable before we pass it to the cutout service.
      try {
        const bitmap = await createImageBitmap(blob);
        bitmap.close();
      } catch {
        continue;
      }

      // Stable metadata is essential: petCutoutCache uses lastModified in
      // its IndexedDB key. Date.now() would invalidate the cache on every visit.
      return new File([blob], exampleName, {
        type: "image/webp",
        lastModified: 0,
      });
    }

    throw new Error(`Could not find a valid example image: ${filename}`);
  }

  /** Download and validate the two examples once per page visit, in the background. */
  function preloadExampleFiles(): Promise<{ dog: File; cat: File }> {
    if (!exampleFilesPromise) {
      exampleFilesPromise = Promise.all([
        loadExampleFile("example-dog-desktop.webp", "atelier-example-dog.webp"),
        loadExampleFile("example-cat-desktop.webp", "atelier-example-cat.webp"),
      ])
        .then(([dog, cat]) => ({ dog, cat }))
        .catch((error: unknown) => {
          // A failed preload can be retried if someone chooses Try an example.
          exampleFilesPromise = null;
          throw error;
        });
    }
    return exampleFilesPromise;
  }

  /** Load ready-made pets through the same pipeline as customer photographs. */
  async function loadExamplePhotos(): Promise<void> {
    // Switching between guided and independent exploration must not create
    // new subjects or run background removal for examples already selected.
    const currentSubjects = atelierState.portrait.subjects;
    const requestedNames = mode === "several"
      ? ["atelier-example-dog.webp", "atelier-example-cat.webp"]
      : ["atelier-example-dog.webp"];
    const sameExamplesAlreadySelected = isUsingExamplePhotos() &&
      currentSubjects.length === requestedNames.length &&
      currentSubjects.every((subject, index) =>
        subject.photo.name === requestedNames[index]
      );

    if (sameExamplesAlreadySelected) {
      announce("photoExampleAlready");
      render();
      return;
    }

    const existing = currentSubjects.length > 0;
    if (
      existing &&
      !isUsingExamplePhotos() &&
      !window.confirm(
        t("photoExampleConfirm"),
      )
    ) {
      return;
    }

    const version = ++exampleLoadVersion;
    if (exampleButton) exampleButton.disabled = true;
    announce("photoExampleLoading");

    try {
      const { dog, cat } = await preloadExampleFiles();
      const files = mode === "several" ? [dog, cat] : [dog];
      if (version !== exampleLoadVersion) return;

      hasLocalEdits = true;
      atelierState.portrait.subjects = files.map((file) =>
        createPortraitSubject(file)
      );
      setExampleMode(true);
      synchroniseLegacyPhoto();
      persist();
      render();
      document.dispatchEvent(new Event("atelier:subjects-changed"));
      preloadPetCutouts();
      announce(
        files.length === 1 ? "photoExampleDog" : "photoExampleBoth",
      );
    } catch {
      if (version === exampleLoadVersion) {
        announce("photoExampleError");
      }
    } finally {
      if (version === exampleLoadVersion && exampleButton) {
        exampleButton.disabled = false;
      }
    }
  }

  exampleButton.addEventListener("click", () => {
    void loadExamplePhotos();
  });

  modeButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const requested = button.dataset.petCount;
      if (requested !== "one" && requested !== "several") return;
      if (requested === "one" && atelierState.portrait.subjects.length > 1) {
        announce("photoRemoveExtra");
        return;
      }
      mode = requested;
      announce("");
      render();

      // Expanding a one-pet example to several pets should add the cat,
      // not download or reprocess the dog a second time.
      if (
        requested === "several" &&
        isUsingExamplePhotos() &&
        atelierState.portrait.subjects.length === 1 &&
        atelierState.portrait.subjects[0].photo.name ===
          "atelier-example-dog.webp"
      ) {
        const version = ++exampleLoadVersion;
        void (async () => {
          try {
            const { cat } = await preloadExampleFiles();
            if (
              version !== exampleLoadVersion ||
              mode !== "several" ||
              !isUsingExamplePhotos() ||
              atelierState.portrait.subjects.length !== 1
            ) {
              return;
            }

            hasLocalEdits = true;
            atelierState.portrait.subjects.push(createPortraitSubject(cat));
            synchroniseLegacyPhoto();
            persist();
            render();
            document.dispatchEvent(new Event("atelier:subjects-changed"));
            preloadPetCutouts();
            announce("photoExampleBoth");
          } catch {
            announce("photoExampleError");
          }
        })();
      }
    });
  });

  elements.photoInput.addEventListener("change", () => {
    void prepareAndHandlePhotos(Array.from(elements.photoInput.files ?? []));
  });

  elements.uploadLabel.addEventListener("dragover", (event: DragEvent) => {
    event.preventDefault();
    elements.uploadLabel.classList.add("is-dragging");
  });
  elements.uploadLabel.addEventListener("dragleave", () => {
    elements.uploadLabel.classList.remove("is-dragging");
  });
  elements.uploadLabel.addEventListener("drop", (event: DragEvent) => {
    event.preventDefault();
    elements.uploadLabel.classList.remove("is-dragging");
    void prepareAndHandlePhotos(Array.from(event.dataTransfer?.files ?? []));
  });

  document.addEventListener("atelier:photo-screen-opened", render);
  document.addEventListener(
    "atelier:photo-restore-error",
    () => announce("photoRestoreError"),
  );
  document.addEventListener("atelier:language-changed", () => {
    render();
    if (lastFeedback) announce(lastFeedback.key, lastFeedback.count);
  });

  // Load saved subjects; migrate an older single-photo session if necessary.
  void (async () => {
    try {
      const storedSubjects = await loadPortraitSubjects();
      if (hasLocalEdits) return;

      if (storedSubjects.length > 0) {
        atelierState.portrait.subjects = storedSubjects;
      } else {
        const legacy = atelierState.portrait.photo ?? (await loadPhoto());
        if (hasLocalEdits) return;
        if (legacy) {
          atelierState.portrait.subjects = [createPortraitSubject(legacy)];
          persist();
        }
      }
      synchroniseLegacyPhoto();
      if (!isUsingExamplePhotos()) setExampleMode(false);
      render();
      document.dispatchEvent(new Event("atelier:subjects-changed"));
      preloadPetCutouts();
    } catch {
      announce("photoRestoreError");
    }
  })();

  render();
}
