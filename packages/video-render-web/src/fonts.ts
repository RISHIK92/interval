import { FONTS } from "@interval/video-core";

// Files live in the repo's assets/fonts; hosts copy or serve them under `baseUrl`.
export const FONT_FILES = {
  sans: "outfit-latin-wght-normal.woff2",
  mono: "jetbrains-mono-latin-wght-normal.woff2",
  kalam400: "kalam-400.woff2",
  kalam700: "kalam-700.woff2",
} as const;

// @font-face CSS for the three families. Outfit and JetBrains Mono are variable fonts
// (weight range 100-800); Kalam ships as two static weights.
export function fontFaceCss(baseUrl: string): string {
  const b = baseUrl.replace(/\/+$/, "");
  const face = (family: string, file: string, weight: string) =>
    `@font-face{font-family:"${family}";src:url("${b}/${file}") format("woff2");font-weight:${weight};font-style:normal;font-display:block;}`;
  return [
    face(FONTS.sans, FONT_FILES.sans, "100 900"),
    face(FONTS.mono, FONT_FILES.mono, "100 800"),
    face(FONTS.hand, FONT_FILES.kalam400, "400"),
    face(FONTS.hand, FONT_FILES.kalam700, "700"),
  ].join("\n");
}
