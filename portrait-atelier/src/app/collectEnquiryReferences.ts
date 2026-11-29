
import type { AtelierState } from "./atelierState";
import { isUsingExamplePhotos } from "../screens/photoUpload";
import type { ReferenceType } from "./referenceUploadApi";

export interface EnquiryReference {
  key: string;
  file: File;
  type: ReferenceType;
}

/**
 * Collects original customer photographs for an enquiry.
 *
 * Each photograph receives a stable reference key so
 * upload progress can be restored after a page refresh.
 *
 * Excludes demo images, room photographs and generated previews.
 */
export function collectEnquiryReferences(
  state: AtelierState,
): EnquiryReference[] {
  const references: EnquiryReference[] = [];

  // Demo photographs are for exploration, not submission.
  if (isUsingExamplePhotos()) {
    return references;
  }

  for (const subject of state.portrait.subjects) {
    references.push({
      key: `subject:${subject.id}:main`,
      file: subject.photo,
      type: "pet",
    });

    subject.referencePhotos.forEach((photo, index) => {
      references.push({
        key: `subject:${subject.id}:reference:${index}`,
        file: photo,
        type: "pet",
      });
    });
  }

  if (state.background.customImage) {
    references.push({
      key: "background:custom",
      file: state.background.customImage,
      type: "background",
    });
  }

  if (state.enquiry.additionalBackground) {
    references.push({
      key: "background:additional",
      file: state.enquiry.additionalBackground,
      type: "background",
    });
  }

  return references;
}
