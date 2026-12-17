import { createIcons, Heart, Images, Scaling, Palette, Frame, Armchair, ClipboardCheck, ChevronDown, X, HeartHandshake, Compass, ArrowRight, Check, Image, ImagePlus, ArrowLeft, Trash2, Plus } from "lucide";

/** Render the shared Atelier icons from the installed Lucide library. */
export function initAtelierIcons(): void {
  createIcons({ icons: { Heart, Images, Scaling, Palette, Frame, Armchair, ClipboardCheck, ChevronDown, X, HeartHandshake, Compass, ArrowRight, Check, Image, ImagePlus, ArrowLeft, Trash2, Plus }, attrs: { "stroke-width": 1, "aria-hidden": "true" } });
}
