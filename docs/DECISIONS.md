# Decision log

Each entry records a choice that the code alone doesn't explain, especially where research disagreed with the original brief.

**Rules**
- The two-zone model (PRD §4) and the technical invariants (PRD §7.1) are fixed product decisions. No entry here changes them.
- Statuses: **Accepted** (in effect), **Needs owner** (in effect but a human should confirm), **Proposed**, **Superseded by D-xx**.
- Add new entries at the end with the next ID. Don't renumber. To reverse a decision, add a new entry and mark the old one superseded.

**Next ID: D-31**

## Index

| ID | Decision | Status |
|----|----------|--------|
| [D-01](#d-01) | API key auth first, OAuth later | Needs owner |
| [D-02](#d-02) | `X-API-Key` header, not `Authorization: API-key` | Accepted |
| [D-03](#d-03) | Plugin-owned secret ID; disconnect writes empty | Accepted |
| [D-04](#d-04) | Sending re-sends the file; Local → upload + send with one confirmation | Needs owner |
| [D-05](#d-05) | Status mapping, `failed` added, `expired` derived | Accepted |
| [D-06](#d-06) | Corrected endpoint paths | Accepted |
| [D-07](#d-07) | "Message" maps to the email heading | Needs owner |
| [D-08](#d-08) | Shared tab lists plugin-uploaded documents only | Accepted |
| [D-09](#d-09) | Multipart nested fields in bracket notation | Accepted, unverified |
| [D-10](#d-10) | Signed copy download path and naming | Accepted |
| [D-11](#d-11) | Mobile enabled (`isDesktopOnly: false`) | Needs owner |
| [D-12](#d-12) | Server (production/sandbox) is a setting | Accepted |
| [D-13](#d-13) | Plugin identity `lumin` / `Lumin`, minAppVersion 1.11.4 | Accepted |
| [D-14](#d-14) | Command named "Open document on the web" | Accepted |
| [D-15](#d-15) | Unminified bundle | Accepted |
| [D-16](#d-16) | Declarative settings with fallback | Accepted |
| [D-17](#d-17) | Copyright holder and author "Lumin" | Accepted |
| [D-18](#d-18) | Integration test against a production test account | Accepted |
| [D-19](#d-19) | Gate enforcement through single-use tickets | Accepted |
| [D-20](#d-20) | Local zone talks to the vault through `VaultPort` | Accepted |

---

<a id="d-01"></a>
## D-01 · API key auth first, OAuth later

- **Date:** 2026-11-30 · **Status:** Needs owner
- **Context:** The brief assumed API keys. Lumin also offers OAuth 2.0 (PKCE for public clients), but public clients get no refresh token, so users would re-authorize every hour. The docs also don't say whether users in other workspaces can authorize an app registered in Lumin's workspace. API keys can only be created by **workspace owners**.
- **Decision:** v0.1 uses API keys. Credentials sit behind `LuminClient`'s `apiKey()` provider, so OAuth can be added without touching callers.
- **Consequences:** Members and admins can't use the plugin yet.
- **Owner question:** Can Lumin provide a public OAuth app with an `obsidian://` redirect that any Lumin user can authorize, and allow refresh tokens? (PRD Q1)

<a id="d-02"></a>
## D-02 · `X-API-Key` header

- **Date:** 2026-11-30 · **Status:** Accepted
- **Context:** The docs show both `X-API-KEY` and `Authorization: API-key <key>`. Tested with a fake key on both hosts: `X-API-Key` → `invalid_credentials` (recognized), Basic → recognized, `Authorization: API-key` → `missing_credentials` (**not** recognized).
- **Decision:** Send `X-API-Key`.
- **Consequences:** The API reference page should be corrected (PRD Q3).

<a id="d-03"></a>
## D-03 · Key storage and disconnect

- **Date:** 2026-11-30 · **Status:** Accepted
- **Context:** SecretStorage is shared across plugins and has no delete method. The recommended `SecretComponent` stores a reference to a user-chosen secret in `data.json`. Disconnecting would then either leave the key behind or wipe a secret other plugins use.
- **Decision:** The key is stored under the fixed ID `lumin-api-key`, entered through a password field in our own Connect modal, and saved only after the API accepts it. Disconnect writes `''`, and an empty value means "not connected". `data.json` holds no key and no secret reference.
- **Consequences:** Users can't pick a shared secret from SecretStorage. That's acceptable for a single-purpose key.

<a id="d-04"></a>
## D-04 · Sending for signature re-sends the file

- **Date:** 2026-11-30 · **Status:** Needs owner
- **Context:** `POST /signature_request/send` accepts only file bytes or public URLs, not a workspace `document_id`. The two-zone model says a document being signed is in Shared.
- **Decision:** For a **Local** file, after **one** confirmation: (1) `POST /documents` creates the tracking note as `shared`, then (2) `POST /signature_request/send` sends the same bytes and the state becomes `signing`. The confirmation states both steps. If (2) fails, the document stays `shared` and can be retried. For an already-**Shared** file only (2) runs, and the recipients are still confirmed. The gate ticket for a Local send allows exactly one upload and one send.
- **Consequences:** The file leaves the device twice for a Local send, and re-sending a Shared document uploads its bytes again.
- **Owner question:** Can the API accept `document_id`, or confirm that requests appear in the workspace? (PRD Q2)

<a id="d-05"></a>
## D-05 · Status mapping

- **Date:** 2026-11-30 · **Status:** Accepted
- **Context:** The API statuses are `WAITING_FOR_PROCESSING`, `NEED_TO_SIGN`, `WAITING_FOR_OTHERS`, `APPROVED`, `REJECTED`, `FAILED`, `CANCELLED`. There is no `EXPIRED`. The brief listed `expired` but not `failed`.

| API | Plugin state |
|-----|--------------|
| (no tracking note) | `local` |
| uploaded, no request | `shared` |
| `WAITING_FOR_PROCESSING`, `NEED_TO_SIGN`, `WAITING_FOR_OTHERS` | `signing` |
| `APPROVED` | `signed` |
| `REJECTED` | `rejected` |
| `CANCELLED` | `canceled` |
| `FAILED` | `failed` (added) |
| pending and `expires_at` ≤ now | `expired` (derived) |
| unknown value | `signing` (keep polling) |

- **Decision:** As in the table. The raw value is stored in `lumin_api_status` so the mapping can be audited.
- **Consequences:** `expired` can change again if the due date is extended in Lumin, so it stays refreshable.

<a id="d-06"></a>
## D-06 · Corrected endpoint paths

- **Date:** 2026-11-30 · **Status:** Accepted
- **Decision:** Upload is `POST /documents` (the brief said `/documents/upload`). Workspace info is `GET /workspaces/info`. The deprecated `/signature_request/files/...` endpoints (removed 2026-05-27) are not used; `GET /signature_request/{id}/file` is.

<a id="d-07"></a>
## D-07 · "Message" field

- **Date:** 2026-11-30 · **Status:** Needs owner
- **Context:** The brief asked for a message to signers. The API has only `custom_email{sender_email, subject_name, title}`.
- **Decision:** The form field is labeled **Email heading** and maps to `custom_email.title`. The request title is sent as `custom_email.subject_name`. `sender_email` is never set.
- **Owner question:** Will the API support a message body?

<a id="d-08"></a>
## D-08 · Shared tab scope

- **Date:** 2026-11-30 · **Status:** Accepted
- **Context:** There is no endpoint for listing workspace documents.
- **Decision:** The Shared workspace tab is built from tracking notes only, so it lists documents this vault uploaded.

<a id="d-09"></a>
## D-09 · Multipart encoding of nested fields

- **Date:** 2026-11-30 · **Status:** Accepted, **unverified**
- **Context:** `requestUrl` has no FormData, and the docs don't say how nested fields are encoded in multipart. The error envelope suggests NestJS with multer, which parses bracket notation.
- **Decision:** `signers[0][email_address]`, `location[type]`, `document_data[file]`, `custom_email[title]`. Isolated in `flattenFields` / `buildMultipart`.
- **Verification:** `npm run test:integration` checks that signer groups come back as `[1, 2]`. If they don't, change only `multipart.ts`.

<a id="d-10"></a>
## D-10 · Signed copy download

- **Date:** 2026-11-30 · **Status:** Accepted
- **Decision:** `GET /signature_request/{id}/file?type=agreement` with `Accept: application/pdf, application/json`. If JSON comes back, the plugin fetches `signed_url` **without** the API key header, `https://` only, and checks for the `%PDF` magic bytes. The file is saved as `<name> (signed).pdf` in the signed copies folder (default `Lumin/Signed`), with a suffix if the name is taken. Never overwrite.
- **Consequences:** The signed URL's host isn't fixed in advance. The README discloses it as "a temporary HTTPS download link returned by Lumin".

<a id="d-11"></a>
## D-11 · Mobile support

- **Date:** 2026-11-30 · **Status:** Needs owner
- **Decision:** `isDesktopOnly: false`. Only cross-platform APIs are used (`requestUrl`, Vault, SecretStorage, views, modals), and lint forbids Node and Electron.
- **Consequences:** Large PDFs are held in memory before upload, and the mobile UI is untested. If TESTING T-5.7 fails, set `true` before release (PRD Q6).

<a id="d-12"></a>
## D-12 · Server selection

- **Date:** 2026-11-30 · **Status:** Accepted
- **Decision:** The Settings → Server dropdown offers Production (default) and Sandbox. Switching clears the cached workspace. The integration test uses `LUMIN_ENV`.

<a id="d-13"></a>
## D-13 · Plugin identity

- **Date:** 2026-11-30 · **Status:** Accepted
- **Decision:** `id: lumin` and `name: Lumin`, both free in the directory (checked against 11,077 entries). `minAppVersion: 1.11.4`, because SecretStorage needs it. MIT license.

<a id="d-14"></a>
## D-14 · "Open in Lumin" command name

- **Date:** 2026-11-30 · **Status:** Accepted
- **Context:** The lint rule `obsidianmd/commands/no-plugin-name-in-command-name` rejects "Open in Lumin".
- **Decision:** The command is named **Open document on the web** (shown as "Lumin: Open document on the web"). The ID stays `open-in-lumin`, and the panel tooltip stays "Open in Lumin".

<a id="d-15"></a>
## D-15 · Unminified bundle

- **Date:** 2026-11-30 · **Status:** Accepted
- **Decision:** esbuild `minify: false`, so the shipped `main.js` (about 60 KB) is readable by reviewers and users. That keeps clear of the no-obfuscation policy.

<a id="d-16"></a>
## D-16 · Declarative settings with fallback

- **Date:** 2026-11-30 · **Status:** Accepted
- **Decision:** `getSettingDefinitions()` makes settings searchable on 1.13+, satisfying the lint rule `prefer-setting-definitions`. `display()` renders the same settings on 1.11.4–1.12. The Connection row redraws itself, so it works in both modes. No API newer than 1.11.4 is used unguarded (for example, `.setClass('mod-warning')` instead of `setDestructive`).

<a id="d-17"></a>
## D-17 · Copyright holder

- **Date:** 2026-11-30, settled 2026-12-03 · **Status:** Accepted
- **Decision:** `LICENSE` and the manifest `author` say "Lumin". On 2026-12-03 the maintainer decided to keep "Lumin" rather than a full legal entity name, which closes PRD Q5. The repository lives in the `luminpdf` GitHub organisation.

<a id="d-18"></a>
## D-18 · Integration test against a production test account

- **Date:** 2026-11-30 · **Status:** Accepted
- **Context:** The sandbox isn't documented and no sandbox key was available. The owner approved using a test account on production.
- **Decision:** `test/integration/lumin.integration.test.ts` runs only when `LUMIN_API_KEY` is set (in env or a gitignored `.env.local`). `LUMIN_ENV` defaults to `production`. It uploads small generated PDFs, sends requests only to `@example.com` addresses, cancels every request it created (including in `afterAll`), and never prints the key or emails. `npm test` excludes it.
- **Consequences:** Test documents accumulate in the test workspace and need occasional manual cleanup. Signing and rejecting still need a manual pass with real inboxes (TESTING T-4.3/T-4.4).

<a id="d-19"></a>
## D-19 · Gate enforcement through single-use tickets

- **Date:** 2026-11-30 · **Status:** Accepted
- **Context:** Invariant 3 requires every upload to pass the confirmation gate. A convention alone ("call the gate first") is easy to break.
- **Decision:** `UploadGate.approve()` returns an opaque `GateTicket`. `LuminClient.uploadDocument` and `sendSignatureRequest` require one and call `consumeTicket` before any request, which checks that the ticket was issued, has uses left, and matches the file name, size and recipients. Static tests make sure only the gate issues tickets.
- **Consequences:** A new upload endpoint has to extend `ApprovedUpload` and the confirmation UI. That extra step is the point.

<a id="d-20"></a>
## D-20 · `VaultPort` for the Local zone

- **Date:** 2026-11-30 · **Status:** Accepted
- **Decision:** Local-zone modules use a small `VaultPort` interface instead of `App`. `ObsidianVaultPort` implements it with public APIs, and `FakeVault` implements it in memory for tests.
- **Consequences:** Tracking logic is fully unit-tested without Obsidian. `ObsidianVaultPort` itself is covered only by manual testing.

<a id="d-21"></a>
## D-21 · Tracking note names carry a "(Lumin)" suffix

- **Date:** 2026-12-03 · **Status:** Accepted
- **Context:** Tracking notes were named after the PDF (`NDA.pdf` → `NDA.md`). When a user keeps PDFs in the tracking folder, the file explorer hides extensions and shows two entries with the same name, which reads as a duplicate.
- **Decision:** New tracking notes are named `<stem> (Lumin).md`, with the usual ` 2`, ` 3` suffix on collisions. Existing notes keep their names; records are found through `lumin_source`, not the note name.
- **Consequences:** The note and the PDF are easy to tell apart in the explorer, search and quick switcher. No migration is needed.

<a id="d-22"></a>
## D-22 · Tracking folder defaults to `Lumin/Tracking`

- **Date:** 2026-12-03 · **Status:** Accepted
- **Context:** With the tracking folder at `Lumin/`, users who keep their PDFs in `Lumin/` see tracking notes and `Lumin documents.base` mixed into their own files.
- **Decision:** The default tracking folder is `Lumin/Tracking`, so the notes and the `.base` file live in a folder of their own. The setting can still point anywhere. Vaults that already saved `Lumin` keep it; there is no automatic migration, since v0.1 isn't released.
- **Consequences:** `Lumin/` stays free for the user's files. Signed copies still default to `Lumin/Signed`.

<a id="d-23"></a>
## D-23 · Pick the upload location, including a Space, in the confirmation

- **Date:** 2026-12-03 · **Status:** Accepted
- **Context:** Users want to choose where each upload goes, including a shared Space. `GET /workspaces/spaces` now exists, and `POST /documents` takes `location[type]=space` with `location[space_id]`.
- **Decision:** The upload confirmation has a **Save to** dropdown with workspace documents, personal documents and every Space. The setting **Default upload location** only preselects it, and can itself be a Space (`uploadLocation: space` + `defaultSpace {id, name}`). The chosen destination is stored in the gate ticket, and `LuminClient.uploadDocument` reads it from the ticket, so the upload always goes where the user confirmed. Spaces are listed (read-only `GET`) only when a confirmation with an upload is about to be shown, or when the user clicks **Load spaces** in settings, and the list is reused for 5 minutes. If listing fails, the dropdown offers the workspace, personal documents and the saved default Space. A saved Space that is no longer listed falls back to the workspace. With "Confirm before sharing" off, Share uses the default without listing Spaces.
- **Consequences:** One extra read request before the confirmation. Moving a document between Spaces after upload is still done on the Lumin web app (no API for it).

<a id="d-24"></a>
## D-24 · Export to PDF with Electron's print engine, as a Local-zone feature

- **Date:** 2026-12-03 · **Status:** Accepted
- **Context:** Users write contracts as notes and want to turn them into PDFs to share or sign. Obsidian has no public "export to PDF" API, and its built-in command can't be driven or configured by plugins. Advanced PDF Export (GPL-3.0) was used as a feature reference only; no code was copied, because this repo is MIT.
- **Decision:** Notes are rendered with the public `MarkdownRenderer.render`, wrapped in our own HTML and CSS, and printed with Chromium's `printToPDF` in a hidden `BrowserWindow` from `@electron/remote` (JavaScript off, navigation and pop-ups blocked, temp file removed afterwards). Vault images are inlined; the page has a CSP that blocks all network loads, so web images are left out. Header, footer and page numbers use Chromium's header/footer templates; bookmarks use `generateDocumentOutline`. The live preview renders the same PDF bytes with Obsidian's `loadPdfJs()`. The feature lives in `src/export/` with the Local-zone rules (no cloud or UI imports, no network). The result is saved next to the note with `availablePath`, and a **Share to Lumin?** modal follows (see D-25), which goes through the normal upload gate. Desktop only; hidden on mobile. Last-used options are saved in `data.json`.
- **Consequences:** Depends on `@electron/remote` being available in Obsidian desktop, like other export plugins. Fidelity is our CSS, not the user's theme. Mermaid and other async renderers get a short settle time and may need a follow-up. Scope for later is tracked in PLAN.md.

<a id="d-25"></a>
## D-25 · One panel list instead of tabs; no `.base` file; ask to share after export

- **Date:** 2026-12-03 · **Status:** Accepted (panel metadata and "no tabs" superseded by [D-26](#d-26)) · Supersedes the `.base` part of D-21/D-22 and the Shared-tab layout of D-13
- **Context:** Users found the `.base` file and the split into Local and Shared tabs redundant, and the post-export toast easy to miss.
- **Decision:** The panel shows one list of every PDF, each marked **Offline** or **Cloud**, with metadata (Cloud: Lumin status, location in Lumin, due date / signed copy / last update; all: folder, size, last edit), filter chips and search. The main button is **Upload** (Offline) or **View** (Cloud); other actions are in a ⋯ menu. The list is built in `src/shared/panelItems.ts`. Tracking notes stay (they are the record), gain `lumin_location`, and no `.base` file is created any more. After Export to PDF, a **Share to Lumin?** modal always appears (`alwaysAsk`, `context: 'export'` on the upload plan), even when "Confirm before sharing" is off, because the user hasn't chosen to upload yet. The file menu item is named **Export to PDF (Advanced)**.
- **Consequences:** Existing `Lumin documents.base` files are left alone; users can delete them. The tracking notes remain queryable with Bases or Dataview if someone wants a table.

<a id="d-26"></a>
## D-26 · Files and Activity tabs; a README in the tracking folder; no content sync

- **Date:** 2026-12-03 · **Status:** Accepted · Supersedes the "no tabs" and metadata parts of D-25
- **Context:** The single list carried too much metadata per row, and users asked what the tracking folder is for and whether edits sync between the vault and Lumin.
- **Decision:**
  - The panel has two tabs. **Files** is the D-25 list with one line under each name: the folder (Offline), or the Lumin status with the due date while out for signature (Cloud). **Activity** lists what the plugin did (exported, uploaded with location, sent with a signer count, status changes, canceled, signed copy downloaded), newest first, grouped by day; clicking an entry opens the file.
  - The Activity log is stored in `data.json` (`activity`, capped at 200 entries, sanitised on load, follows renames). It is per device and never holds signer names or emails (invariant 8), only counts. `CloudService` records cloud events through an optional `log` dependency; `main.ts` records exports.
  - The tracking folder gets a `README.md` explaining the notes. It is created with the first tracking note, or on load when the folder already has notes; it is never overwritten and has no `lumin_*` properties, so it is never read as a tracking note.
  - **No content sync.** An upload is a one-time copy. Lumin's API has no endpoint to download or replace a document's content, so edits in Lumin don't reach the vault and later vault edits don't reach Lumin. The only thing that comes back is the signed copy, saved as a new file.
- **Consequences:** Activity isn't shared across devices (tracking notes still are). Edits after upload are flagged and can be re-uploaded as a new document ([D-27](#d-27)).

<a id="d-27"></a>
## D-27 · "Edited since upload" and Upload new version

- **Date:** 2026-12-03 · **Status:** Accepted
- **Context:** With no content sync (D-26), a PDF edited in the vault after upload silently differs from the copy in Lumin.
- **Decision:**
  - When a PDF is uploaded or sent for signature, the tracking note records the local file's size, modification time and SHA-256 (`lumin_uploaded_size`, `lumin_uploaded_modified`, `lumin_uploaded_sha256`).
  - The panel flags a Cloud PDF as **Edited since upload** when its size differs or its modification time is more than 2 s later (`src/shared/changes.ts`). This is cheap enough for every row; no file is read to draw the panel.
  - **Upload new version** (an icon on flagged rows, and in the ⋯ menu) first compares the SHA-256. If it matches, nothing is sent and the snapshot is refreshed (this clears false alarms such as sync touching the file). Otherwise it always shows the upload confirmation (`context: 'newVersion'`), preselecting where the previous version was saved, uploads a **new** Lumin document, and points the same tracking note at it (status back to Shared; the old request, due date and signed-copy link are cleared from the note).
  - Not offered while out for signature: the request is for the earlier file, so the user cancels first.
- **Consequences:** The previous document stays in Lumin (the API can't delete or replace it); the confirmation says so. Notes created before this change have no snapshot and are never flagged until they are uploaded or sent again.

<a id="d-28"></a>
## D-28 · Signing is switched off until there is a clearer plan

- **Date:** 2026-12-03 · **Status:** Accepted · Pauses D-05, D-08 and the signing parts of D-13, D-26 and D-27 (they stay valid for when signing returns)
- **Context:** Lumin's signature API is on a paid quota. The test workspace is allowed 0 requests per hour, so sending can't be verified end to end, and shipping a main action that fails for most users is worse than not showing it.
- **Decision:**
  - One switch, `FEATURES.signing` in `src/shared/features.ts`, is `false`. The code, the tests and the docs for signing stay in the repo.
  - While it is off, `main.ts` registers no signing command (send, cancel, refresh status, download signed copy), adds no **Send for signature** file-menu item, gives the panel no signing actions, and the settings tab hides **Status check interval** and **Signed copies folder**.
  - `CloudService` is the backstop: `sendForSignature`, `cancel`, `refresh` and `downloadSigned` throw `SigningDisabledError` before reading a file, asking for confirmation or making a request; `pendingRecords` returns nothing, so the poller never calls the API. No `/signature_request` endpoint is reached.
  - Unit tests turn the switch on through `CloudDeps.signingEnabled` so the code stays covered; `test/features.test.ts` pins the shipped behaviour. The integration test's signature cases run only with `LUMIN_TEST_SIGNING=1`.
- **Consequences:** The plugin is, for now, Export to PDF plus upload to Lumin. Tracking notes written while signing was on keep their properties and last known status, which is no longer refreshed; **View** still opens the request in Lumin, where it can be checked or canceled. Invariants 2 and 5 are unchanged and apply again as soon as the switch is on. Turning it on is a product decision: update this entry, `test/features.test.ts`, the README and the CHANGELOG together. Signing-related UX work is parked in [UX_PLAN.md](UX_PLAN.md#6-when-signing-comes-back).

<a id="d-29"></a>
## D-29 · Panel wording and the scope of the UX fixes

- **Date:** 2026-12-03 · **Status:** Accepted and built (steps in [UX_PLAN.md](UX_PLAN.md)) · Supersedes the Offline / Cloud wording of D-25 and D-26
- **Context:** A UX review found that "Cloud" reads as "synced" although an upload is a one-time copy, that one PDF can end up with several copies in Lumin, and that **View** doesn't say which copy it opens. The plugin can't read a document's state from Lumin, so it can only report what it did itself.
- **Decision:**
  - A PDF is labelled **Local** or **Last uploaded on &lt;date&gt;** (plain **Uploaded** when the date wasn't recorded). The date is stored in the tracking note as `lumin_uploaded_at`. Filter chips are All / Local / Uploaded.
  - Uploading a file that this device uploaded before always asks first and says so, even when "Confirm before sharing" is off, because a duplicate in Lumin can't be removed from the plugin.
  - Links to earlier uploads of the same PDF are not kept. The note points at the latest upload only; the Activity tab shows when earlier ones happened.
  - Signed copies listed as files to upload are left as they are while signing is off (D-28) and handled when it returns.
  - The label moves from a pill next to the name to the start of the line under it, so long names keep the full width. Dates follow the system locale ("Dec 2" or "2 Dec").
  - The user-visible verb is **Upload** everywhere. The command is **Upload PDF** (the directory lint forbids the plugin name in command names); its ID stays `share-to-workspace`.
- **Consequences:** "Last" tells the user there may be earlier copies without the panel tracking them. Notes written before the date was recorded show **Uploaded** until the file is uploaded again or the date is backfilled from the Activity log. The duplicate warning relies on the per-device Activity log, so it is best effort.

## D-30 · Feature-first plugin name, new ID and repository name

**Status:** Accepted

**Context.** The plugin was listed as "Lumin" (ID `lumin`) in the repository `lumin-for-Obsidian`. People browsing the community plugins search for what a plugin does, and the main feature that works without an account is Export to PDF with a live preview. Obsidian also asks that plugin names and IDs don't contain "Obsidian".

**Decision.** Before the first directory submission:
- Name: **PDF Export with Live Preview**. Lumin is left out of the name to keep it short in the command palette and the directory, and so it doesn't suggest that exporting needs a Lumin account. Lumin still shows as the author and in the description.
- ID: `pdf-export-live-preview` (`advanced-pdf-export` is already taken by another plugin).
- Repository: `luminpdf/obsidian-pdf-export-live-preview`.
- The README leads with the export features and puts Lumin upload after them.

**Consequences.** The ID can't change after the plugin is in the directory. Anyone who installed a build with the old ID by hand must reinstall into `.obsidian/plugins/pdf-export-live-preview/`; their settings in the old folder aren't carried over, and hotkeys bound to the old command IDs must be set again. The API key is unaffected, because the secret ID `lumin-api-key` doesn't depend on the plugin ID (D-03). In-app labels (panel title "Lumin", the `lumin_*` properties and the `Lumin/Tracking/` folder) are unchanged.
