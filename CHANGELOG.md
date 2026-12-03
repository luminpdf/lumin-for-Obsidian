# Changelog

All notable changes to this plugin. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/). Release tags have no `v` prefix.

## [Unreleased]

## [0.1.2] - 2026-12-03

### Changed
- Renamed the plugin to **PDF Export with Live Preview**, with the new ID `pdf-export-live-preview` ([D-30](docs/DECISIONS.md#d-30)). If you installed an earlier build by hand, reinstall it into `.obsidian/plugins/pdf-export-live-preview/` and set your settings and hotkeys again. Your API key stays connected.
- The README now leads with Export to PDF; uploading to Lumin is described after it.

## [0.1.1] - 2026-12-03

### Fixed
- The upload confirmation no longer says the file "leaves your device". It says a copy is uploaded to Lumin and the file in your vault stays as it is.

## [0.1.0] - 2026-12-03

First release.

### Added
- **Lumin panel** in the right sidebar with two tabs.
  - **Files** lists every PDF in the vault, labelled **Local** or **Last uploaded on <date>**, with **Upload** or **View** as the main button and the rest in a ⋯ menu. Filter by All / Local / Uploaded, or search. Tooltips say where a file was uploaded, that the copy in Lumin is separate (no sync), and which upload **View** opens.
  - **Activity** lists exports and uploads, newest first and grouped by day. It's kept on this device only.
- **Connect account** with a Lumin API key. The key is verified before saving, stored only in Obsidian secret storage, and removed by **Disconnect account**.
- **Upload** a PDF (command **Upload PDF**, PDF menu **Upload to Lumin**, or the panel) after a confirmation that shows the file, size and workspace, with **Save to**: workspace documents, personal documents or a Space. Settings hold the default.
- **Edited since upload**: PDFs changed in the vault after upload are flagged. **Upload new version** checks the SHA-256 first and uploads nothing if the contents didn't change.
- Uploading a file that was uploaded before from this device always asks, and warns that it creates another copy in Lumin. Deleting a tracking note shows that the copy in Lumin stays.
- **Export to PDF** (desktop): a note to PDF with a live preview, paper size, orientation, margins, three styles, font size, `///` page breaks, header, footer, page numbers and bookmarks. Nothing is sent while exporting; an **Upload to Lumin?** window follows.
- **Tracking notes** in `Lumin/Tracking/`, one per uploaded PDF, named `<file> (Lumin).md`, with `lumin_*` properties and a `README.md` explaining them. They follow renames and moves and mark deleted originals.
- **Open document on the web** command.
- Readable error notices for network failures, rejected or expired keys, oversized files, rate limiting and server errors. Automatic retry on HTTP 429/503.

### Switched off
- **Sending for signature** (send, status checks, cancel, signed copy) is built and tested but switched off, because Lumin's signature API is on a paid quota ([D-28](docs/DECISIONS.md#d-28)). The plugin makes no request to the signature endpoints.

### Security and privacy
- No network request until you connect, and then only when you act.
- All requests go through one client (`requestUrl`). Every upload needs a single-use confirmation ticket.
- No telemetry, no self-update, unminified bundle, no private APIs.
- The API key is never written to `data.json`, notes or logs.

### Known limitations
- API keys can only be created by Lumin workspace owners. OAuth isn't supported yet.
- No sync: the plugin can't read, replace, list or delete documents in Lumin, so it doesn't see what happens to them after upload.
- The panel lists only documents uploaded from this vault.
- Mobile hasn't been tested on a device. Export to PDF is desktop only.

[Unreleased]: https://github.com/luminpdf/obsidian-pdf-export-live-preview/compare/0.1.2...main
[0.1.2]: https://github.com/luminpdf/obsidian-pdf-export-live-preview/releases/tag/0.1.2
[0.1.1]: https://github.com/luminpdf/obsidian-pdf-export-live-preview/releases/tag/0.1.1
[0.1.0]: https://github.com/luminpdf/obsidian-pdf-export-live-preview/releases/tag/0.1.0
