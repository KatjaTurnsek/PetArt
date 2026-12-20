/** Shared single-pet crop geometry. Offsets use a 300-unit-wide reference canvas. */
export const COMPOSITION_REFERENCE_WIDTH = 300;

export interface CoverComposition {
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
  canvasHeight: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function getCoverComposition(
  canvasRatio: number,
  photoWidth: number,
  photoHeight: number,
  zoom: number,
  offsetX: number,
  offsetY: number,
): CoverComposition | null {
  if (![canvasRatio, photoWidth, photoHeight].every(value => Number.isFinite(value) && value > 0)) return null;
  const canvasWidth = COMPOSITION_REFERENCE_WIDTH;
  const canvasHeight = canvasWidth / canvasRatio;
  const scale = Math.max(canvasWidth / photoWidth, canvasHeight / photoHeight) * clamp(Number(zoom) || 1, 1, 3);
  const width = photoWidth * scale;
  const height = photoHeight * scale;
  const maxX = Math.max(0, (width - canvasWidth) / 2);
  const maxY = Math.max(0, (height - canvasHeight) / 2);
  return {
    width, height, canvasHeight,
    offsetX: clamp(Number(offsetX) || 0, -maxX, maxX),
    offsetY: clamp(Number(offsetY) || 0, -maxY, maxY),
  };
}
