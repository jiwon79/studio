/** Source material kept beside an artwork's assets that no page requests.
 * Deploying it only fills Vercel's deployment storage, once per deployment.
 * Paths are relative to pages/. */
export const authoringAssets = [
  // Captures the social cards are composed from; pages link to og-image only.
  'cursive/assets/og-artwork.png',
  'cursor-cat/assets/og-artwork.png',
  'line-pull/assets/og-artwork.png',
  'rose-glass/assets/og-artwork.png',
  'smile-flower/assets/og-artwork.png',
  'soft-forms/assets/og-artwork.png',
  // Typeface used while composing those cards.
  'cursor-cat/assets/PretendardVariable.woff2',
  'rose-glass/assets/PretendardVariable.woff2',
  'smile-flower/assets/PretendardVariable.woff2',
  // Blender scenes and the full models; the page loads the *-web.glb exports.
  'smile-flower/assets/flower.blend',
  'smile-flower/assets/smiley.blend',
  'smile-flower/assets/flower.glb',
  'smile-flower/assets/smiley.glb',
  // References the artworks were measured against.
  'body-echo/assets/figure-source.png',
  'body-echo/assets/reference-display.png',
  'body-echo/assets/reference.mp4',
  'color-text/assets/reference.mp4',
  'line-pull/assets/reference-screen-texture.webp',
  // The runway page bundles what it needs from these.
  'runway-walk/assets/quality/manifest.json',
  'runway-walk/assets/quality/provenance.json',
  'runway-walk/assets/quality-avif/manifest.json',
  'runway-walk/assets/quality-fallback/manifest.json',
  'runway-walk/assets/quality-original/manifest.json',
] as const;
