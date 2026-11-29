import { atelierState } from "./atelierState";
import { backgroundSelection } from "../screens/backgroundSelection";
import { hasGroundShadow } from "./groundShadow";

/**
 * Identifies the choices used to generate a portrait preview.
 *
 * If any relevant choice changes, the signature changes too.
 * This helps prevent an outdated preview from being submitted.
 */
export function getCompositionPreviewSignature(): string {
    const state = atelierState;
    const background = backgroundSelection;

    return JSON.stringify({
        canvas: {
            shape: state.canvas.shape,
            width: state.canvas.width,
            height: state.canvas.height,
            sizeId: state.canvas.sizeId,
        },

        composition: {
            zoom: state.composition.zoom,
            offsetX: state.composition.offsetX,
            offsetY: state.composition.offsetY,
        },

        pets: state.portrait.subjects.map((subject) => ({
            id: subject.id,
            photo: {
                name: subject.photo.name,
                size: subject.photo.size,
                lastModified: subject.photo.lastModified,
            },
            position: subject.position,
            scale: subject.scale,
            rotation: subject.rotation,
            layer: subject.layer,
            groundShadow: hasGroundShadow(subject.id),
        })),

        background: {
            preference: background.preference,
            tone: background.tone,
            blurStrength: background.blurStrength,
            blurFade: background.blurFade,
            backgroundZoom: background.backgroundZoom,
            backgroundX: background.backgroundX,
            backgroundY: background.backgroundY,
            photo: background.photo
                ? {
                    name: background.photo.name,
                    size: background.photo.size,
                    lastModified: background.photo.lastModified,
                }
                : null,
        },

        framing: {
            selectedFrame: state.framing.selectedFrame,
        },
    });
}
