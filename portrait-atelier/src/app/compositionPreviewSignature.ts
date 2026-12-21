import { atelierState } from "./atelierState";
import { backgroundSelection } from "../screens/backgroundSelection";
import { hasGroundShadow, getGroundShadowSettings, singlePetShadowId } from "./groundShadow";

const COMPOSITION_PREVIEW_VERSION = 3;

/**
 * Identifies the choices used to generate a portrait preview.
 *
 * If any relevant choice changes, the signature changes too.
 * This helps prevent an outdated preview from being submitted.
 *
 * Increment the preview version whenever rendering changes
 * make previously generated previews outdated.
 */
export function getCompositionPreviewSignature(): string {
    const state = atelierState;
    const background = backgroundSelection;

    const singleShadowId = state.portrait.subjects.length === 1
        ? singlePetShadowId(state.portrait.subjects[0].id) : null;

    return JSON.stringify({
        version: COMPOSITION_PREVIEW_VERSION,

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

        originalPhoto: state.portrait.photo
            ? {
                name: state.portrait.photo.name,
                size: state.portrait.photo.size,
                lastModified: state.portrait.photo.lastModified,
            }
            : null,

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
            shadowSettings: getGroundShadowSettings(subject.id),
        })),

        ...(singleShadowId && (background.preference === "neutral" || background.preference === "personal")
            && hasGroundShadow(singleShadowId, false)
            ? { singlePetShadow: getGroundShadowSettings(singleShadowId) } : {}),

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
