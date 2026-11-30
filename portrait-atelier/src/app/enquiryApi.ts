import type { AtelierState } from "./atelierState";
import { getFunctionUrl, SUPABASE_PUBLISHABLE_KEY } from "./supabaseConfig";

/**
 * Customer information accepted by our submit-enquiry API.
 *
 * File objects are excluded from this payload.
 * Photographs are uploaded separately.
 */
export interface EnquiryPayload {
  submissionKey: string;
  uploadToken: string;
  expectedReferenceCount: number;
  customerName: string;
  customerEmail: string;
  customerMessage: string;
  website: string;
  portraitChoices: Record<string, unknown>;
}

/**
 * Converts Atelier state into data our backend can accept.
 *
 * The website field is a honeypot used for spam detection.
 */
export function createEnquiryPayload(
  state: AtelierState,
  submissionKey: string,
  uploadToken: string,
  expectedReferenceCount: number,
  website = "",
): EnquiryPayload {
  return {
    submissionKey,
    uploadToken,
    expectedReferenceCount,
    customerName: state.enquiry.name.trim(),
    customerEmail: state.enquiry.email.trim(),
    customerMessage: state.enquiry.message.trim(),
    website,

    portraitChoices: {
      mode: state.mode,

      numberOfPets: state.portrait.numberOfPets,
      representsRealLifeSizes: state.portrait.representsRealLifeSizes,

      subjects: state.portrait.subjects.map((subject) => ({
        id: subject.id,
        name: subject.name,
        position: subject.position,
        scale: subject.scale,
        rotation: subject.rotation,
        layer: subject.layer,
      })),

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

      background: {
        type: state.background.type,
        hasCustomImage: state.background.customImage !== null,
      },

      framing: {
        selectedFrame: state.framing.selectedFrame,
      },

      wantsAdvice: state.enquiry.wantsAdvice,
    },
  };
}

/**
 * Response returned after an enquiry is successfully saved.
 */
export interface EnquiryResponse {
  enquiryId: string;
  uploadToken: string;
  uploadExpiresAt: string;
}

/**
 * Distinguishes server rejections from network failures.
 */
export class EnquiryApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);

    this.name = "EnquiryApiError";
    this.status = status;
  }
}

/**
 * Sends an enquiry to our Supabase Edge Function.
 *
 * Throws an error if the backend cannot save the enquiry.
 */
export async function submitEnquiry(
  payload: EnquiryPayload,
): Promise<EnquiryResponse> {
  const response = await fetch(
    getFunctionUrl("submit-enquiry"),
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: SUPABASE_PUBLISHABLE_KEY,
      },
      body: JSON.stringify(payload),
    },
  );

  if (!response.ok) {
    const message = response.status === 422
      ? "Please check your enquiry details before submitting again."
      : response.status === 409
      ? "This enquiry conflicts with an earlier submission."
      : response.status === 429
      ? "You've sent several enquiries recently. Please try again later. Your portrait choices and photographs are still saved."
      : "Your enquiry could not be sent. Please try again.";

    throw new EnquiryApiError(message, response.status);
  }

  const result: unknown = await response.json();

  if (
    typeof result !== "object" ||
    result === null ||
    !("enquiryId" in result) ||
    typeof result.enquiryId !== "string" ||
    !("uploadToken" in result) ||
    typeof result.uploadToken !== "string" ||
    !("uploadExpiresAt" in result) ||
    typeof result.uploadExpiresAt !== "string"
  ) {
    throw new Error(
      "The enquiry service returned an unexpected response.",
    );
  }

  return {
    enquiryId: result.enquiryId,
    uploadToken: result.uploadToken,
    uploadExpiresAt: result.uploadExpiresAt,
  };
}
