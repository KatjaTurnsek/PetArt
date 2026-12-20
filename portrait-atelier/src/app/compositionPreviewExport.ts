import { toBlob } from "html-to-image";
import { rasterizeFramePreview } from "./compositionPreviewRaster";
import { atelierState } from "./atelierState";
import { drawMultiPetComposition, preparePetCutout } from "./multiPetPreview";

/**
 * Prepares a transparent artwork layer for a multi-pet portrait.
 *
 * Uses the same cached cutouts and composition renderer
 * as the customer's Atelier preview.
 *
 * Background and decorative framing are added separately.
 */
export async function renderMultiPetArtwork(
    width: number,
    height: number,
): Promise<HTMLCanvasElement> {
    const subjects = atelierState.portrait.subjects;

    if (subjects.length < 2) {
        throw new Error(
            "Multi-pet artwork requires at least two pets.",
        );
    }

    if (
        !Number.isFinite(width) ||
        !Number.isFinite(height) ||
        width < 1 ||
        height < 1
    ) {
        throw new Error("Invalid composition dimensions.");
    }

    // Reuse prepared pet cutouts whenever available.
    // Missing cutouts are prepared before rendering.
    for (const subject of subjects) {
        await preparePetCutout(subject);
    }

    const canvas = drawMultiPetComposition(
        Math.round(width),
        Math.round(height),
    );

    if (!canvas) {
        throw new Error(
            "The pet composition could not be rendered.",
        );
    }

    return canvas;
}

/**
 * Requests a fresh frame render and waits for it to finish.
 * Rejects if the frame cannot be prepared.
 */
function waitForFrameRender(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => {
            cleanup();
            reject(new Error("The selected frame could not be prepared."));
        }, 10000);

        function cleanup(): void {
            window.clearTimeout(timeout);
            document.removeEventListener(
                "atelier:frame-rendered",
                onFrameRendered,
            );
        }

        function onFrameRendered(): void {
            cleanup();
            resolve();
        }

        document.addEventListener(
            "atelier:frame-rendered",
            onFrameRendered,
        );

        // Refresh only the decorative frame without rebuilding the artwork.
        // The listener is registered first so we cannot miss the event.
        document.dispatchEvent(
            new Event("atelier:frame-render-requested"),
        );
    });
}

/**
 * Captures the customer's assembled portrait preview,
 * including the selected background and decorative frame.
 *
 * The source is the existing Step 5 visualiser.
 * Nothing is uploaded or submitted by this function.
 */
export async function captureCompositionPreview(): Promise<Blob> {
    const visualiser = document.querySelector<HTMLElement>(
        "#frame-visualiser",
    );

    if (!visualiser) {
        throw new Error("Portrait preview could not be found.");
    }

    if (
        visualiser.getBoundingClientRect().width === 0 ||
        visualiser.getBoundingClientRect().height === 0
    ) {
        throw new Error(
            "Open the framing preview before capturing the composition.",
        );
    }

    // Ensure the current artwork and selected frame
    // have finished rendering before exporting.
    await waitForFrameRender();

    // Allow pending layout and canvas drawing to settle.
    await new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
            requestAnimationFrame(() => resolve());
        });
    });

    // iOS uses the prepared raster layers directly, avoiding foreignObject
    // rendering and large temporary SVG images. Desktop keeps the existing export.
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (ios) {
        // Do not fall back to SVG foreignObject on iOS: it can return a
        // valid but empty PNG even when the displayed photograph is correct.
        return rasterizeFramePreview(visualiser);
    }

    try {
        const blob = await toBlob(visualiser, {
            pixelRatio: 2,
            backgroundColor: "#ffffff",
            cacheBust: false,
            filter: (node) => !(node instanceof HTMLElement) ||
                (!node.hidden && getComputedStyle(node).display !== "none"),
        });
        if (!blob || blob.size === 0) throw new Error("The composition preview could not be exported.");
        return blob;
    } catch {
        return rasterizeFramePreview(visualiser);
    }
}
