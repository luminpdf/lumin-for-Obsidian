# Decision log

Each entry records a choice that the code alone doesn't explain, especially where research disagreed with the original brief.

**Rules**
- The two-zone model (PRD §4) and the technical invariants (PRD §7.1) are fixed product decisions. No entry here changes them.
- Statuses: **Accepted** (in effect), **Needs owner** (in effect but a human should confirm), **Proposed**, **Superseded by D-xx**.
- Add new entries at the end with the next ID. Don't renumber. To reverse a decision, add a new entry and mark the old one superseded.

**Next ID: D-21**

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
| [D-17](#d-17) | Copyright holder placeholder "Lumin" | Needs owner |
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

- **Date:** 2026-11-30 · **Status:** Needs owner
- **Decision:** `LICENSE` and the manifest `author` say "Lumin" as a placeholder. Replace with the legal entity name before submitting to the directory (PRD Q5).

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
