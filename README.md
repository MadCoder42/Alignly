# Alignly
Align text left or right (LTR / RTL) for a whole page or a selected section.

**Chrome / Edge / Brave:** open `chrome://extensions`, enable Developer mode, click "Load unpacked", pick this folder.
**Firefox (128+):** open `about:debugging#/runtime/this-firefox`, click "Load Temporary Add-on", pick `manifest.json`.
To publish on Firefox, zip the folder contents and submit to addons.mozilla.org (change the gecko id first).

Default shortcuts: Alt+Shift+S (flip selection), Alt+Shift+E (flip entire page), Alt+Shift+D (reset all). Editable in Settings.

## Auto-detect right-to-left text
Toggle **Detect right-to-left text** in the popup. While it's on, blocks (paragraphs, list items, headings, table cells, text fields, …) written mostly in an RTL script (Arabic, Persian, Hebrew, Syriac, Thaana, N'Ko, …) are set to `direction: rtl`. English lines are left alone, and lines are re-checked as you type or the page changes.

Precedence: a manual left/right choice on a selection always wins (the nearest selected section wins when they are nested); auto-detection wins over the whole-page left/right setting for RTL lines only. `<pre>` / `<code>` blocks are skipped.

## Vazirmatn font
Settings -> Fonts -> **Use Vazirmatn for Persian & Arabic** (on by default). The font is only used on pages where it's relevant: auto-detect is on, or you have right-aligned the page or a section. Left-aligning or resetting switches it off again, and pages where none of that applies are never touched. When active, every Arabic-script character on the page uses Vazirmatn (also a Persian word inside an English line); Latin text keeps the page's own font, and Hebrew is unaffected (Vazirmatn has no Hebrew glyphs).

Vazirmatn (v33.0.3) is bundled unmodified in `fonts/` under the SIL Open Font License 1.1 (`fonts/OFL.txt`).
