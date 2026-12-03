# PDF Export with Live Preview

Turn any note into a clean, print-ready PDF while you watch the real pages update. Choose paper size, margins, style, headers, footers, page breaks and bookmarks, then keep every PDF in your vault in one panel. When you want to share or sign a PDF, upload it to [Lumin](https://www.luminpdf.com) in one step.

- **Export to PDF with a live preview**: see the actual pages as you change options. Runs on your device and sends nothing.
- **Page setup**: A4, Letter, Legal, A5 or A3, portrait or landscape, and normal, narrow or wide margins.
- **Styles**: clean, formal serif (good for contracts) or compact, with your choice of font size.
- **Page breaks, header, footer and page numbers**: `///` for a new page, `{{current}}`, `{{total}}` and `{{title}}` in headers and footers.
- **Bookmarks**: a PDF outline built from your headings.
- **PDF panel**: every PDF in your vault in one list, with search and filters.
- **Upload to Lumin (optional)**: send a PDF to your Lumin workspace, personal documents or a Space, only when you choose and after you confirm.

## Export to PDF

Desktop only. Run **Export note to PDF** from the command palette, or right-click a note and choose **Export to PDF (Advanced)**.

| Option | Choices |
|--------|---------|
| **Live preview** | The real pages on the right, updated as you change options |
| **Page** | Paper size (A4, Letter, Legal, A5, A3), portrait or landscape, margins (normal, narrow, wide) |
| **Text** | Three styles (clean, formal serif, compact), font size, title from the file name, show or hide properties |
| **Page breaks** | Type `///` on its own line, or start a new page before every level-1 heading |
| **Header and footer** | Your own text, and page numbers with `{{current}}`, `{{total}}` and `{{title}}` |
| **Bookmarks** | A PDF outline built from the headings |

The PDF is saved next to the note as `<note>.pdf` (or `<note> 2.pdf`; nothing is overwritten). The options you pick are remembered for the next export.

Images stored in the vault are included. Images from the web are left out (shown as `[Image not included]`), because exporting doesn't use the network.

After the export, a window asks whether to upload the PDF to Lumin now, or **Not now**. Exporting works without a Lumin account.

## PDF panel

Open it from the ribbon icon or with **Open panel**. It has two tabs.

**Files**: every PDF in your vault in one list, newest activity first. Filter by **All**, **Local** or **Uploaded**, or search by name.

- **Local · <folder>**: only in this vault. Main button: **Upload**.
- **Last uploaded on <date>**: a copy was uploaded to Lumin on that date, plus **Edited since upload** if the file changed afterwards. Main button: **View** opens that copy; hover it to see which upload it is. Notes from older versions may show just **Uploaded** when the date wasn't recorded.
- **⋯** has the rest: open the PDF, upload a new version, open the tracking note.

Hover a label for details. Uploaded documents whose local file was deleted stay in the list, struck through.

**Activity**: what the plugin did, newest first and grouped by day: exports and uploads (and where to). It's kept on this device only; clear it with the bin icon.

## Upload to Lumin

Uploading is optional and needs a Lumin account. It's the only feature that uses the network.

1. Run **Connect account** and paste your Lumin API key. The plugin checks the key before saving it.
2. Choose **Upload** in the panel, run **Upload PDF**, or right-click a PDF and choose **Upload to Lumin**.
3. Confirm. The confirmation shows the file, its size and where it goes (**Save to**: workspace documents, personal documents or a Space).

A file is uploaded only when you choose **Upload** and confirm. There is no background sync and no vault scanning. Your originals are never overwritten.

### Does an edit on one side sync to the other?

No. Uploading makes a one-time copy in Lumin. Lumin's API has no way to download or replace a document's content, so edits you make in Lumin don't come back to the vault, and edits to the vault PDF after uploading don't reach Lumin.

If you edit a PDF after uploading it, the panel marks it **Edited since upload**. Select the upload icon (or **⋯ → Upload new version**) to upload the current file as a new Lumin document; the panel then links to the new one, and the earlier document stays in Lumin until you delete it there. If the file's contents didn't actually change, nothing is uploaded.

### Tracking notes

The plugin keeps one small note per uploaded PDF in the tracking folder (default `Lumin/Tracking/`), plus a `README.md` that explains them. The notes are how the plugin remembers which PDFs are in Lumin, since Lumin's API can't list your documents.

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

The notes stay readable if you remove the plugin. Renaming or moving a PDF updates its note. Deleting a note makes its PDF show as Local again; nothing is deleted in Lumin. If you then upload the PDF again, the confirmation warns that it was uploaded before, because that creates a second copy in Lumin.

## Disclosures

- **Account.** Export to PDF and the panel work without an account. Uploading needs a Lumin account and an API key. API keys are created in Lumin under **Settings → Developer settings → API keys**, and only workspace owners can create them.
- **Payment.** The plugin is free. Lumin has free and paid plans. Upload size limits depend on your Lumin plan: 20 MB on free plans, 200 MB on paid plans.
- **Network use.** Export to PDF never uses the network. The plugin talks only to Lumin, and only when you connect or upload:

  | Host | Why |
  |------|-----|
  | `api.luminpdf.com` | Check your API key and workspace, list your Spaces, upload documents. |
  | `api-sandbox.luminpdf.com` | The same, only if you switch **Server** to *Sandbox* in settings (for testing). |

- **Which files are sent to Lumin, and when** (a copy is uploaded; the file in your vault stays as it is):
  - **Upload**: the one PDF you picked, after you confirm. You can turn this confirmation off in settings, except after an export, for a new version, and for a file that was uploaded before.
  - **Never sent**: your notes, tracking notes, other files and vault structure.
- **No telemetry.** The plugin collects no usage data and does not update itself.
- **Your API key** is stored in Obsidian's secret storage on this device. It is never written to your vault or to the plugin's `data.json`. **Disconnect account** removes it.

## Commands

| Command | Does |
|---------|------|
| Export note to PDF | Open the export window for the active note (desktop only) |
| Open panel | Show the PDF panel |
| Upload PDF | Upload the active PDF to Lumin |
| Open document on the web | Open the uploaded copy in Lumin |
| Connect account / Disconnect account | Save or remove your Lumin API key |

Right-clicking a note offers **Export to PDF (Advanced)**. Right-clicking a PDF offers **Upload to Lumin**.

## Limitations

- Export to PDF is desktop only. It uses Electron's print engine because Obsidian has no public export API.
- Uploading works on PDF files. Export a note first to upload it.
- The panel shows as uploaded only the documents uploaded through this plugin. Lumin's API has no endpoint for listing workspace documents, or for reading a document after upload.

## Signing (switched off)

Sending a PDF for signature through Lumin is built and tested but **switched off in this version**, because Lumin's signature API is on a paid quota ([D-28](docs/DECISIONS.md#d-28)). While it's off, the plugin makes no request to Lumin's signature endpoints. Tracking notes from an earlier build keep their last known signature status. For developers: the switch is `FEATURES.signing` in `src/shared/features.ts`.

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
