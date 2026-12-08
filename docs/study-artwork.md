# Study illustration

## User-supplied artwork integration — September 16, 2026

The originals in `assets/` now supply three decorative placements:

- `learninig-zone.jpeg`: the home page's continue-learning card.
- `train.jpeg`: the library header, with the lesson controls below it.
- `background.jpeg`: the notebook header, library/playlist/catalog cards,
  daily-learning cards, and a subtler treatment on individual lesson rows.

`apps/web/src/lib/artwork.ts` imports the originals directly so Vite includes
fingerprinted assets in production. No image files were regenerated or modified.
The headers use real HTML for readable Hebrew, empty decorative alt text,
container-responsive layouts, and theme-specific image opacity. The travel
illustration communicates the project's atmosphere, not current mobile-app
availability. The flight and marketing images remain available for future use.

Cards and lesson rows share `paperSurfaceStyle` and the `.paper-surface` styles.
The paper is a non-interactive CSS decoration behind the existing content;
titles, progress, actions, and the independent RTL lesson numbers stay as HTML.
Full lesson cards crop the artwork to its quiet central paper texture and use a
responsive CSS bookmark, inset gold frame, metadata header, and contained
progress footer. Compact rows use an even subtler center crop, while dark mode
reduces texture opacity for readability.

## Jewish identity revision

Edited with the built-in image generation tool at the user's request. The active illustration includes gold Stars of David, a folded tallit and a silver yad. Original generated output: `/Users/moshearus/.codex/generated_images/01a086ff-033c-7a91-875a-ccc8188e040c/exec-e912a089-9fcf-44b8-9b98-ba38223c7d7c.png`.

Exact edit prompt:

> Edit this existing decorative illustration for a Hebrew Torah study app. Preserve its elegant gouache/ink painting style, warm ivory paper background, deep navy book bindings, antique gold palette and close still-life composition. Make its Jewish identity unmistakable: replace ALL generic floral gold ornaments on the visible book spines with clearly recognizable gold six-pointed Stars of David made from TWO interlocking equilateral triangles, not five-point stars or flowers. Include one especially clear large Star of David centered on the front-facing navy binding, within the central 60 percent of the image so it remains recognizable in a square crop. Add a small folded ivory tallit with two restrained navy woven stripes and a few fine tzitzit threads beside the books, and a slender silver Torah pointer (yad) resting diagonally beside the open volume. Keep the open study book and the two closed books the central focus. The abstract lines on the pages remain unreadable. No readable lettering, no divine names, no people, no candles, no crosses, no logos, no UI elements. Warm, authentic Jewish beit midrash atmosphere, refined and uncluttered.

## Initial illustration

- Current app asset: `apps/web/public/images/study-books-jewish.png`
- Previous illustration retained at `apps/web/public/images/study-books.png`.
- Created with the built-in image generation tool, September 9, 2026.
- Original retained at `/Users/moshearus/.codex/generated_images/01a086ff-033c-7a91-875a-ccc8188e040c/exec-719c07a2-957c-46ab-b819-8658401c0d77.png`.
- Decorative artwork, not a reproduction of a specific sefer or an authentic source page. The app uses empty alt text because the image conveys no additional learning content.

Exact generation prompt:

> Use case: illustration-story. Asset type: decorative illustration for a desktop Hebrew Torah study application's continue-learning card. Create a refined editorial gouache and ink still life: one open antique study book with subtly abstract unreadable lines on ivory pages, two closed navy-bound books beneath it, a slender muted gold ribbon bookmark, on a warm cream background #f6f3ec. Close composition, landscape 3:2. Quiet library atmosphere, soft daylight from upper left, delicate paper texture, rich midnight navy #17263d and muted antique gold #c08a2e. Book occupies center, generous cream negative space around it. No people, no readable text, no letters or religious inscriptions, no logos, no candles, no photo-realistic fake book cover. Elegant restrained painted artwork, not a UI screenshot. Save the generated image for use in the project.
