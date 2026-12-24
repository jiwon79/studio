# Silent Letters font

Geist Regular with a faded copy of every letter and 1,075 spelling rules (OpenType
contextual substitutions) that choose which copy is drawn. No model and no script:
the fading happens while the browser shapes the text.

| Asset | Role |
| --- | --- |
| `SilentLetters-Regular.woff2` | The font the page loads |
| `SilentLetters-Regular.ttf` | The download for desktop apps; same rules and outlines |
| `OFL.txt` | SIL Open Font License 1.1 (Geist, and this font) |
| `CMUDICT-LICENSE.txt` | Licence of the CMU Pronouncing Dictionary the rules were checked against |
| `og-image.png` | Social preview: the page itself at 1200 × 630, without the controls and footer |

Faded letters use colour 0 of the font's palette, a translucent grey. They do not
follow `color`, so pages set a matching colour with `@font-palette-values`
(see `style.css`).

Do not edit the font files by hand. Change the rules in `scripts/silent-letters/`
and rebuild: see [the rebuild guide](../../../docs/artworks/silent-letters/rebuild-guide.md).
