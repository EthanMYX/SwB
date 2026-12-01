# Mark margin spec

This spec covers every round mark in `site/public/avatars`. The hero, the picker and the console all use these files. `pnpm check:margins` measures each file and fails CI when a mark is outside the spec. `node scripts/mark-margins.mjs --fix <file>` re-cuts a mark to the spec. The numbers live in `site/lib/mark-margins.json`.

## Measurement

The script reads each mark at 256 px and applies the CSS circle clip. The tile colour is the median colour of the ring between 93% and 98.5% of the radius. Ink is every opaque pixel inside the circle that differs from the tile colour by more than the class threshold. Size is the longest side of the ink bounding box, as a fraction of the tile diameter. Density is the ink area divided by the bounding box area.

## Glyph on tile

The mark is a glyph on a flat tile colour. Most marks are this class.

The target size is 60% of the diameter, with an optical correction of 3% per unit of density around 0.5. Dense, square glyphs sit smaller and open, thin glyphs sit larger. The target is clamped to 56% to 64%. The tolerance is 1.5 points. The colour threshold is 48.

## Full-bleed brand art

The mark is brand art on its own brand background, such as a gradient. This covers Amp, Herdr, Maestro, Rex and the Capy Captain mark.

The art is inset to 74% of the diameter on its own background. The tolerance is 5 points. The colour threshold is 140, so the gradient counts as background.

## Picker size

The picker shows marks at 24 px on phones and 28 px on wider screens. `sizes` in the JSON lists those sizes. The script also measures each mark at twice each size and fails a mark that drifts from its target there. `files` adds marks outside `site/public/avatars` that the picker and the hero show.

## Re-cutting

A re-cut scales the whole mark around the centre of its ink box. To shrink a mark, the script pads it with the tile colour. To enlarge one, it crops. It then clips the result to a circle. Colours are unchanged. After a re-cut, update `mark-tones.json` with `node scripts/mark-tones.mjs`. For a mark that is also bundled in `src/switchboard/slack/avatars`, copy the file there and update `SHA256SUMS` and `docs/inventory.json`. Regenerate the `-96.webp` copies for ChatGPT, Codex and Claude Code too.

## Platform marks

Slack, Discord, Telegram, WeChat ClawBot, Matrix, Feishu and Lark, iMessage, GitHub, Webhooks and the MCP client mark are SVG glyphs on a rounded tile. The script rasterizes each source and measures its ink box. It checks the ink box at the glyph scale in `platform.scale` against the glyph target. `MarkTile` and the Connect picker read the same scale, so a fix in the JSON changes the rendered size.

## Kept out of the set

`gemini.png` stays only for the `gemini` agent label in the console. Antigravity CLI replaces Gemini CLI, so the spec skips it, and the picker and sheet leave it out. The `-96.webp` files are derived copies.

