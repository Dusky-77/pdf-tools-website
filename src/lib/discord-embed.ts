/**
 * Shared site branding + Discord link-preview helpers.
 *
 * Two separate mechanisms are covered here:
 *
 * 1. Standard unfurl (works for any raw URL pasted into Discord chat):
 *    Open Graph + Twitter tags + `<meta name="theme-color">`.
 *    Rendered by Next.js from `metadata` / `viewport` in `app/layout.tsx`.
 *    Discord supports title, description, site name, a 1200x630 image and
 *    the accent colour — but NOT buttons.
 *
 * 2. Component Embed (rich Container with accent bar, banner and link
 *    buttons): Discord Components V2 Container payload (`type: 17`) exposed
 *    to Discord's crawler through the server-rendered
 *    `<script id="discord:component-embed" type="application/json">` tag in
 *    the page `<head>`. This is NOT a legacy rich embed: it must be a single
 *    Components V2 Container (type 17) with Components V2 children only.
 *    The same container object can also be sent by a bot/webhook in a
 *    Components V2 message (with the IS_COMPONENTS_V2 flag).
 *
 * Docs:
 * - https://docs.discord.com/developers/link-previews/overview
 * - https://docs.discord.com/developers/link-previews/component-embeds
 */

export const SITE_NAME = "PDF Tools & LaTeX";
export const SITE_SHORT_NAME = "PDF Tools";
export const SITE_DESCRIPTION =
  "Split, merge, compress, extract markschemes, compile LaTeX, export SVG and flatten PDFs.";
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://pdf-tools-website-six.vercel.app"
).replace(/\/+$/, "");

/** Matches the app's indigo primary colour (`--primary: 99 102 241`). */
export const THEME_COLOR = "#6366F1";
/** Discord wants a decimal 24-bit integer: 0x6366F1. */
export const DISCORD_ACCENT_COLOR = 0x6366f1;

/**
 * Content hash of `public/og-banner.png`. Bump this whenever the banner image
 * changes so Discord (and other unfurlers) fetch a fresh URL instead of a
 * stale cached copy. The same version is used by metadata, the Component
 * Embed media and `/opengraph-image`.
 */
export const OG_IMAGE_VERSION = "e8acf27092ef";
export const OG_IMAGE_PATH = `/og-banner.png?v=${OG_IMAGE_VERSION}`;
export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;
export const OG_IMAGE_ALT =
  "PDF Tools & LaTeX — split, merge, compress (PDF Shrink), markscheme, SVG, flatten and LaTeX";

export const OG_IMAGE_URL = `${SITE_URL}${OG_IMAGE_PATH}`;
export const OG_IMAGE = {
  url: OG_IMAGE_PATH,
  width: OG_IMAGE_WIDTH,
  height: OG_IMAGE_HEIGHT,
  alt: OG_IMAGE_ALT,
  type: "image/png",
};

/** 5 buttons max per action row (Discord Components V2). */
const linkButton = (label: string, url: string) => ({
  type: 2,
  style: 5,
  label,
  url,
});

/**
 * Discord Components V2 Component Embed payload.
 * Keep under Discord's 3,000-byte payload limit.
 * Top level must be a single Container (type 17). No embeds anywhere.
 */
export const discordComponentEmbed = {
  component: {
    type: 17,
    accent_color: DISCORD_ACCENT_COLOR,
    components: [
      {
        type: 10,
        content: `## **[${SITE_NAME}](${SITE_URL}/)**\n${SITE_DESCRIPTION}`,
      },
      {
        type: 12,
        items: [
          {
            media: { url: OG_IMAGE_URL },
            description: OG_IMAGE_ALT,
          },
        ],
      },
      { type: 14, spacing: 1 },
      {
        type: 1,
        components: [
          linkButton("Split PDF", `${SITE_URL}/split`),
          linkButton("Merge PDF", `${SITE_URL}/merge`),
          linkButton("Markscheme", `${SITE_URL}/markscheme`),
          linkButton("LaTeX", `${SITE_URL}/latex`),
          linkButton("PDF → SVG", `${SITE_URL}/convert`),
        ],
      },
      { type: 14, spacing: 1 },
      {
        type: 1,
        components: [
          linkButton("Flatten PDF", `${SITE_URL}/flatten`),
          linkButton("Compress PDF", `${SITE_URL}/compress`),
          linkButton("Past Papers", `${SITE_URL}/past-papers`),
          linkButton(
            "GitHub",
            "https://github.com/Dusky-77/pdf-tools-website",
          ),
        ],
      },
    ],
  },
};

export const DISCORD_COMPONENT_EMBED_JSON = JSON.stringify(
  discordComponentEmbed,
);
