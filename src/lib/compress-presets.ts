/** Shared compressor presets/settings (client-safe, no server imports). */

export type CompressProfile = "lossless" | "balanced" | "aggressive" | "screen" | "printer";

export type CompressSettings = {
  profile: CompressProfile;
  jpegQuality: number | null;
  maxDpi: number | null;
  grayscale: boolean;
  stripMetadata: boolean;
  stripAttachments: boolean;
  linearize: boolean;
};

export type ProfilePreset = {
  label: string;
  badge?: string;
  blurb: string;
  jpegQuality: number | null;
  maxDpi: number | null;
  stripMetadata: boolean;
  stripAttachments: boolean;
  usesImages: boolean;
};

export const PROFILES: Record<CompressProfile, ProfilePreset> = {
  lossless: {
    label: "Lossless",
    badge: "Safe",
    blurb: "Rebuilds object streams and Flate compression. No image recompression.",
    jpegQuality: null,
    maxDpi: null,
    stripMetadata: false,
    stripAttachments: false,
    usesImages: false,
  },
  balanced: {
    label: "Balanced",
    badge: "Recommended",
    blurb: "Structure pass plus JPEG q82 and a 150 DPI cap on oversized images.",
    jpegQuality: 82,
    maxDpi: 150,
    stripMetadata: false,
    stripAttachments: false,
    usesImages: true,
  },
  aggressive: {
    label: "Aggressive",
    badge: "Smallest",
    blurb: "Ghostscript /ebook pass plus structure; strips metadata and attachments.",
    jpegQuality: 70,
    maxDpi: 120,
    stripMetadata: true,
    stripAttachments: true,
    usesImages: true,
  },
  screen: {
    label: "Screen",
    blurb: "Ghostscript /screen (~72 DPI) for on-screen reading; strips metadata.",
    jpegQuality: 60,
    maxDpi: 72,
    stripMetadata: true,
    stripAttachments: true,
    usesImages: true,
  },
  printer: {
    label: "Printer",
    blurb: "Ghostscript /printer (~300 DPI) for print-quality shrink.",
    jpegQuality: 85,
    maxDpi: 300,
    stripMetadata: false,
    stripAttachments: false,
    usesImages: true,
  },
};

export const PROFILE_ORDER: CompressProfile[] = [
  "lossless",
  "balanced",
  "aggressive",
  "screen",
  "printer",
];

export const DPI_PRESETS = [72, 120, 150, 200, 300];

export function isCompressProfile(value: unknown): value is CompressProfile {
  return typeof value === "string" && value in PROFILES;
}

/** Fresh settings object for a profile preset (all per-file overrides reset). */
export function presetSettings(profile: CompressProfile): CompressSettings {
  const p = PROFILES[profile];
  return {
    profile,
    jpegQuality: p.jpegQuality,
    maxDpi: p.maxDpi,
    grayscale: false,
    stripMetadata: p.stripMetadata,
    stripAttachments: p.stripAttachments,
    linearize: false,
  };
}

/**
 * True when a file's settings still match the auto-detected profile's defaults
 * (nothing manually overridden), so the UI can show the "Auto" indicator.
 */
export function isAutoSettings(
  settings: CompressSettings,
  recommended: CompressProfile | null | undefined
): boolean {
  if (!recommended || !isCompressProfile(recommended)) return false;
  const p = presetSettings(recommended);
  return (
    settings.profile === p.profile &&
    settings.jpegQuality === p.jpegQuality &&
    settings.maxDpi === p.maxDpi &&
    settings.grayscale === p.grayscale &&
    settings.stripMetadata === p.stripMetadata &&
    settings.stripAttachments === p.stripAttachments &&
    settings.linearize === p.linearize
  );
}

export const DEFAULT_COMPRESS_SETTINGS: CompressSettings = presetSettings("balanced");
