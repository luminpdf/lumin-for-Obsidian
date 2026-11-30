# Lumin for Obsidian

Work with PDFs in your vault. When you choose to, share them to your Lumin workspace, send them for signature, and save the signed copy back into your vault.

The plugin keeps two zones apart:

| Zone | What it means |
|------|---------------|
| **Local** | The PDF is a file in your vault. Nothing in this zone makes a network request. |
| **Shared workspace** | The PDF was uploaded to your Lumin workspace by you. Sharing, sending for signature and status tracking happen here. |

A file moves from Local to Shared only when you run **Share to workspace** or **Send for signature** and confirm. There is no background sync and no vault scanning. Signed copies come back as **new files**. Your originals are never overwritten.

## Disclosures

- **Account required.** You need a Lumin account and an API key. API keys are created in Lumin under **Settings → Developer settings → API keys**, and only workspace owners can create them.
- **Payment.** The plugin is free. Lumin itself has free and paid plans. Upload size limits depend on your Lumin plan: 20 MB on free plans, 200 MB on paid plans. Some Lumin features may need a paid plan.
- **Network use.** The plugin talks only to Lumin, and only when you act or while the Lumin panel is open with a request out for signature:

  | Host | Why |
  |------|-----|
  | `api.luminpdf.com` | Check your API key and workspace, upload documents, send and cancel signature requests, read request status, request the signed file. |
  | `api-sandbox.luminpdf.com` | The same, only if you switch **Server** to *Sandbox* in settings (for testing). |
  | Temporary HTTPS download link returned by Lumin (for example `files.luminpdf.com`) | Download the signed PDF. Your API key is not sent to this link. |

- **Which files leave your device, and when:**
  - **Share to workspace**: the one PDF you picked, after you confirm (you can turn this confirmation off in settings).
  - **Send for signature**: the one PDF you picked, after a confirmation that cannot be turned off. The confirmation lists the file, its size, the destination workspace and every recipient. If the file is still Local, it is uploaded to your workspace and then sent. Lumin emails the signers.
  - **Never sent**: your notes, tracking notes, other files and vault structure.
- **No telemetry.** The plugin collects no usage data and does not update itself. It doesn't log signer email addresses.
- **Your API key** is stored in Obsidian's secret storage on this device. It is never written to your vault or to the plugin's `data.json`. **Disconnect account** removes it.

## Getting started

1. Install the plugin and enable it.
2. Run **Lumin: Connect account** and paste your API key. The plugin checks the key before saving it.
3. Open the Lumin panel from the ribbon icon or **Lumin: Open panel**.

## Panel

- **Local**: every PDF in your vault with its state. Share or send from a row.
- **Shared workspace**: documents you have shared, grouped by status (out for signature, signed, shared, rejected, expired, canceled, failed). From a row you can open the document on the web, refresh its status, download the signed copy, cancel a request, or open its tracking note.

Status is checked when you select **Refresh status**, and automatically every few minutes while the panel is open and a request is out for signature. Lumin can't push updates to Obsidian.

## Commands

| Command | Does |
|---------|------|
| Connect account / Disconnect account | Save or remove your API key |
| Share to workspace | Upload the active PDF to your Lumin workspace |
| Send for signature | Fill in title, signers (name, email, order), due date and email heading, then confirm |
| Refresh status | Check the active document, or every pending request |
| Download signed copy | Save the signed PDF as a new file in your signed copies folder |
| Cancel signature request | Cancel the active document's request |
| Open document on the web | Open the document or request in Lumin |
| Open panel | Show the Lumin panel |

Right-clicking a PDF also offers **Share to Lumin workspace** and **Send for signature with Lumin**.

## Tracking notes

Every document that has left the Local zone gets a Markdown note in the tracking folder (default `Lumin/`). It has these properties:

| Property | Meaning |
|----------|---------|
| `lumin_source` | Link to the original PDF |
| `lumin_status` | `shared`, `signing`, `signed`, `rejected`, `canceled`, `expired` or `failed` |
| `lumin_api_status` | The raw status from Lumin |
| `lumin_document_id`, `lumin_workspace_id`, `lumin_signature_request_id` | Lumin identifiers |
| `lumin_title`, `lumin_expires` | Signature request title and due date |
| `lumin_url` | Link to open it on the web |
| `lumin_signed_copy` | Link to the downloaded signed copy |
| `lumin_updated` | Last update by the plugin |
| `lumin_source_missing` | `true` if you deleted the original PDF |

A `Lumin documents.base` file in the same folder lists these notes grouped by status. The notes stay readable if you remove the plugin. Deleting a tracking note returns its PDF to Local. It does not delete anything from Lumin. Renaming or moving a PDF updates its note.

## Limitations

- Only existing PDF files are handled. Obsidian has no public API to export a note to PDF.
- The Shared workspace tab lists documents uploaded through this plugin. Lumin's API has no endpoint for listing workspace documents.
- Sending a document that is already shared uploads the file again, because Lumin's signature API takes a file rather than a workspace document ID.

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
