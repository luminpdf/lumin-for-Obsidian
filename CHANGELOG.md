# Changelog

All notable changes to this plugin. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/). Release tags have no `v` prefix.

## [Unreleased]

### Added
- **Edited since upload**: the panel flags uploaded PDFs changed in the vault after they were sent to Lumin. **Upload new version** uploads the current file as a new Lumin document (after a confirmation that preselects the previous location) and points the tracking note at it. Nothing is sent if the contents didn't change. Tracking notes now record the file's size, modification time and SHA-256 at upload.
- **Activity** tab in the Lumin panel: exports, uploads (with where they went), signature requests (signer count only), status changes, cancellations and signed-copy downloads, newest first and grouped by day. Kept on this device only.
- A `README.md` in the tracking folder that explains what the notes are for. It's added with the first upload, or on startup if the folder already has notes, and never overwritten.
- **Export to PDF** (desktop): turn a note into a PDF with a live preview, paper size, orientation, margins, three styles, font size, `///` page breaks, header, footer, page numbers and bookmarks. The PDF is saved next to the note and can be shared to Lumin from the notice. Nothing is sent while exporting.
- Project docs: PRD, information architecture, architecture guide, plan, decision log (D-01–D-20), and an agent guide (`AGENTS.md`, `CLAUDE.md`).
- Integration test against the real Lumin API (`npm run test:integration`). It's skipped unless `LUMIN_API_KEY` is set.

### Changed
- **Clearer panel labels.** Each PDF is labelled **Local** or **Last uploaded on <date>** instead of Offline or Cloud, at the start of the line under its name. Hovering the label says where it was uploaded and that the copy in Lumin is separate (edits don't sync, earlier uploads stay). Hovering **View** says which upload it opens and warns when the file was edited since. Filters are All / Local / Uploaded. Tracking notes record `lumin_uploaded_at`; older notes use this device's Activity log or show **Uploaded**.
- **One verb: Upload.** The command is **Upload PDF**, the PDF menu item **Upload to Lumin**, the window after export **Upload to Lumin?**, and the setting **Confirm before uploading**. The command ID is unchanged.
- Uploading a PDF that was uploaded before from this device (for example after deleting its tracking note) always asks first, even with confirmation off, and warns that it creates another copy in Lumin. Deleting a tracking note shows a notice that the copy in Lumin wasn't deleted.
- **Sending for signature is switched off for now.** Lumin's signature API is on a paid quota, so the commands (send, refresh status, cancel, download signed copy), the **Send for signature** menu items and the two related settings are hidden, and the plugin makes no request to the signature endpoints. The code stays in place behind one switch (`FEATURES.signing`). Tracking notes from earlier builds keep their status; open the request in Lumin with **View**.
- The Lumin panel's **Files** tab is one list of every PDF, with one line under each: the folder, or the Lumin status and due date. Filter by All / Offline / Cloud. The main button is **Upload** or **View**; other actions are in the ⋯ menu.
- No more `Lumin documents.base` file. Tracking notes record where the document was saved in Lumin (`lumin_location`).
- After Export to PDF, an **Upload to Lumin?** window asks whether to upload the new PDF (instead of a notice). The note menu item is **Export to PDF (Advanced)**.
- The upload confirmation has a **Save to** dropdown: workspace documents, personal documents or any Space in the workspace. The setting is now **Default upload location**, which only preselects it and can be a Space (**Load spaces** button).
- New tracking notes are named `<file> (Lumin).md`, so they no longer look like duplicates of PDFs kept in the same folder. Existing notes keep their names.
- The tracking folder now defaults to `Lumin/Tracking`, so tracking notes and `Lumin documents.base` no longer mix with PDFs kept in `Lumin/`.

### Fixed
- The **Tracking folder** setting no longer mentions a Bases file.
- **Upload new version** no longer says "(no changes found)" for files uploaded before the plugin tracked edits; it can't tell, and now says so in the label's tooltip.


## [0.1.0] - unreleased (MVP on `feat/lumin-plugin-mvp`)

First version. Not yet verified against the live API or published to the community directory.

### Added
- **Lumin panel** in the right sidebar with **Local** (every PDF in the vault, with state and filter) and **Shared workspace** (tracked documents grouped by status) tabs.
- **Connect account** with an API key. The key is verified before saving, stored only in Obsidian secret storage, and removed by **Disconnect account**.
- **Share to workspace**: uploads one PDF to the Lumin workspace (or personal documents) after a confirmation showing file, size and workspace.
- **Send for signature**: form with title, signers (name, email, order), signing order, due date and email heading. A single confirmation lists the upload (for Local files) and every recipient, and it can't be turned off. Local files are uploaded to the workspace and then sent.
- **Cancel signature request**, with confirmation.
- **Refresh status** for one document or all pending requests. Automatic polling runs only while the panel is open and a request is pending, and pauses on a rejected key.
- **Download signed copy** as a new file in a configurable folder. Originals are never overwritten.
- **Tracking notes**: one Markdown note per shared document with `lumin_*` properties. They follow renames and moves and mark deleted originals. A `Lumin documents.base` file groups them by status.
- **Open document on the web** command and panel action.
- File context menu items: **Share to Lumin workspace** and **Send for signature with Lumin**.
- Settings: server (production or sandbox), upload location, confirm before sharing, status check interval, tracking folder, signed copies folder. Settings are searchable on Obsidian 1.13+.
- Readable error notices for network failures, rejected or expired keys, oversized files, rate limiting and server errors. Automatic retry on HTTP 429/503.

### Security and privacy
- No network requests until connected, and then only on a user action or while polling a pending request with the panel open.
- All requests go through one client (`requestUrl`). Every upload needs a single-use confirmation ticket.
- No telemetry, no self-update, unminified bundle, no private APIs.
- The API key is never written to `data.json`, notes or logs. Signer emails are never logged.

### Known limitations
- API keys can only be created by Lumin workspace owners. OAuth isn't supported yet.
- Sending a Shared document uploads its bytes again, because the API has no `document_id` input.
- The Shared workspace tab lists only documents uploaded from this vault.
- The multipart encoding of signer fields is unverified against the live API.
- Mobile hasn't been tested on a device.

[Unreleased]: https://github.com/nhantct-lumin/lumin-for-Obsidian/compare/main...feat/lumin-plugin-mvp
