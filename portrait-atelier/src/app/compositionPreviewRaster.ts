/** Rasterise the prepared visualiser without SVG foreignObject (notably on iOS). */
function isVisible(element: HTMLElement): boolean {
  const rect = element.getBoundingClientRect();
  return !element.hidden && rect.width > 0 && rect.height > 0 &&
    getComputedStyle(element).display !== "none" && getComputedStyle(element).visibility !== "hidden";
}

/** Decode a fresh, independent copy of the already prepared local image. */
async function decodePhoto(url: string): Promise<HTMLImageElement> {
  const response = await fetch(url);
  if (!response.ok) throw new Error("A portrait image is unavailable.");
  const blob = await response.blob();
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string"
      ? resolve(reader.result)
      : reject(new Error("A portrait image could not be read."));
    reader.onerror = () => reject(new Error("A portrait image could not be read."));
    reader.readAsDataURL(blob);
  });
  const decoded = new Image();
  await new Promise<void>((resolve, reject) => {
    decoded.onload = () => resolve();
    decoded.onerror = () => reject(new Error("A portrait image could not be decoded."));
    decoded.src = dataUrl;
  });
  if (!decoded.naturalWidth || !decoded.naturalHeight) {
    throw new Error("A portrait image could not be decoded.");
  }
  return decoded;
}

function drawPhoto(context: CanvasRenderingContext2D, rect: DOMRect, fit: string, decoded: HTMLImageElement): void {
  const scale = fit === "contain"
    ? Math.min(rect.width / decoded.naturalWidth, rect.height / decoded.naturalHeight)
    : Math.max(rect.width / decoded.naturalWidth, rect.height / decoded.naturalHeight);
  const width = fit === "fill" ? rect.width : decoded.naturalWidth * scale;
  const height = fit === "fill" ? rect.height : decoded.naturalHeight * scale;
  context.save();
  context.beginPath();
  context.rect(rect.left, rect.top, rect.width, rect.height);
  context.clip();
  context.drawImage(decoded, rect.left + (rect.width - width) / 2,
    rect.top + (rect.height - height) / 2, width, height);
  context.restore();
}

/** Reject a successful-looking PNG when no photograph was actually drawn. */
function hasChangedPixels(before: Uint8ClampedArray, after: Uint8ClampedArray): boolean {
  for (let index = 0; index < before.length; index += 4) {
    if (before[index] !== after[index] || before[index + 1] !== after[index + 1] ||
        before[index + 2] !== after[index + 2] || before[index + 3] !== after[index + 3]) return true;
  }
  return false;
}

/** Reproduce the existing neutral background's CSS gradients using its colour tokens. */
function paintScene(context: CanvasRenderingContext2D, artwork: HTMLElement, scene: HTMLElement): void {
  const rect = artwork.getBoundingClientRect();
  const style = getComputedStyle(scene);
  context.fillStyle = style.backgroundColor;
  context.fillRect(rect.left, rect.top, rect.width, rect.height);
  if (artwork.dataset.mode !== "neutral") return;
  const artworkStyle = getComputedStyle(artwork);
  const top = artworkStyle.getPropertyValue("--tone-top").trim();
  const middle = artworkStyle.getPropertyValue("--tone-middle").trim();
  const bottom = artworkStyle.getPropertyValue("--tone-bottom").trim();
  if (!top || !middle || !bottom) throw new Error("The selected background colour is unavailable.");
  const gradient = context.createLinearGradient(rect.left, rect.top, rect.left, rect.bottom);
  gradient.addColorStop(0, top);
  gradient.addColorStop(0.5, middle);
  gradient.addColorStop(1, bottom);
  context.fillStyle = gradient;
  context.fillRect(rect.left, rect.top, rect.width, rect.height);
  // CSS lists the frontmost gradient first; paint from the bottom up.
  const accents = [
    [0.8, 0.88, 0.55, "rgba(47, 37, 29, 0.24)"],
    [0.24, 0.75, 0.54, "rgba(62, 47, 37, 0.18)"],
    [0.82, 0.30, 0.48, "rgba(255, 244, 222, 0.22)"],
    [0.18, 0.18, 0.52, "rgba(255, 250, 236, 0.38)"],
  ] as const;
  for (const [x, y, radius, colour] of accents) {
    context.save();
    context.translate(rect.left, rect.top);
    context.scale(rect.width, rect.height);
    // The CSS default is an ellipse extending to the farthest corner.
    const rx = Math.max(x, 1 - x) * Math.SQRT2 * radius;
    const ry = Math.max(y, 1 - y) * Math.SQRT2 * radius;
    context.translate(x, y);
    context.scale(rx, ry);
    const spot = context.createRadialGradient(0, 0, 0, 0, 0, 1);
    spot.addColorStop(0, colour);
    spot.addColorStop(1, "transparent");
    context.fillStyle = spot;
    context.fillRect(-x / rx, -y / ry, 1 / rx, 1 / ry);
    context.restore();
  }
}

/** Capture the actual prepared artwork, its image layers and selected frame. */
export async function rasterizeFramePreview(visualiser: HTMLElement): Promise<Blob> {
  const artwork = visualiser.querySelector<HTMLElement>(".background-preview-canvas");
  const scene = artwork?.querySelector<HTMLElement>(".background-scene");
  if (!artwork || !scene || !isVisible(artwork)) throw new Error("The portrait preview is unavailable.");
  // Freeze geometry before asynchronous decoding so scrolling cannot shift
  // the source rectangles relative to the output canvas.
  const images = Array.from(artwork.querySelectorAll<HTMLImageElement>("img")).filter(isVisible)
    .map(image => ({
      url: image.currentSrc || image.src,
      rect: image.getBoundingClientRect(),
      fit: getComputedStyle(image).objectFit,
      mask: image.classList.contains("background-graduated-blur")
        ? image.style.maskImage || image.style.webkitMaskImage : "",
    }));
  if (!images.length) throw new Error("The portrait photograph is unavailable.");
  const bounds = visualiser.getBoundingClientRect();
  const artworkBounds = artwork.getBoundingClientRect();
  const frame = visualiser.querySelector<HTMLCanvasElement>(".frame-overlay");
  const frameRect = frame && isVisible(frame) ? frame.getBoundingClientRect() : null;
  const ratio = Math.min(2, 1600 / Math.max(bounds.width, bounds.height));
  const canvas = document.createElement("canvas");
  const maskCanvas = document.createElement("canvas");
  try {
    canvas.width = Math.max(1, Math.round(bounds.width * ratio));
    canvas.height = Math.max(1, Math.round(bounds.height * ratio));
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("The preview canvas is unavailable.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.setTransform(ratio, 0, 0, ratio, -bounds.left * ratio, -bounds.top * ratio);
    context.save();
    context.beginPath();
    context.rect(artworkBounds.left, artworkBounds.top, artworkBounds.width, artworkBounds.height);
    context.clip();
    paintScene(context, artwork, scene);
    const before = context.getImageData(0, 0, canvas.width, canvas.height).data;
    for (const image of images) {
      const decoded = await decodePhoto(image.url);
      // Match the existing graduated CSS mask instead of blurring the foreground.
      const fade = /transparent\s+([\d.]+)%/.exec(image.mask);
      if (!fade) {
        drawPhoto(context, image.rect, image.fit, decoded);
        continue;
      }
      maskCanvas.width = canvas.width;
      maskCanvas.height = canvas.height;
      const layer = maskCanvas.getContext("2d");
      if (!layer) throw new Error("The graduated background could not be exported.");
      layer.setTransform(ratio, 0, 0, ratio, -bounds.left * ratio, -bounds.top * ratio);
      drawPhoto(layer, image.rect, image.fit, decoded);
      const rect = image.rect;
      const gradient = layer.createLinearGradient(rect.left, rect.top, rect.left, rect.top + rect.height * Number(fade[1]) / 100);
      gradient.addColorStop(0, "#000");
      gradient.addColorStop(1, "transparent");
      layer.globalCompositeOperation = "destination-in";
      layer.fillStyle = gradient;
      layer.fillRect(rect.left, rect.top, rect.width, rect.height);
      context.save();
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.drawImage(maskCanvas, 0, 0);
      context.restore();
    }
    context.restore();
    if (!hasChangedPixels(before, context.getImageData(0, 0, canvas.width, canvas.height).data)) {
      throw new Error("The portrait photograph could not be drawn into the preview.");
    }
    if (frame && frameRect) {
      context.drawImage(frame, frameRect.left, frameRect.top, frameRect.width, frameRect.height);
    }
    // Encode immediately and detach the PNG bytes from WebKit's canvas backing store.
    const dataUrl = canvas.toDataURL("image/png");
    if (!dataUrl.startsWith("data:image/png;base64,")) {
      throw new Error("The portrait preview could not be exported.");
    }
    const binary = atob(dataUrl.slice("data:image/png;base64,".length));
    const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
    return new Blob([bytes], { type: "image/png" });
  } finally {
    canvas.width = canvas.height = 0;
    maskCanvas.width = maskCanvas.height = 0;
  }
}
