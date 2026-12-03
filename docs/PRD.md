# PRD: Lumin for Obsidian

| | |
|---|---|
| Status | MVP built (v0.1.0, unreleased). Waiting on verification against the real API. |
| Plugin | `id: lumin`, `name: Lumin`, `minAppVersion: 1.11.4` |
| Branch | `feat/lumin-plugin-mvp` |
| Related | [Information architecture](INFORMATION_ARCHITECTURE.md) · [Architecture](ARCHITECTURE.md) · [Decisions](DECISIONS.md) · [Plan](PLAN.md) · [Research](RESEARCH.md) · [Testing](TESTING.md) |

## 1. Problem

People who keep their work in an Obsidian vault also keep PDFs there: contracts, forms, reports. When a PDF needs to go to someone else, especially for a signature, they leave Obsidian. They upload it to a signing tool by hand, track its status somewhere else, and download the signed result into an arbitrary folder. The vault loses track of where the document is and what state it's in.

Obsidian users also expect their files to stay on their device by default. A plugin that syncs or uploads in the background would break that trust.

## 2. Goal

Let people work with PDFs inside the vault. When they explicitly choose to, a document goes to their Lumin workspace to be shared or sent for signature, and the signed copy comes back into the vault. Throughout, the vault shows where each document is and what state it's in.

### Success criteria for the MVP

1. A user can connect, share a PDF, send it for signature, follow its status, and save the signed copy without leaving Obsidian.
2. With the plugin enabled but not connected, it makes **zero** network requests.
3. No file leaves the device without an explicit user action and, for signing, an explicit confirmation that names the file, destination and recipients.
4. The plugin passes the Obsidian community directory's automated review: policies, lint, disclosures.
5. If the plugin is removed, the user's data is still readable: tracking notes are plain Markdown with properties.

### Non-goals (MVP)

- Background sync, vault scanning, or automatic upload of any kind.
- Editing or annotating PDFs, or replacing Obsidian's PDF viewer (the plugin must not patch it).
- Converting Markdown notes to PDF locally (Obsidian has no public API for it).
- Listing every document in the Lumin workspace (the API has no endpoint for it).
- Templates, AgreementGen, embedded signing, webhooks.
- Telemetry or analytics of any kind.

## 3. Users

| Persona | Situation | Need |
|---------|-----------|------|
| **Solo professional** (freelancer, consultant) | Owns a Lumin workspace and keeps client contracts in the vault | Send a contract for signature in a few clicks, and keep the signed copy next to the client notes |
| **Small-team lead** | Workspace owner, shares documents with teammates in Lumin | Push selected PDFs to the shared workspace and see what's still pending |
| **Privacy-minded user** | Uses Obsidian because it's local-first | Certainty about what leaves the device, and when |

Constraint: Lumin API keys can only be created by a **workspace owner**. Members and admins can't use the MVP until OAuth is supported (see [D-01](DECISIONS.md#d-01)).

## 4. Product model: two zones

This is a product decision and is not open to change in implementation.

| Zone | Definition | Rules |
|------|------------|-------|
| **Local** | A file in the vault | No action in this zone makes a network request |
| **Shared workspace** (cloud) | A document the user uploaded to their Lumin workspace | Sharing, sending for signature and status tracking happen here |

- **Sending for signature requires the cloud.** If the file is Local, the send command moves it to Shared after one confirmation. No signing path keeps the file Local.
- **Local → Shared** happens only when the user runs a command. No background sync and no vault scanning.
- **Shared → Local** means downloading a **copy** into the vault (for example the signed copy). The original is never overwritten.

## 5. Document lifecycle

```
local ──share──▶ shared ──send──▶ signing ──▶ signed | rejected | canceled | expired | failed
  └────────────send (upload + send, one confirmation)──▶ signing
rejected | canceled | expired | failed ──send again──▶ signing
```

| State | Meaning | Source of truth |
|-------|---------|-----------------|
| `local` | No tracking note exists | Absence of a tracking note |
| `shared` | Uploaded to the workspace, no active request | Tracking note |
| `signing` | Request is out (`WAITING_FOR_PROCESSING`, `NEED_TO_SIGN`, `WAITING_FOR_OTHERS`) | API |
| `signed` | `APPROVED` | API |
| `rejected` | `REJECTED` | API |
| `canceled` | `CANCELLED` | API |
| `failed` | `FAILED` | API |
| `expired` | Still pending, past its due date. The API has no `EXPIRED` status. | Derived ([D-05](DECISIONS.md#d-05)) |

## 6. Functional requirements

Priority: **P0** = MVP must have (done), **P1** = should have next, **P2** = later.

### 6.1 Account

| ID | Requirement | Priority | Status |
|----|-------------|----------|--------|
| FR-A1 | Connect with an API key. The key is verified against the API **before** it is saved. | P0 | Done |
| FR-A2 | Store the key only in Obsidian SecretStorage, under a plugin-owned ID | P0 | Done |
| FR-A3 | Disconnect removes the key. Tracking notes stay. | P0 | Done |
| FR-A4 | Test connection, and show the connected workspace name | P0 | Done |
| FR-A5 | Choose the server: production or sandbox | P0 | Done |
| FR-A6 | Sign in with OAuth (PKCE) so non-owners can use the plugin | P1 | Blocked on Lumin ([D-01](DECISIONS.md#d-01)) |

### 6.2 Local zone

| ID | Requirement | Priority | Status |
|----|-------------|----------|--------|
| FR-L1 | Panel tab listing every PDF in the vault with its state, plus a filter | P0 | Done |
| FR-L2 | Open a PDF from the list | P0 | Done |
| FR-L3 | Follow renames and moves of tracked PDFs, tracking notes and signed copies | P0 | Done |
| FR-L4 | When a tracked PDF is deleted, keep the record and mark the source missing | P0 | Done |
| FR-L5 | Deleting a tracking note returns the PDF to Local (nothing is deleted in Lumin) | P0 | Done |
| FR-L6 | A `README.md` in the tracking folder explains what the notes are for ([D-26](DECISIONS.md#d-26)) | P1 | Done |
| FR-L8 | Flag uploaded PDFs edited after upload and offer **Upload new version** (a new Lumin document; no content sync) ([D-27](DECISIONS.md#d-27)) | P1 | Done |
| FR-L7 | Activity tab: a per-device log of exports, uploads, requests, status changes, cancellations and downloads, without signer details ([D-26](DECISIONS.md#d-26)) | P1 | Done |

### 6.3 Upload (internally "share to workspace")

| ID | Requirement | Priority | Status |
|----|-------------|----------|--------|
| FR-S1 | **Upload** from a command (**Upload PDF**), the file context menu (**Upload to Lumin**) and the panel | P0 | Done |
| FR-S6 | Label each PDF **Local** or **Last uploaded on {date}**, with tooltips that say the Lumin copy is separate and which copy **View** opens ([D-29](DECISIONS.md#d-29)) | P1 | Done |
| FR-S7 | Uploading a file that this device uploaded before always asks and warns that it makes another copy; deleting a tracking note says the Lumin copy stays ([D-29](DECISIONS.md#d-29)) | P1 | Done |
| FR-S2 | Confirmation shows file name, size and destination workspace (setting can turn it off for sharing only) | P0 | Done |
| FR-S3 | Choose the upload location in the confirmation: workspace documents, personal documents or a Space. Settings hold the default | P0 | Done |
| FR-S4 | On success, create a tracking note with state `shared` and a link to open the document on the web | P0 | Done |
| FR-S5 | Upload into a specific Space (done) or folder (not started) | P2 | Partly done |

### 6.4 Send for signature

> **Switched off ([D-28](DECISIONS.md#d-28)).** Signing is built and tested but hidden in this version (`FEATURES.signing` in `src/shared/features.ts` is `false`). What follows describes it as it works when the switch is on.

| ID | Requirement | Priority | Status |
|----|-------------|----------|--------|
| FR-G1 | "Send for signature" from a command, the context menu and the panel | P0 | Done |
| FR-G2 | Form fields: title, signers (name, email, order), signing order on/off, due date, email heading | P0 | Done |
| FR-G3 | Inline validation: title 1–255 characters, at least one signer, valid and unique emails, due date in the future | P0 | Done |
| FR-G4 | **Exactly one** confirmation listing the file, size, workspace, the upload step (if Local) and every recipient. **It can't be turned off.** | P0 | Done |
| FR-G5 | Canceling the form or the confirmation sends **no** request | P0 | Done |
| FR-G6 | A Local file is uploaded to the workspace first, then sent. If sending fails, it stays `shared`. | P0 | Done |
| FR-G7 | Cancel a request, with confirmation | P0 | Done |
| FR-G8 | Send again after a request is rejected, canceled, expired or failed | P0 | Done |
| FR-G9 | Viewers (CC) and reminders | P2 | Not started |
| FR-G10 | Free-text message to signers | P2 | API doesn't support it ([D-07](DECISIONS.md#d-07)) |

### 6.5 Status and signed copies

> **Switched off ([D-28](DECISIONS.md#d-28)).** Signing is built and tested but hidden in this version (`FEATURES.signing` in `src/shared/features.ts` is `false`). What follows describes it as it works when the switch is on.

| ID | Requirement | Priority | Status |
|----|-------------|----------|--------|
| FR-T1 | "Refresh status" for one document or for all pending requests | P0 | Done |
| FR-T2 | Automatic polling only while the panel is open, connected, and something is pending | P0 | Done |
| FR-T3 | Polling stops on an auth error with a single notice, and resumes after reconnecting | P0 | Done |
| FR-T4 | Download the signed copy as a **new file** in a configurable folder. Never overwrite. | P0 | Done |
| FR-T5 | ~~Generate a `.base` file listing tracking notes~~ Dropped: the panel's single list replaces it ([D-25](DECISIONS.md#d-25)) | — | Dropped |
| FR-T6 | Download the Certificate of Completion or a merged PDF | P2 | Not started |

### 6.6 Export to PDF

Local zone, desktop only. Nothing is sent; the result is a new Local PDF ([D-24](DECISIONS.md#d-24)).

| ID | Requirement | Priority | Status |
|----|-------------|----------|--------|
| FR-E1 | Export the active note (command, or right-click a note → **Export to PDF (Advanced)**) to a new PDF next to it. Never overwrite | P1 | Done |
| FR-E2 | Live preview of the real pages, updated as options change | P1 | Done |
| FR-E3 | Paper size, orientation, margins, style, font size, title from file name, hide properties | P1 | Done |
| FR-E4 | Page breaks with `///` and optionally before every H1 | P1 | Done |
| FR-E5 | Header, footer and page numbers (`{{current}}`, `{{total}}`, `{{title}}`), PDF bookmarks | P1 | Done |
| FR-E6 | After export, an **Upload to Lumin?** modal (always shown, with **Save to**; offers to connect first) | P1 | Done |
| FR-E7 | More styles, Mermaid, code themes, backgrounds, per-page orientation, printing | P3 | Not started |

## 7. Non-functional requirements

### 7.1 Technical invariants

These come from the product brief and must not change without a product decision.

1. Local-zone code does not import the HTTP client. This is enforced by folder structure (`src/local/`, `src/cloud/`), lint rules and a test.
2. Every network request goes through a single `LuminClient` that uses Obsidian's `requestUrl`.
3. Every upload goes through a single `UploadGate`, which shows the file name, size, destination workspace and recipients (for signing). Confirmation for signing can't be turned off.
4. The API key lives only in SecretStorage: never in `data.json`, logs or frontmatter.
5. No client telemetry, no self-update, no obfuscation. Only public Obsidian APIs; the PDF viewer is not patched.
6. Signer emails are never logged. Tests use `example.com`.

### 7.2 Quality

| Area | Requirement |
|------|-------------|
| Privacy | Zero requests when not connected. Requests only on a user action, or while polling a pending request with the panel open. |
| Errors | Readable notices for network failure, rejected or expired key, file too large (client limit 200 MB; server limit 20 MB on free plans), rate limit (429/503 with retry), and server errors |
| Platform | Desktop and mobile (`isDesktopOnly: false`), using only cross-platform APIs. Needs a manual mobile pass ([D-11](DECISIONS.md#d-11)). |
| Compatibility | Obsidian 1.11.4+ (SecretStorage). Declarative settings on 1.13+, imperative fallback before that. |
| Directory | `eslint-plugin-obsidianmd` reports 0 errors and 0 warnings. README disclosures. MIT license. |
| Data portability | Tracking notes are plain Markdown with `lumin_*` properties, readable without the plugin |

## 8. Disclosures (README)

- An account is required (Lumin, with an API key from a workspace owner).
- The plugin is free. Lumin plans affect limits.
- Network hosts: `api.luminpdf.com`, optionally `api-sandbox.luminpdf.com`, and a temporary HTTPS download link for signed files.
- Exactly which files leave the device, and when.

## 9. Dependencies and risks

| Risk | Impact | Mitigation / status |
|------|--------|---------------------|
| Multipart encoding of nested fields (`signers[i][group]`) is not documented | Signing could fail or ignore the signing order | Isolated in one function. The integration test checks the groups. **Unverified.** |
| The signature API can't reference a workspace document | The file is uploaded twice when sending a Local file | Disclosed in the confirmation. Asking Lumin for `document_id` support ([D-04](DECISIONS.md#d-04)). |
| Only owners can create API keys | Smaller audience | OAuth in P1 |
| The sandbox is undocumented | Hard to test | The integration test runs against a production test account ([D-18](DECISIONS.md#d-18)) |
| Large PDFs are read fully into memory | Problems on mobile | Hard limit of 200 MB. Mobile pass pending. |

## 10. Open questions

| # | Question | Owner |
|---|----------|-------|
| Q1 | Can a public OAuth app with an `obsidian://` redirect be used by any Lumin user? Can public clients get refresh tokens? | Lumin API team |
| Q2 | Can `POST /signature_request/send` accept a `document_id`? Do requests show up in the workspace? | Lumin API team |
| Q3 | Fix the docs: `Authorization: API-key` doesn't work, only `X-API-Key` and Basic auth do | Lumin docs |
| Q4 | Is the sandbox official, and how does a developer get access? | Lumin API team |
| Q5 | ~~Legal entity name for `LICENSE` and the manifest `author`~~ Closed 2026-12-03: keep "Lumin" ([D-17](DECISIONS.md#d-17)) | Product / legal |
| Q6 | Ship with mobile support or desktop only? | Product, after the mobile pass |
