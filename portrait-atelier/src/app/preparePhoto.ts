/** Browser-only image compatibility. Never sends a photograph to a conversion service. */
const MAX_BYTES = 15 * 1024 * 1024;
export type PhotoPreparationReason = "type" | "size" | "decode";
export class PhotoPreparationError extends Error {
  readonly reason: PhotoPreparationReason;

  constructor(reason: PhotoPreparationReason) {
    super(reason);
    this.reason = reason;
  }
}

type SupportedType = "image/jpeg" | "image/png" | "image/webp";

function imageType(bytes: Uint8Array): SupportedType | null {
  if (
    bytes[0] === 255 &&
    bytes[1] === 216 &&
    bytes[2] === 255
  ) {
    return "image/jpeg";
  }

  if (
    [137, 80, 78, 71, 13, 10, 26, 10].every(
      (v, i) => bytes[i] === v,
    )
  ) {
    return "image/png";
  }

  if (
    String.fromCharCode(...Array.from(bytes.slice(0, 4))) === "RIFF" &&
    String.fromCharCode(...Array.from(bytes.slice(8, 12))) === "WEBP"
  ) {
    return "image/webp";
  }

  return null;
}

function isHeic(file: File, bytes: Uint8Array): boolean {
  const brand = String.fromCharCode(
    ...Array.from(bytes.slice(8, 12)),
  );

  return (
    /\.(heic|heif)$/i.test(file.name) ||
    /^image\/hei[cf](?:-sequence)?$/i.test(file.type) ||
    (
      String.fromCharCode(
          ...Array.from(bytes.slice(4, 8)),
        ) === "ftyp" &&
      ["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].includes(
        brand,
      )
    )
  );
}

function jpegBlob(
  canvas: HTMLCanvasElement,
  quality: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new PhotoPreparationError("decode"));
        }
      },
      "image/jpeg",
      quality,
    );
  });
}

/** Preserve supported files; convert HEIC/HEIF only when the browser can decode it. */
export async function preparePhoto(file: File): Promise<File> {
  if (!file.size || file.size > MAX_BYTES) {
    throw new PhotoPreparationError("size");
  }
  const buffer = await file.arrayBuffer();
  if (!buffer.byteLength || buffer.byteLength > MAX_BYTES) {
    throw new PhotoPreparationError("size");
  }
  const bytes = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 32));
  const type = imageType(bytes);
  if (type) {
    return new File([buffer], file.name, {
      type,
      lastModified: file.lastModified,
    });
  }
  if (!isHeic(file, bytes)) throw new PhotoPreparationError("type");
  const url = URL.createObjectURL(new Blob([buffer], { type: "image/heic" }));
  const canvas = document.createElement("canvas");
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) {
      throw new PhotoPreparationError("decode");
    }
    // Keep full resolution where practical; bound canvas memory on mobile.
    let scale = Math.min(
      1,
      4096 / Math.max(image.naturalWidth, image.naturalHeight),
      Math.sqrt(8000000 / (image.naturalWidth * image.naturalHeight)),
    );
    for (let attempt = 0; attempt < 4; attempt++) {
      canvas.width = Math.max(1, Math.floor(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.floor(image.naturalHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new PhotoPreparationError("decode");
      context.fillStyle = "#FFFFFF";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await jpegBlob(canvas, 0.94);
      if (blob.size > 0 && blob.size <= MAX_BYTES) {
        // Detach from WebKit’s temporary canvas-backed Blob before storing or uploading.
        const jpeg = await blob.arrayBuffer();
        if (!jpeg.byteLength || imageType(new Uint8Array(jpeg, 0, Math.min(jpeg.byteLength, 32))) !== "image/jpeg") {
          throw new PhotoPreparationError("decode");
        }
        return new File([jpeg], file.name.replace(/\.[^.]+$/, "") + ".jpg", {
          type: "image/jpeg",
          lastModified: file.lastModified,
        });
      }
      scale *= 0.8;
    }
    throw new PhotoPreparationError("size");
  } catch (error) {
    if (error instanceof PhotoPreparationError) throw error;
    throw new PhotoPreparationError("decode");
  } finally {
    URL.revokeObjectURL(url);
    canvas.width = canvas.height = 0;
  }
}

/** Materialise file bytes so multipart uploads do not depend on iOS file handles. */
export async function createReferenceUploadBlob(
  file: File,
): Promise<{ blob: Blob; filename: string }> {
  const buffer = await file.arrayBuffer();
  if (!buffer.byteLength || buffer.byteLength > MAX_BYTES) {
    throw new PhotoPreparationError("size");
  }
  const type = imageType(
    new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 32)),
  );
  if (!type) throw new PhotoPreparationError("type");
  const extension = type === "image/jpeg"
    ? "jpg"
    : type === "image/png"
    ? "png"
    : "webp";
  return {
    blob: new Blob([buffer], { type }),
    filename: `reference.${extension}`,
  };
}
