// How a held-back photo is described (client-safe). Newsletters keep the
// wording they always had.
import type { DesignPhotoUse } from "@/lib/email-design/model";

export const PERMISSION_WORD: Record<DesignPhotoUse, string> = {
  newsletter: "newsletter photo permission",
  notices: "centre notice photo permission",
};

export const PURPOSE_OF: Record<DesignPhotoUse, string> = {
  newsletter: "image_newsletter",
  notices: "image_centre_notices",
};

export type BlockedPhoto = { photo: number; child: string; text?: string };

export function blockedText(b: BlockedPhoto, use: DesignPhotoUse, now = false): string {
  if (b.text) return b.text;
  return now ? `${b.child} no longer has ${PERMISSION_WORD[use]} (photo ${b.photo}).` : `${b.child} doesn't have ${PERMISSION_WORD[use]} (photo ${b.photo}). Replace or remove that photo.`;
}
