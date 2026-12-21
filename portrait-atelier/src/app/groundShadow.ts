/** Shared, cached silhouette-based ground shadows for all composition previews. */
const STORAGE_PREFIX = "atelier:ground-shadow:";
const SETTINGS_PREFIX = "atelier:ground-shadow-settings:";
export type GroundShadowSettings = { offset: number; intensity: number; depth: number };
const defaults: GroundShadowSettings = { offset: 0, intensity: 70, depth: 100 };
const visibility = new Map<string, boolean>();
const settingsCache = new Map<string, GroundShadowSettings>();
const sprites = new WeakMap<HTMLCanvasElement, { canvas: HTMLCanvasElement; anchor: number }>();

/** Single-pet shadows are opt-in, preserving pre-existing portrait choices. */
export function singlePetShadowId(id: string): string { return `single:${id}`; }

export function hasGroundShadow(id: string, defaultEnabled = true): boolean {
  const cached = visibility.get(id);
  if (cached !== undefined) return cached;
  try {
    const saved = localStorage.getItem(STORAGE_PREFIX + id);
    return saved === null ? defaultEnabled : saved !== "0";
  } catch { return defaultEnabled; }
}
export function setGroundShadow(id: string, enabled: boolean): void {
  visibility.set(id, enabled);
  try { localStorage.setItem(STORAGE_PREFIX + id, enabled ? "1" : "0"); } catch { /* Optional persistence. */ }
}
function bounded(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}
export function getGroundShadowSettings(id: string): GroundShadowSettings {
  const cached = settingsCache.get(id);
  if (cached) return { ...cached };
  let raw: Partial<GroundShadowSettings> = {};
  try { raw = JSON.parse(localStorage.getItem(SETTINGS_PREFIX + id) || "{}") || {}; } catch { /* Optional persistence. */ }
  const result = { offset: bounded(raw.offset, -15, 15, 0), intensity: bounded(raw.intensity, 0, 100, 70), depth: bounded(raw.depth, 50, 180, 100) };
  settingsCache.set(id, result);
  return { ...result };
}
export function setGroundShadowSettings(id: string, value: GroundShadowSettings): void {
  settingsCache.set(id, { ...value });
  try { localStorage.setItem(SETTINGS_PREFIX + id, JSON.stringify(value)); } catch { /* Optional persistence. */ }
}
export function resetGroundShadowSettings(id: string): void { setGroundShadowSettings(id, defaults); }

// The sprite covers the pet's full width plus 12% padding on either side.
// Its vertical axis represents the lower silhouette, not a projected 3D plane.
function analyse(image: HTMLCanvasElement): { canvas: HTMLCanvasElement; anchor: number } {
  const cached = sprites.get(image);
  if (cached) return cached;
  const sample = document.createElement("canvas");
  sample.width = 256;
  sample.height = Math.max(1, Math.min(512, Math.round(256 * image.height / Math.max(1, image.width))));
  const read = sample.getContext("2d", { willReadFrequently: true });
  const canvas = document.createElement("canvas");
  canvas.width = 320; canvas.height = 192;
  const ctx = canvas.getContext("2d");
  if (!ctx || !read) throw new Error("Ground-shadow canvas is unavailable.");
  const w = sample.width, h = sample.height;
  read.drawImage(image, 0, 0, w, h);
  const alpha = read.getImageData(0, 0, w, h).data;
  const bottoms: number[] = [];
  for (let x = 0; x < w; x++) {
    let bottom = -1;
    for (let y = h - 1; y >= Math.floor(h * .6); y--) {
      // Require a small solid vertical run, excluding stray transparent hairs.
      if (alpha[(y*w+x)*4+3] >= 128 && y > 1 && alpha[((y-2)*w+x)*4+3] >= 128) { bottom = y; break; }
    }
    bottoms.push(bottom);
  }
  const valid = bottoms.filter(y => y >= 0).sort((a,b) => a-b);
  const floor = valid.length ? valid[Math.floor((valid.length-1)*.92)] : h*.96;
  // Retain distinct paws at different heights, but reject distant hanging details.
  const eligible = bottoms.map(y => y >= 0 && y >= floor-h*.15 && y <= floor+h*.05);
  const runs: Array<{ start:number; end:number }> = [];
  for (let x=0; x<w;) {
    if (!eligible[x]) { x++; continue; }
    const start=x;
    while (x<w && eligible[x]) x++;
    if (x-start >= 4) runs.push({ start, end:x });
  }
  const ellipse = (x:number,y:number,rx:number,ry:number,opacity:number):void => {
    ctx.save(); ctx.translate(x,y); ctx.scale(rx,ry);
    const gradient = ctx.createRadialGradient(0,0,0,0,0,1);
    gradient.addColorStop(0, `rgba(53,27,23,${opacity})`);
    gradient.addColorStop(.4, `rgba(53,27,23,${opacity*.65})`);
    gradient.addColorStop(1, "rgba(53,27,23,0)");
    ctx.fillStyle=gradient; ctx.beginPath(); ctx.arc(0,0,1,0,Math.PI*2); ctx.fill(); ctx.restore();
  };
  for (const run of runs) {
    const mid=(run.start+run.end)/2;
    const ys=bottoms.slice(run.start,run.end).sort((a,b)=>a-b);
    const y=96+(ys[Math.floor(ys.length/2)]-floor)/h*192/.36;
    const rx=Math.max(9,(run.end-run.start)*.65);
    ellipse(32+mid,y,rx+18,24,.25);
    // Draw overlapping soft contact patches that track the actual lower contour.
    for(let x=run.start; x<run.end; x+=4) {
      const yy=96+(bottoms[x]-floor)/h*192/.36;
      ellipse(32+x,yy,7,9,.23);
    }
  }
  const result={canvas,anchor:floor/h};
  sprites.set(image,result); return result;
}
export function getGroundShadowSprite(image: HTMLCanvasElement): HTMLCanvasElement { return analyse(image).canvas; }
export function groundShadowBounds(image: HTMLCanvasElement,x:number,y:number,scale:number,id:string): {x:number;y:number;width:number;height:number} {
  const pw=image.width*scale, ph=image.height*scale;
  const settings=getGroundShadowSettings(id);
  const width=pw*1.25, height=ph*.36*settings.depth/100;
  const centerY=y+(analyse(image).anchor-.5+settings.offset/100)*ph;
  return { x:x-width/2, y:centerY-height/2, width,height };
}
export function drawGroundShadow(ctx:CanvasRenderingContext2D,image:HTMLCanvasElement,x:number,y:number,scale:number,id:string):void {
  const b=groundShadowBounds(image,x,y,scale,id);
  ctx.save(); ctx.globalAlpha*=getGroundShadowSettings(id).intensity/100;
  ctx.drawImage(getGroundShadowSprite(image),b.x,b.y,b.width,b.height); ctx.restore();
}
