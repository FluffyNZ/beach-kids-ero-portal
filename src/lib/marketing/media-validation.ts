import type { MarketingPlatform } from "@/lib/types";

// What Facebook and Instagram will accept for a post's photo or video, so
// problems are explained before anything is scheduled rather than turning
// up as a failed publish.
//
// Instagram limits are from Meta's IG User Media reference (checked
// November 2026): photos must be JPEG, at most 8 MB, with an aspect ratio
// between 4:5 (portrait) and 1.91:1 (landscape); video is published as a
// Reel — MP4 or MOV, 3 seconds to 15 minutes, at most 300 MB. Meta changes
// these from time to time; if a publish fails with a format error, check
// that page and update the numbers below.

export const IG_MIN_RATIO = 4 / 5; // 0.8 — tallest portrait Instagram accepts
export const IG_MAX_RATIO = 1.91; // widest landscape Instagram accepts
export const IG_MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const IG_MIN_VIDEO_SECONDS = 3;
export const IG_MAX_VIDEO_SECONDS = 15 * 60;
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024; // the marketing-media bucket's own cap (migration 0064)

export type MediaFacts = {
  mediaType: "image" | "video";
  mimeType: string;
  fileSize: number | null;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
};

export type MediaIssueCode =
  | "too_large"
  | "unsupported_type"
  | "ig_not_jpeg"
  | "ig_too_large"
  | "ig_shape"
  | "fb_format"
  | "size_unknown"
  | "fb_tall"
  | "video_length"
  | "video_length_unknown"
  | "ig_reel";

export type MediaIssue = {
  platform: MarketingPlatform | "both";
  level: "error" | "warning";
  code: MediaIssueCode;
  message: string;
  /** True when "Prepare for Instagram" in the editor can fix this. */
  fixableInBrowser?: boolean;
};

const isJpeg = (mime: string) => mime === "image/jpeg" || mime === "image/jpg";

function typeLabel(mime: string) {
  if (isJpeg(mime)) return "JPEG";
  if (mime === "image/png") return "PNG";
  if (mime === "image/webp") return "WEBP";
  if (mime === "video/mp4") return "MP4";
  if (mime === "video/quicktime") return "MOV";
  return mime || "unknown";
}

/** "Portrait · 9:16" — a readable name for a width/height pair. */
export function shapeLabel(width: number | null, height: number | null): string | null {
  if (!width || !height) return null;
  const r = width / height;
  const known: [number, string][] = [
    [1, "1:1"],
    [4 / 5, "4:5"],
    [3 / 4, "3:4"],
    [2 / 3, "2:3"],
    [9 / 16, "9:16"],
    [1 / Math.SQRT2, "A-size page"],
    [5 / 4, "5:4"],
    [4 / 3, "4:3"],
    [3 / 2, "3:2"],
    [16 / 9, "16:9"],
    [1.91, "1.91:1"],
  ];
  const match = known.find(([k]) => Math.abs(k - r) / k < 0.015);
  if (Math.abs(r - 1) < 0.015) return "Square · 1:1";
  const orientation = r < 1 ? "Portrait" : "Landscape";
  const ratio = match ? match[1] : r < 1 ? `1:${(1 / r).toFixed(2)}` : `${r.toFixed(2)}:1`;
  return `${orientation} · ${ratio}`;
}

export function mediaIssues(media: MediaFacts, platforms: MarketingPlatform[]): MediaIssue[] {
  const issues: MediaIssue[] = [];
  const ig = platforms.includes("instagram");
  const fb = platforms.includes("facebook");

  if (media.fileSize !== null && media.fileSize > MAX_UPLOAD_BYTES) {
    issues.push({ platform: "both", level: "error", code: "too_large", message: "This file is larger than the 100 MB upload limit." });
  }

  if (media.mediaType === "image") {
    if (!isJpeg(media.mimeType) && media.mimeType !== "image/png" && media.mimeType !== "image/webp") {
      issues.push({ platform: "both", level: "error", code: "unsupported_type", message: `${typeLabel(media.mimeType)} images can't be posted. Use a JPEG.` });
      return issues;
    }
    const hasSize = Boolean(media.width && media.height);
    const ratio = hasSize ? media.width! / media.height! : null;

    if (ig && !isJpeg(media.mimeType)) {
      issues.push({
        platform: "instagram",
        level: "error",
        code: "ig_not_jpeg",
        message: `Instagram only accepts JPEG photos, and this is a ${typeLabel(media.mimeType)}.`,
        fixableInBrowser: true,
      });
    }
    if (ig && media.fileSize !== null && media.fileSize > IG_MAX_IMAGE_BYTES) {
      issues.push({ platform: "instagram", level: "error", code: "ig_too_large", message: "Instagram photos must be 8 MB or smaller.", fixableInBrowser: true });
    }
    if (ig && ratio !== null && (ratio < IG_MIN_RATIO - 0.005 || ratio > IG_MAX_RATIO + 0.005)) {
      issues.push({
        platform: "instagram",
        level: "error",
        code: "ig_shape",
        message:
          ratio < IG_MIN_RATIO
            ? `This image is taller than Instagram allows (${shapeLabel(media.width, media.height)}). Instagram accepts portrait images up to 4:5, so it would refuse this post.`
            : `This image is wider than Instagram allows (${shapeLabel(media.width, media.height)}). Instagram accepts landscape images up to 1.91:1.`,
        fixableInBrowser: true,
      });
    }
    if (fb && media.mimeType === "image/webp") {
      issues.push({
        platform: "facebook",
        level: "error",
        code: "fb_format",
        message: "Facebook's publishing service doesn't list WEBP as a supported photo format. Convert it to JPEG first.",
        fixableInBrowser: true,
      });
    }
    if (!hasSize) {
      issues.push({ platform: "both", level: "warning", code: "size_unknown", message: "Earlydesk couldn't read this image's size, so its shape hasn't been checked." });
    } else if (fb && ratio !== null && ratio < IG_MIN_RATIO) {
      issues.push({
        platform: "facebook",
        level: "warning",
        code: "fb_tall",
        message: "Facebook posts the whole image, but may show a shorter crop in the news feed until someone opens it.",
      });
    }
  }

  if (media.mediaType === "video") {
    if (media.mimeType !== "video/mp4" && media.mimeType !== "video/quicktime") {
      issues.push({ platform: "both", level: "error", code: "unsupported_type", message: `${typeLabel(media.mimeType)} video can't be posted. Use MP4.` });
      return issues;
    }
    if (ig) {
      if (media.durationSeconds === null) {
        issues.push({ platform: "instagram", level: "warning", code: "video_length_unknown", message: "Earlydesk couldn't read this video's length. Instagram needs 3 seconds to 15 minutes." });
      } else if (media.durationSeconds < IG_MIN_VIDEO_SECONDS || media.durationSeconds > IG_MAX_VIDEO_SECONDS) {
        issues.push({ platform: "instagram", level: "error", code: "video_length", message: "Instagram videos must be between 3 seconds and 15 minutes long." });
      }
      issues.push({ platform: "instagram", level: "warning", code: "ig_reel", message: "Instagram publishes video as a Reel. Upright 9:16 video fills the screen best." });
    }
  }
  return issues;
}

export type MediaValidationInput = { mediaType: "image" | "video"; mimeType: string; fileSize: number | null; durationSeconds: number | null };
export type MediaValidationResult = { errors: string[]; warnings: string[] };

/** Upload-time check: only refuses files that can never be posted
 * anywhere. Platform-specific problems (e.g. a portrait poster that's too
 * tall for Instagram) are shown in the editor instead, with a fix, rather
 * than blocking the upload. */
export function validateMediaForPlatforms(media: MediaValidationInput, platforms: MarketingPlatform[]): MediaValidationResult {
  const all = mediaIssues({ ...media, width: null, height: null }, platforms);
  return {
    errors: all.filter((i) => i.level === "error" && i.platform === "both").map((i) => i.message),
    warnings: [],
  };
}
