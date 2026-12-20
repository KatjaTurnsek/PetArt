import type { PortraitSubject } from "./atelierState";

const DB_NAME = "portrait-atelier";
const STORE_NAME = "photographs";
const PHOTO_KEY = "current-pet-photo";
const SUBJECTS_KEY = "portrait-subjects-v1";
const ENQUIRY_BACKGROUND_KEY = "enquiry-background-v1";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Cannot open photograph storage."));
  });
}

async function writeRecord(key: string, value: unknown): Promise<void> {
  const database = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      const store = transaction.objectStore(STORE_NAME);
      if (value === null) store.delete(key);
      else store.put(value, key);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () =>
        reject(transaction.error ?? new Error("Cannot save Atelier data."));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error("Saving Atelier data was cancelled."));
    });
  } finally {
    database.close();
  }
}

async function readRecord(key: string): Promise<unknown> {
  const database = await openDatabase();
  try {
    return await new Promise<unknown>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readonly");
      const request = transaction.objectStore(STORE_NAME).get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("Cannot restore Atelier data."));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error("Restoring Atelier data was cancelled."));
    });
  } finally {
    database.close();
  }
}

/** Byte-backed fallback for browsers that reject File/Blob structured cloning. */
interface StoredPhotoBytes {
  format: "atelier-photo-bytes-v1";
  bytes: ArrayBuffer;
  name: string;
  type: string;
  lastModified: number;
}

async function encodePhoto(file: File): Promise<StoredPhotoBytes> {
  const bytes = await file.arrayBuffer();
  if (!bytes.byteLength) throw new Error("Cannot store an empty photograph.");
  return {
    format: "atelier-photo-bytes-v1",
    bytes,
    name: file.name,
    type: file.type,
    lastModified: file.lastModified,
  };
}

function restorePhoto(value: unknown): File | null {
  if (value instanceof File) return value;
  if (!value || typeof value !== "object") return null;
  const record = value as Partial<StoredPhotoBytes>;
  if (
    record.format !== "atelier-photo-bytes-v1" ||
    !(record.bytes instanceof ArrayBuffer) || !record.bytes.byteLength ||
    typeof record.name !== "string" || typeof record.type !== "string" ||
    typeof record.lastModified !== "number" || !Number.isFinite(record.lastModified)
  ) return null;
  return new File([record.bytes], record.name, {
    type: record.type,
    lastModified: record.lastModified,
  });
}

async function saveFileRecord(key: string, file: File | null): Promise<void> {
  try {
    await writeRecord(key, file);
  } catch (error) {
    if (!file) throw error;
    await writeRecord(key, await encodePhoto(file));
  }
}

/** Compatibility API for the existing single-photo screens. */
export async function savePhoto(file: File): Promise<void> {
  await saveFileRecord(PHOTO_KEY, file);
}

export async function loadPhoto(): Promise<File | null> {
  const value = await readRecord(PHOTO_KEY);
  return restorePhoto(value);
}

/** Remove the legacy photo when a customer removes the last pet. */
export async function deletePhoto(): Promise<void> {
  await writeRecord(PHOTO_KEY, null);
}

/** Save the photos and layout of all selected pets together. */
export async function savePortraitSubjects(subjects: PortraitSubject[]): Promise<void> {
  try {
    await writeRecord(SUBJECTS_KEY, subjects);
  } catch {
    // Materialise the exact same bytes and metadata; do not silently discard photos.
    const records = [];
    for (const subject of subjects) {
      const references: StoredPhotoBytes[] = [];
      for (const photo of subject.referencePhotos) references.push(await encodePhoto(photo));
      records.push({ ...subject, photo: await encodePhoto(subject.photo), referencePhotos: references });
    }
    await writeRecord(SUBJECTS_KEY, records);
  }
}

export async function loadPortraitSubjects(): Promise<PortraitSubject[]> {
  const stored = await readRecord(SUBJECTS_KEY);
  if (stored === undefined) return [];
  const value: unknown = Array.isArray(stored) ? stored.map((entry: unknown) => {
    if (!entry || typeof entry !== "object") return entry;
    const subject = entry as Partial<PortraitSubject>;
    return {
      ...subject,
      photo: restorePhoto(subject.photo),
      referencePhotos: Array.isArray(subject.referencePhotos)
        ? subject.referencePhotos.map(restorePhoto) : subject.referencePhotos,
    };
  }) : stored;
  if (
    !Array.isArray(value) ||
    !value.every((entry: unknown) => {
      if (typeof entry !== "object" || entry === null) return false;
      const subject = entry as Partial<PortraitSubject>;
      return (
        typeof subject.id === "string" &&
        typeof subject.name === "string" &&
        subject.photo instanceof File &&
        Array.isArray(subject.referencePhotos) &&
        subject.referencePhotos.every((photo) => photo instanceof File) &&
        typeof subject.position?.x === "number" &&
        typeof subject.position?.y === "number" &&
        typeof subject.scale === "number" &&
        typeof subject.rotation === "number" &&
        typeof subject.layer === "number"
      );
    })
  ) {
    throw new Error("Saved portrait subjects are invalid.");
  }
  return value as PortraitSubject[];
}

/**
 * Saves the optional background photograph selected
 * directly in the enquiry form.
 */
export async function saveEnquiryBackground(
  file: File | null,
): Promise<void> {
  await saveFileRecord(ENQUIRY_BACKGROUND_KEY, file);
}

/**
 * Restores the optional enquiry background after
 * a browser refresh.
 */
export async function loadEnquiryBackground(): Promise<File | null> {
  const value = await readRecord(ENQUIRY_BACKGROUND_KEY);

  return restorePhoto(value);
}
