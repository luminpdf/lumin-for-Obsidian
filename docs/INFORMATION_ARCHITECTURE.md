# Information architecture

How the plugin's objects, states, entry points, screens and copy fit together. The code structure is described in [ARCHITECTURE.md](ARCHITECTURE.md).

## 1. Objects

| Object | Lives in | Created by | Identity |
|--------|----------|------------|----------|
| **PDF** (original) | Anywhere in the vault | The user | Vault path |
| **Tracking note** | Tracking folder (default `Lumin/Tracking/`) | The plugin, when a PDF first leaves Local | Note path; links to the PDF through `lumin_source` |
| **Lumin document** | Lumin workspace (workspace documents, personal documents or a Space) | Share, or send from Local | `lumin_document_id` |
| **Signature request** | Lumin | Send for signature | `lumin_signature_request_id` |
| **Signed copy** | Signed copies folder (default `Lumin/Signed/`) | Download signed copy | Vault path; linked from `lumin_signed_copy` |
| **API key** | Obsidian SecretStorage, ID `lumin-api-key` | Connect account | Never shown again after entry |
| **Settings** | `.obsidian/plugins/pdf-export-live-preview/data.json` | Settings tab | No secrets ([D-03](DECISIONS.md#d-03)) |

Relationships:

```
PDF 1 ── 0..1 Tracking note 1 ── 0..1 Lumin document
                         │
                         ├── 0..1 current Signature request
                         └── 0..1 Signed copy (latest download)
```

A PDF has at most one tracking note. Sending again replaces the tracked request ID, and the previous request ID is not kept ([PLAN](PLAN.md) backlog: request history).

## 2. Vault layout

```
<vault>/
├── Contracts/NDA.pdf                ← original, never modified by the plugin
├── Lumin/
│   ├── Tracking/                    ← tracking folder (setting, D-22)
│   │   ├── README.md                ← what the folder is for (D-26); never overwritten
│   │   ├── NDA (Lumin).md           ← tracking note (suffix: D-21)
│   │   └── NDA (Lumin) 2.md         ← another "NDA.pdf" from a different folder
│   └── Signed/                      ← signed copies folder (setting)
│       ├── NDA (signed).pdf
│       └── NDA (signed) 2.pdf       ← second download, never overwrites
└── .obsidian/plugins/pdf-export-live-preview/
    ├── data.json                    ← settings and Activity log, no key
    ├── main.js · manifest.json · styles.css
```

Naming rules:
- Tracking note: `<PDF name without extension>.md`. A space and a number are appended if the name is taken.
- Signed copy: `<PDF name> (signed).pdf`, with ` 2`, ` 3`... if taken.
- Characters that Obsidian rejects (`\ / : * ? " < > | # ^ [ ]`) are replaced with `-`.

## 3. Tracking note schema

```yaml
---
lumin_source: "[[Contracts/NDA.pdf]]"
lumin_source_missing: false
lumin_document_id: "doc_abc123"
lumin_workspace_id: "ws_123"
lumin_signature_request_id: "696d0079..."
lumin_status: signing              # shared | signing | signed | rejected | canceled | expired | failed
lumin_api_status: NEED_TO_SIGN     # raw API value
lumin_updated: 2026-11-30T10:00:00.000Z
lumin_url: "https://app.luminpdf.com/..."
lumin_signed_copy: ""              # "[[Lumin/Signed/NDA (signed).pdf]]" once downloaded
lumin_expires: 2026-12-14T23:59:59.000Z
lumin_title: "NDA"
lumin_location: "Space: Sales"     # where it was saved in Lumin
lumin_uploaded_size: 120394        # the local file when last sent to Lumin (D-27)
lumin_uploaded_modified: 2026-12-01T09:12:00.000Z
lumin_uploaded_sha256: "3f1c…"
tags: [lumin]
---
# NDA.pdf

This note tracks [[Contracts/NDA.pdf]] in your Lumin workspace. …
```

- The plugin writes only `lumin_*` properties and adds the `lumin` tag. Other properties and the body belong to the user.
- A note counts as a tracking note when it has `lumin_source` and a valid `lumin_status`. Other notes in the folder are ignored.
- Links use wiki-link syntax, so they're clickable in properties and in Bases.

## 4. States and what you can do

> **Signing is switched off ([D-28](DECISIONS.md#d-28)).** In this version only **Upload**, **View** and **Upload new version** are offered. The Send, Refresh, Cancel and Download columns, the signing commands and the **Send for signature with Lumin** menu item below apply when `FEATURES.signing` is on. The UX changes planned for the panel are in [UX_PLAN.md](UX_PLAN.md).

| State | Label | Then | Upload | Send | Refresh | Cancel | Download | View |
|-------|-------|-------------|:-----:|:----:|:-------:|:------:|:--------:|:-----------:|
| `local` | Local | Local · folder | ✓ | ✓ | | | | |
| `shared` | Last uploaded on … | (label only) | | ✓ | | | | ✓ |
| `signing` | Last uploaded on … | Out for signature | | | ✓ | ✓ | | ✓ |
| `signed` | Last uploaded on … | Signed | | | | | ✓ | ✓ |
| `rejected` | Last uploaded on … | Rejected | | ✓ | | | | ✓ |
| `expired` | Last uploaded on … | Expired | | ✓ | ✓ | | | ✓ |
| `canceled` | Last uploaded on … | Canceled | | ✓ | | | | ✓ |
| `failed` | Last uploaded on … | Failed | | ✓ | | | | ✓ |

This table is enforced by `src/shared/state.ts` (`canShare`, `canSend`, …). Send is hidden when the original PDF is missing.

The panel's **Files** tab has one list ([D-25](DECISIONS.md#d-25), [D-26](DECISIONS.md#d-26)), sorted by latest activity (the later of the file's last edit and the last Lumin update).

## 5. Entry points

```
Ribbon icon "Open Lumin panel" ─────────┐
Command "Open panel" ───────────────────┼──▶ Lumin panel (right sidebar)
                                        │
Command palette (Lumin: …) ─────────────┼──▶ action on the active file
File context menu on a PDF ─────────────┼──▶ Share / Send
Settings → Community plugins → Lumin ───┴──▶ Settings tab
```

### Commands

The active file is either a PDF or a tracking note. A tracking note acts on its PDF.

| Command (ID) | Shown when |
|--------------|------------|
| Open panel (`open-panel`) | Always |
| Connect account (`connect-account`) | Always |
| Disconnect account (`disconnect-account`) | Connected |
| Upload PDF (`share-to-workspace`; the ID is kept) | Active PDF is `local` |
| Send for signature (`send-for-signature`) | Active PDF can be sent |
| Refresh status (`refresh-status`) | Connected. Refreshes the active record if pending, otherwise all pending records. |
| Download signed copy (`download-signed-copy`) | Active record is `signed` |
| Cancel signature request (`cancel-signature-request`) | Active record is `signing` |
| Open document on the web (`open-in-lumin`) | Active record has a URL |

None of them have a default hotkey.

### File context menu (PDF only)

- **Upload to Lumin**, when the file is `local`
- **Send for signature with Lumin**, when the file can be sent

## 6. Screens

### 6.1 Lumin panel

```
┌ Lumin ─────────────────────────────────────┐
│ [▤ Files]  [⟲ Activity]                    │  tabs (D-26)
├── Files ───────────────────────────────────┤
│ [ Search PDFs                          ]   │
│ (All 5) (Local 3) (Uploaded 2)             │  filter chips (D-29)
│ Local files stay on this device…           │  hint, only when not connected
│ NDA.pdf                       [View]  ⋯    │  title gets the full width
│ ⇧ Last uploaded on 2 Dec                   │  label first; tooltip explains (D-29)
│ Report.pdf                   ⇪ [View]  ⋯   │  ⇪ Upload new version (only when edited)
│ ⇧ Last uploaded on 28 Nov · Edited since…  │  warning colour (D-27)
│ Lease.pdf                     [Upload] ⋯   │
│ ▭ Local · Vault root                       │  label and folder
│ ~~Old.pdf~~                   [View]  ⋯    │
│ ⇧ Last uploaded on 1 Nov · Local file del… │
├── Activity ────────────────────────────────┤
│ On this device only                    🗑   │  clear
│ Today                                      │
│ ⇪ Uploaded NDA.pdf to Space: Sales         │
│   10:42                                    │
│ ✎ Sent NDA.pdf for signature (2 signers)   │
│ Yesterday                                  │
│ ⎙ Exported Lease.pdf                       │
└────────────────────────────────────────────┘
```

**Activity** entries: Exported, Uploaded (with the location), Sent for signature (signer count, never names or emails), status changes (`<file>: Signed`), Canceled, Downloaded the signed copy. Newest first, grouped by day, at most 200, stored in `data.json` on this device. Clicking an entry opens the PDF (or the signed copy). Empty state: "Nothing here yet. Exports, uploads, signature requests and status changes show up here."

Row label ([D-29](DECISIONS.md#d-29)): **Local**, **Last uploaded on {date}** (from `lumin_uploaded_at`, else this device's Activity log), or **Uploaded** when no date is known. The date follows the system locale and adds the year when it isn't this year. Statuses left from signing follow the label. The label's tooltip says where and when it was uploaded, that the copy in Lumin is separate and earlier uploads stay there, and whether the file was edited since (or, for notes without a snapshot, that the plugin can't tell).

Main button: **Upload** for Local (connects first if needed, then the upload confirmation), **View** for uploaded files (opens `lumin_url`; disabled without a link). View's tooltip names the copy: "Open the copy uploaded on {date} in Lumin", plus "This file was edited since, so Lumin has the earlier version." when flagged.

⋯ menu, shown when the action applies (`src/shared/state.ts`):

| Item | When |
|------|------|
| Open PDF | The local file exists |
| Send for signature | `canSend`, local file exists |
| Refresh status | `canRefresh` |
| Download signed copy | `canDownload` |
| Open signed copy | A signed copy was saved |
| Cancel signature request | `canCancel` |
| Upload new version | Uploaded, local file exists; disabled while out for signature ([D-27](DECISIONS.md#d-27)). Says "(no changes found)" only when the snapshot matches, not for notes without one |
| Open tracking note | Uploaded |

Clicking the row opens the PDF, or the tracking note if the PDF was deleted.

Empty states: "No PDFs in this vault yet. Export a note with "Export to PDF (Advanced)" or add a PDF." / "No matching PDFs." / "Nothing uploaded yet. Upload a PDF to see it here." (Uploaded filter) / "Every PDF has been uploaded to Lumin." (Local filter).

### 6.2 Flows

**Connect**

```
Connect account ─▶ ConnectModal (password field)
   ├─ Cancel ─▶ nothing stored
   └─ Connect ─▶ GET /user/info + GET /workspaces/info with the candidate key
        ├─ error ─▶ inline message, nothing stored
        └─ ok ─▶ key → SecretStorage, workspace {id, name} → data.json, notice
```

**Share**

```
Upload ─▶ (not connected? connect first) ─▶ read file locally
     ─▶ UploadConfirmModal "Upload to Lumin?"  (skipped if "Confirm before uploading" is off,
        unless the file was uploaded before: then it always asks and warns
        "This file was uploaded before on {date}. Uploading again creates another copy in Lumin.")
          ├─ Cancel ─▶ no request
          └─ Upload ─▶ POST /documents ─▶ tracking note (shared) ─▶ notice
```

**Send for signature**

```
Send ─▶ (not connected? notice, stop)
     ─▶ SendSignatureModal (form, local only, no requests)
          ├─ Cancel ─▶ nothing
          └─ Review and send ─▶ validation ─▶ read file locally
               ─▶ UploadConfirmModal "Send for signature?"  (always shown, exactly once)
                    ├─ Cancel ─▶ no request
                    └─ "Upload and send" (Local) / "Send" (Shared)
                         ├─ Local: POST /documents ─▶ tracking note (shared)
                         └─ POST /signature_request/send ─▶ tracking note (signing)
```

**Cancel**: ConfirmModal "Cancel signature request?" → `PUT /signature_request/cancel/{id}` → `canceled`.

**Status**: Refresh, or a poll every N minutes while the panel is open → `GET /signature_request/{id}` → mapped state written to the note.

**Download**: `GET /signature_request/{id}/file?type=agreement` → PDF (directly, or through a signed URL fetched without the key) → new file in the signed copies folder → `lumin_signed_copy` → the file opens.

### 6.3 Modals

| Modal | Title | Content | Buttons |
|-------|-------|---------|---------|
| ConnectModal | Connect Lumin account | Where to get a key (owners only), storage note, password field, inline error | Cancel · Connect |
| SendSignatureModal | Send for signature | Zone note, Title, Signing order toggle, Signers (order · name · email · remove), Add signer, Due date, Email heading, error line | Cancel · Review and send |
| UploadConfirmModal (share) | Upload to Lumin? | File, Size, Workspace, **Save to** dropdown (workspace / personal / each Space, default from settings), "A copy of this file is uploaded to Lumin. The file in your vault stays as it is." | Cancel · Upload |
| UploadConfirmModal (sign) | Send for signature? | File, Size, Workspace, **Save to** dropdown (Local files only), Title, Due, steps (upload / copy sent / who gets emailed), numbered recipients | Cancel · Upload and send / Send |
| ConfirmModal (cancel) | Cancel signature request? | Consequence, "can't be undone" | Back · Cancel request |

Closing any modal counts as Cancel.

### 6.4 Settings tab

| Group | Setting | Control | Default |
|-------|---------|---------|---------|
| Account | Connection | Status text + Connect, or Test connection + Disconnect | Not connected |
| Account | Server | Dropdown: Production / Sandbox | Production |
| Uploads | Default upload location | Dropdown: Workspace documents / My personal documents / Space: … (Spaces appear after **Load spaces** or after an upload confirmation listed them). Only preselects the confirmation's **Save to** ([D-23](DECISIONS.md#d-23)) | Workspace |
| Uploads | Confirm before uploading | Toggle (exports, new versions, re-uploads and signing always ask) | On |
| Uploads | Status check interval | Number of minutes, at least 1 | 2 |
| Files | Tracking folder | Folder | `Lumin/Tracking` |
| Files | Signed copies folder | Folder | `Lumin/Signed` |

Changing the server clears the cached workspace. Changing the tracking folder reloads tracking notes.

## 7. Notices (copy)

| Situation | Text |
|-----------|------|
| Connected | Connected to {workspace}. |
| Disconnected | Disconnected from Lumin. The API key was removed from this device. |
| Uploaded | Uploaded to {workspace}. |
| Tracking note deleted | Tracking note deleted. "{file}" now shows as Local. Its copy in Lumin wasn't deleted. |
| Sent | Sent for signature to {n} signer(s). |
| Canceled | Signature request canceled. |
| Refreshed (one) | Status is unchanged. / Status: {state}. |
| Refreshed (all) | Checked {n} requests, {u} updated[, {f} failed]. |
| Nothing pending | No documents are out for signature. |
| Signed copy saved | Signed copy saved to {path}. |
| Not connected | Connect your Lumin account first (command: "Connect account"). |
| Bad or expired key | Lumin rejected your API key. It may have been revoked or expired. Run "Connect account" to enter a new key. |
| Network | Could not reach Lumin. Check your internet connection and try again. |
| Too large (client) | This file is {x} MB, over the 200 MB upload limit. |
| Too large (server) | Lumin says the file is too large for your plan (20 MB on free plans, 200 MB on paid plans). |
| Rate limit | Lumin is limiting requests right now. Try again in a minute. |
| Workspace unknown | Workspace unknown. Open the plugin settings and select "Test connection". |

The source of these strings is `src/cloud/errors.ts` (`describeError`) and `src/main.ts`.

## 8. Glossary

| Term | Use in UI | Avoid |
|------|-----------|-------|
| Local | Files on this device, in the vault | "offline", "draft" |
| Last uploaded on {date} | A copy was uploaded to Lumin then | "cloud", "synced", "in Lumin" |
| Shared workspace | The user's Lumin workspace | "cloud" (internal term only), "sync" |
| Upload | Upload one file to Lumin | "share", "sync", "publish" |
| Send for signature | Create a signature request | "e-sign" as a verb |
| Out for signature | State `signing` | "pending" |
| Signed copy | Downloaded signed PDF | "signed version" (implies the original changed) |
| Tracking note | The Markdown note per document | "metadata file" |
