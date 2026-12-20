/** Render blur against source-resolution pixels, including browsers without canvas filters. */
export type BlurStrength = "soft" | "natural" | "dreamy";

const RADIUS: Record<BlurStrength, number> = { soft: 5, natural: 14, dreamy: 30 };

/** Running-sum box blur with replicated edges; linear work regardless of radius. */
export function blurPixels(data: Uint8ClampedArray, width: number, height: number, radius: number): void {
  const r = Math.max(1, Math.round(radius));
  const scratch = new Uint8ClampedArray(data.length);
  const diameter = r * 2 + 1;
  function pass(source: Uint8ClampedArray, target: Uint8ClampedArray, horizontal: boolean): void {
    const lines = horizontal ? height : width;
    const length = horizontal ? width : height;
    const stride = horizontal ? 4 : width * 4;
    for (let line = 0; line < lines; line++) {
      const base = horizontal ? line * width * 4 : line * 4;
      for (let channel = 0; channel < 4; channel++) {
        let sum = 0;
        for (let k = -r; k <= r; k++) {
          sum += source[base + Math.min(length - 1, Math.max(0, k)) * stride + channel];
        }
        for (let i = 0; i < length; i++) {
          target[base + i * stride + channel] = sum / diameter;
          const outgoing = Math.max(0, i - r);
          const incoming = Math.min(length - 1, i + r + 1);
          sum += source[base + incoming * stride + channel] - source[base + outgoing * stride + channel];
        }
      }
    }
  }
  // Three box passes approximate a Gaussian while keeping the photograph aligned.
  for (let i = 0; i < 3; i++) {
    pass(data, scratch, true);
    pass(scratch, data, false);
  }
}

export async function makeBlurredBackground(file: File, strength: BlurStrength): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  try {
    const ratio = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * ratio));
    const height = Math.max(1, Math.round(bitmap.height * ratio));
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Canvas rendering is unavailable.");
    context.drawImage(bitmap, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height);
    blurPixels(pixels.data, width, height, RADIUS[strength] * ratio);
    context.putImageData(pixels, 0, 0);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((value) => value ? resolve(value) : reject(new Error("Could not prepare background.")), "image/jpeg", 0.92);
    });
    return URL.createObjectURL(blob);
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0;
  }
}
