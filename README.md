# Mondial Relay Label Merge

Chrome extension to merge shipping labels onto one A4 sheet.

The extension takes PDF labels from URLs or local files, detects the useful label area, crops it, and lays up to 4 labels on a single A4 page for printing or saving as PDF.

## Features

- Merge up to 4 labels per A4 page
- Supports PDF URL input and local PDF import
- Automatic draft saving while editing
- Full-page mode to avoid Chrome popup auto-close
- Optional setting to open full-page mode by default
- French / English interface toggle
- Timestamped print document title, useful when saving as PDF
- Clear-all button to reset labels and saved draft
- Custom extension icon

## Supported Labels

The crop detection currently handles:

- Mondial Relay / InPost labels
- Leboncoin Mondial Relay labels
- Vinted Mondial Relay labels
- Colissimo labels
- Chronopost / Shop2Shop / Leboncoin labels

The detection uses PDF text when available and visual analysis for barcodes, frames, and printed areas.

## Install In Chrome

1. Open `chrome://extensions/`
2. Enable **Developer mode**
3. Click **Load unpacked**
4. Select this project folder
5. Pin the extension if needed

After code changes, click **Reload** on the extension card in `chrome://extensions/`.

## Usage

1. Open the extension.
2. Add PDF URLs or import PDF files.
3. Optionally add a note for each parcel.
4. Click **Generate A4 sheet**.
5. Check the print preview.
6. Print or save as PDF.

If the popup closes while editing, use **Open full page** or enable the option:

> Open full page when I click the extension

## Development

Install dependencies:

```bash
npm install
```

Build TypeScript:

```bash
npx tsc
```

Main files:

- `popup.html` / `popup.ts`: extension UI
- `print.html` / `print.ts`: print layout and PDF crop detection
- `background.ts`: Chrome action behavior for full-page mode
- `icons/`: extension icons
- `dist/`: compiled JavaScript and bundled PDF.js runtime files

## Project Notes

- Draft data is stored locally with `chrome.storage.local`.
- Imported PDF files are saved in local extension storage as data URLs while they are draft entries.
- Drafts are cleared after successful generation.
- The **Clear all labels** button removes the draft and latest print labels from local storage.

## Repository Hygiene

Ignored from Git:

- `node_modules/`
- `.history/`
- `release/`
- `*.zip`

