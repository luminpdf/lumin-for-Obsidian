# Lumin for Obsidian

Work with PDFs in your vault. Turn notes into PDFs and, when you choose to, upload them to your Lumin workspace.

> **Sending for signature is switched off in this version.** The feature is built, but Lumin's signature API is on a paid quota, so it stays hidden until there's a clear plan for it. See [Signing (switched off)](#signing-switched-off).

The plugin keeps two zones apart:

| Zone | What it means |
|------|---------------|
| **Local** | The PDF is a file in your vault. Nothing in this zone makes a network request. |
| **Shared workspace** | The PDF was uploaded to your Lumin workspace by you. |

A file moves from Local to Shared only when you choose **Upload** and confirm. There is no background sync and no vault scanning. Your originals are never overwritten.

## Disclosures

- **Account required.** You need a Lumin account and an API key. API keys are created in Lumin under **Settings → Developer settings → API keys**, and only workspace owners can create them.
- **Payment.** The plugin is free. Lumin itself has free and paid plans. Upload size limits depend on your Lumin plan: 20 MB on free plans, 200 MB on paid plans. Some Lumin features may need a paid plan.
- **Network use.** The plugin talks only to Lumin, and only when you act:

  | Host | Why |
  |------|-----|
  | `api.luminpdf.com` | Check your API key and workspace, list your Spaces, upload documents. |
  | `api-sandbox.luminpdf.com` | The same, only if you switch **Server** to *Sandbox* in settings (for testing). |

- **Which files are sent to Lumin, and when** (a copy is uploaded; the file in your vault stays as it is):
  - **Upload**: the one PDF you picked, after you confirm. You can turn this confirmation off in settings, except after an export, for a new version, and for a file that was uploaded before.
  - **Never sent**: your notes, tracking notes, other files and vault structure.
  - **Export to PDF** runs entirely on your device and sends nothing. The PDF is saved in your vault; sharing it to Lumin is a separate step that you choose.
- **No telemetry.** The plugin collects no usage data and does not update itself.
- **Your API key** is stored in Obsidian's secret storage on this device. It is never written to your vault or to the plugin's `data.json`. **Disconnect account** removes it.

## Getting started

1. Install the plugin and enable it.
2. Run **Lumin: Connect account** and paste your API key. The plugin checks the key before saving it.
3. Open the Lumin panel from the ribbon icon or **Lumin: Open panel**.

## Panel

The panel has two tabs.

**Files**: one list of every PDF in your vault, newest activity first. Filter by **All**, **Local** or **Uploaded**, or search by name.

- **Local · <folder>**: only in this vault. Main button: **Upload** (asks you to connect first if needed, then the usual confirmation with **Save to**).
- **Last uploaded on <date>**: a copy was uploaded to Lumin on that date, plus **Edited since upload** if the file changed afterwards. Main button: **View** opens that copy; hover it to see which upload it is. Notes from older versions may show just **Uploaded** when the date wasn't recorded.

Hover the label for details. The copy in Lumin is separate: edits on either side don't sync, and each upload or new version adds another document in Lumin.
- **⋯** has the rest: open the PDF, upload a new version, open the tracking note.

Uploaded documents whose local file was deleted stay in the list, struck through.

**Activity**: what the plugin did, newest first and grouped by day: exports and uploads (and where to). It's kept on this device only; clear it with the bin icon.

### Does an edit on one side sync to the other?

No. Uploading makes a one-time copy in Lumin. Lumin's API has no way to download or replace a document's content, so edits you make in Lumin don't come back to the vault, and edits to the vault PDF after uploading don't reach Lumin.

What the plugin does instead: if you edit a PDF after uploading it, the panel marks it **Edited since upload**. Select the upload icon (or **⋯ → Upload new version**) to upload the current file as a new Lumin document; the panel then links to the new one, and the earlier document stays in Lumin until you delete it there. If the file's contents didn't actually change, nothing is uploaded.

### The tracking folder

The plugin keeps one small note per uploaded PDF in the tracking folder (default `Lumin/Tracking`) and a `README.md` that explains them. The notes are how the plugin remembers which PDFs are in Lumin, since Lumin's API can't list your documents. Deleting a note makes its PDF show as Local again (the plugin tells you); nothing is deleted in Lumin. If you then upload the PDF again, the confirmation warns that it was uploaded before, because that creates a second copy in Lumin. This uses the Activity log, so it only knows about uploads from this device.

## Commands

| Command | Does |
|---------|------|
| Connect account / Disconnect account | Save or remove your API key |
| Upload PDF | Upload the active PDF to Lumin |
| Open document on the web | Open the document in Lumin |
| Open panel | Show the Lumin panel |
| Export note to PDF | Open the export window for the active note (desktop only) |

Right-clicking a PDF also offers **Upload to Lumin**. Right-clicking a note offers **Export to PDF (Advanced)**.

## Signing (switched off)

Sending a PDF for signature, checking its status, canceling the request and downloading the signed copy are built and tested, but **switched off in this version**: Lumin's signature API is on a paid quota, and the feature waits for a clearer plan ([D-28](docs/DECISIONS.md#d-28)).

While it's off:

- There is no signing command, menu item, panel action or setting, and the plugin makes no request to Lumin's signature endpoints.
- Tracking notes from an earlier build keep their signature properties and show their last known status. It is no longer refreshed. Open the request in Lumin with **View** to check or cancel it.
- Signed copies you already downloaded stay in your vault.

For developers: the switch is `FEATURES.signing` in `src/shared/features.ts`.

## Export to PDF

Turn a note into a PDF, for example a contract you wrote in Markdown, then share it to Lumin. Desktop only.

- **Live preview** of the real pages on the right, updated as you change options.
- **Page**: paper size (A4, Letter, Legal, A5, A3), portrait or landscape, margins (normal, narrow, wide).
- **Text**: three styles (clean, formal serif for contracts, compact), font size, title from the file name, hide or show properties.
- **Page breaks**: type `///` on its own line, or start a new page before every level-1 heading.
- **Header and footer**: your own text, and page numbers with `{{current}}`, `{{total}}` and `{{title}}`.
- **Bookmarks**: a PDF outline built from the headings.

The PDF is saved next to the note as `<note>.pdf` (or `<note> 2.pdf`; nothing is overwritten) and shows up in the Lumin panel as Local. An **Upload to Lumin?** window then asks whether to upload it now (with **Save to**), or **Not now**. If you aren't connected, it offers to connect first. The options you pick are remembered for the next export.

Images stored in the vault are included. Images from the web are left out (shown as `[Image not included]`), because exporting doesn't use the network.

## Tracking notes

Every document that has left the Local zone gets a Markdown note in the tracking folder (default `Lumin/Tracking/`). It has these properties:

| Property | Meaning |
|----------|---------|
| `lumin_source` | Link to the original PDF |
| `lumin_status` | `shared`. Notes from when signing was on may also have `signing`, `signed`, `rejected`, `canceled`, `expired` or `failed` |
| `lumin_api_status` | The raw status from Lumin |
| `lumin_document_id`, `lumin_workspace_id`, `lumin_signature_request_id` | Lumin identifiers |
| `lumin_title`, `lumin_expires` | Signature request title and due date (signing, switched off) |
| `lumin_uploaded_at` | When the file was last uploaded (shown as **Last uploaded on …**) |
| `lumin_location` | Where it was saved in Lumin (workspace, personal documents or a Space) |
| `lumin_url` | Link to open it on the web |
| `lumin_signed_copy` | Link to the downloaded signed copy (signing, switched off) |
| `lumin_updated` | Last update by the plugin |
| `lumin_source_missing` | `true` if you deleted the original PDF |

The notes stay readable if you remove the plugin. Deleting a tracking note returns its PDF to Local. It does not delete anything from Lumin. Renaming or moving a PDF updates its note.

## Limitations

- Sharing works on PDF files. Notes can be turned into PDFs with **Export to PDF** (desktop only), which uses Electron's print engine because Obsidian has no public export API.
- Uploaded documents in the panel are the ones uploaded through this plugin. Lumin's API has no endpoint for listing workspace documents.
- The plugin can't see what happens to a document in Lumin after upload (edits, moves, deletion). Lumin's API has no endpoint to read a document.

## Development

```bash
npm install
npm run dev      # watch build into main.js
npm test         # unit tests with mocked HTTP
npm run lint     # eslint-plugin-obsidianmd and zone-boundary rules
npm run build    # type check and production bundle
```

Architecture rules, enforced by lint and tests:

- `src/local/` and `src/shared/` never import from `src/cloud/` and never use network APIs.
- `src/cloud/luminClient.ts` is the only file that makes HTTP requests (through Obsidian's `requestUrl`).
- Every upload needs a single-use ticket issued by `src/cloud/uploadGate.ts` after the user confirms.

See [`docs/`](docs/README.md): PRD, information architecture, architecture, plan, decisions, research and testing. Contributors start with [`AGENTS.md`](AGENTS.md).

## License

[MIT](LICENSE)
