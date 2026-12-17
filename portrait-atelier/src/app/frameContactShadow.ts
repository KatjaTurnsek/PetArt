/** Paint a narrow, soft contact shadow inside the artwork opening.
 * Coordinates are logical preview pixels; the caller sets the pixel ratio.
 */
export function paintFrameContactShadow(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  thickness: number,
): void {
  const innerWidth = width - 2 * thickness;
  const innerHeight = height - 2 * thickness;
  if (thickness <= 0 || innerWidth <= 0 || innerHeight <= 0) return;

  const depth = Math.min(4, Math.max(2, thickness * 0.12), innerWidth / 2, innerHeight / 2);
  const left = thickness;
  const top = thickness;
  const right = width - thickness;
  const bottom = height - thickness;

  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, innerWidth, innerHeight);
  ctx.clip();

  function shade(x: number, y: number, dx: number, dy: number,
    w: number, h: number, opacity: number): void {
    const gradient = ctx.createLinearGradient(x, y, x + dx, y + dy);
    gradient.addColorStop(0, `rgba(53, 27, 23, ${opacity})`);
    gradient.addColorStop(0.45, `rgba(53, 27, 23, ${opacity * 0.35})`);
    gradient.addColorStop(1, "rgba(53, 27, 23, 0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(dx < 0 ? x + dx : x, dy < 0 ? y + dy : y, w, h);
  }

  shade(left, top, 0, depth, innerWidth, depth, 0.18);
  shade(left, top, depth, 0, depth, innerHeight, 0.14);
  shade(left, bottom, 0, -depth, innerWidth, depth, 0.08);
  shade(right, top, -depth, 0, depth, innerHeight, 0.08);
  ctx.restore();
}
