# Phase 0 research

Date: 2026-11-30. Sources: the Lumin developer docs index (`https://developers.luminpdf.com/llms.txt`), the OpenAPI spec published there (`openapi.json`, `lumin-openapi.yaml`), the Obsidian developer docs (GitHub `obsidianmd/obsidian-developer-docs`), the `obsidian` npm typings v1.14.4, and the Obsidian blog post "The future of Obsidian plugins" (2026-05-12).

"Verified" means a request was sent and its response observed. "Documented" means the docs say so but no authenticated call has been made yet, because no API key was available during research.

## Summary of answers

| # | Question | Answer | Confidence |
|---|----------|--------|------------|
| 1 | OAuth for third-party apps? | Yes. OAuth 2.0 authorization code flow, with public (PKCE) and private clients. API keys also exist. | Documented |
| 2 | Can `signature_request/send` take a direct upload? Size limit? | Yes. The `file` / `files` binary fields are sent as multipart. No limit is documented for this endpoint. `POST /documents` caps uploads at 20 MB on free plans and 200 MB on paid plans. | Documented |
| 3 | Can a signature request reference an uploaded document? | No. The request body has no `document_id`. The file has to be sent again (or passed as a public URL). The docs don't say whether the request shows up in the workspace document list. | Documented (absence) |
| 4 | Is there an endpoint to list workspace documents? | No. The Shared tab therefore lists only documents the plugin uploaded. | Documented (absence) |
| 5 | Request and signer statuses | See "Statuses" below. | Documented |
| 6 | Rate limits and free plan scope | Not documented in general. A few document tools have per-plan limits. API keys can only be created by a **Workspace Owner**. | Documented |
| 7 | Web links | Document: `preview_url` (from `POST /documents`). Signature request: `details_url` (from `GET /signature_request/{id}`). | Documented |
| 8 | SecretStorage | `app.secretStorage` with `setSecret`, `getSecret`, `listSecrets`. Available since **1.11.4**. There is no delete method. | Typings |
| 9 | Multipart with `requestUrl` | `body` takes a `string` or an `ArrayBuffer`, so the multipart body has to be built by hand. `requestUrl` works on desktop and mobile. | Typings / docs |
| 10 | Exporting Markdown to PDF locally | No public API. The first version handles existing PDFs only. | Typings (absence) |
| 11 | Manifest `id` / `name` rules | See "Obsidian directory" below. | Docs |
| 12 | Mobile | Recommend `isDesktopOnly: false`. See below. | Judgement |

Neither stop condition applies: direct client upload is documented, and the sandbox host is live (it returns a structured 401 to unauthenticated calls). Uploads to the sandbox still need to be **verified with a real key**. See `TESTING.md`.

## Lumin API

### Base URLs

- Production: `https://api.luminpdf.com/v1`. This is the only server listed in the OpenAPI spec.
- Sandbox: `https://api-sandbox.luminpdf.com/v1`. Not mentioned anywhere in the docs. It is live and returns the same error envelope as production (verified with unauthenticated and fake-key calls). How a developer gets a sandbox account or key is undocumented. **Open: confirm with the Lumin API team (integration@luminpdf.com).**

### Authentication (verified with a fake key)

Calls to `GET /v1/user/info` on both hosts with a deliberately invalid key:

| Header | Response `error_code` | Meaning |
|--------|-----------------------|---------|
| none | `missing_credentials` | not recognized |
| `X-API-Key: <key>` | `invalid_credentials` | **recognized** |
| `Authorization: API-key <key>` | `missing_credentials` | **not recognized**, despite what the API reference page says |
| HTTP Basic `<key>:` | `invalid_credentials` | recognized |
| `Authorization: Bearer <token>` | `token_inactive` | OAuth path recognized |

Decision: use `X-API-Key`. The error envelope is `{status_code, error_code, error_message, timestamp, path}`. The OpenAPI `Error` schema lists only `error_code` and `error_message`.

OAuth 2.0 (documented):
- Authorization URL `https://auth.luminpdf.com/oauth2/auth`, token URL `https://auth.luminpdf.com/oauth2/token`.
- Public (PKCE, S256) apps get **no refresh token**. Access tokens last 1 hour, after which the user has to authorize again.
- Redirect URIs must be `https://` or a custom app scheme. In principle `obsidian://lumin-auth` could work through `registerObsidianProtocolHandler`.
- Apps are registered by a Workspace Owner, with at most 5 per workspace. The docs don't say whether a user from **another** workspace can authorize an app registered in Lumin's own workspace. That has to be true for a public plugin.
- Scopes relevant here: `pdf:files`, `sign:requests`, `workspaces.read`, `profile.read`.

API keys (documented): long-lived, at most 4 active per account, and **only a Workspace Owner can create them**. Members and admins of a workspace can't get a key, so they can't use the plugin with key auth. This is the strongest argument for adding OAuth later.

### Endpoints used by the plugin

The paths below are corrected against the spec. The plan named some of them differently.

| Purpose | Method and path | Notes |
|---------|-----------------|-------|
| Check connection | `GET /user/info` | Returns `{id, email, name}`. The plan's `GET /user/info` is correct. |
| Workspace info | `GET /workspaces/info` | Returns `{id, name, owner, user_role, ...}`. `owner` is an email address and must not be logged. |
| List Spaces | `GET /workspaces/spaces?page=&limit=10\|25\|50` | Added to the docs after Phase 0. Returns `{page, limit, total_count, data: [{space_id, name, role_of_user, total_members, created_at}]}`. **Verified on production 2026-12-03** with the test key (shape as documented). Scope `workspaces.read`. |
| Upload to workspace | `POST /documents` | **Not** `/documents/upload`. JSON or multipart. Fields: `method=file-upload`, `document_name`, `location{type: workspace|space|personal, space_id?, folder_id?}`, `document_data{file | file_url}`. Returns `DocumentSummary{id, name, location{workspace_id,...}, size, mime_type, preview_url}`. Accepts PDF, DOCX, XLSX, PPTX, DOC, XLS, PNG, JPEG. Limit 20 MB (free) or 200 MB (paid). |
| Send for signature | `POST /signature_request/send` | Spec lists only `application/json`, but the schema has binary `file` / `files` fields and the walkthrough says "uploaded file (multipart)". Required: `title` (1–255 characters), `signers[] {email_address, name, group?}`, `expires_at` (epoch **ms**, in the future). Optional: `signing_type` (`SAME_TIME` or `ORDER`), `viewers[]`, `use_text_tags`, `custom_email{sender_email, subject_name, title}`. Returns 201 `{signature_request: {signature_request_id, created_at, status: WAITING_FOR_PROCESSING|FAILED}}`. |
| Get status | `GET /signature_request/{id}` | Returns `SignatureRequest{status, signers[].status, details_url, expires_at, reason?}`. |
| Cancel | `PUT /signature_request/cancel/{id}` | Returns `{signature_request_id, status: CANCELLED}`. |
| Download signed copy | `GET /signature_request/{id}/file?type=agreement|coc|merged` | Returns either JSON `{signed_url, expires_at(s)}` (URL valid for 30 minutes) or `application/pdf` binary. `coc` and `merged` require `APPROVED`. The older `/signature_request/files/...` endpoints were removed on 2026-05-27. |

There is no field for a "message to signers" in the request body. The closest are `custom_email.title` and `custom_email.subject_name`. See `DECISIONS.md` D-07.

### Multipart encoding of nested fields

The docs don't say how nested objects (`location`, `document_data`, `signers[]`) are encoded in multipart. The error envelope (`statusCode` / `timestamp` / `path`) looks like a NestJS exception filter. NestJS uses multer, and multer's `append-field` parses bracket notation (`signers[0][email_address]`, `location[type]`). The plugin uses bracket notation, and the encoder is a single, isolated function. **Must be verified on the sandbox** (`TESTING.md` T-2.3).

### Statuses

Signature request `status`: `WAITING_FOR_PROCESSING`, `NEED_TO_SIGN`, `WAITING_FOR_OTHERS`, `APPROVED`, `REJECTED`, `FAILED`, `CANCELLED`.

Signer `status`: `NEED_TO_SIGN`, `WAITING_FOR_OTHERS`, `APPROVED`, `REJECTED`, `FAILED`, `WAITING_FOR_PROCESSING`. A signer also has `is_approved`.

There is **no `EXPIRED` status** in the API. The plugin derives `expired` from `expires_at`. See D-05.

Initial status after send is `WAITING_FOR_PROCESSING`. Processing is asynchronous and moves to `NEED_TO_SIGN` or `WAITING_FOR_OTHERS` shortly after.

### Rate limits and plans

- No general rate limit is documented, and no rate-limit headers were seen on 401 responses. The plugin backs off on HTTP 429 and honours `Retry-After` if present.
- Plan-specific limits are documented only for some document tools: upload size (20 MB / 200 MB), compress, password, summarize. Nothing says which plans may call the signature endpoints.
- Webhooks exist (account and app level), but an Obsidian plugin has no public endpoint, so status comes from polling.

## Obsidian

### SecretStorage (typings v1.14.4, guide "Store secrets")

```ts
app.secretStorage.setSecret(id, value)   // id: lowercase alphanumeric with dashes; throws if invalid
app.secretStorage.getSecret(id)          // string | null
app.secretStorage.listSecrets()          // string[]
```

- `App.secretStorage` exists since **1.11.4**, so `minAppVersion` is `1.11.4`.
- Secrets are stored per vault in local storage and **shared across plugins**. The recommended UI is `SecretComponent`, which stores the secret's *name* in `data.json`.
- There is **no delete method**. Disconnect overwrites the plugin's own secret with an empty string, and the plugin treats an empty value as absent (D-03).

### `requestUrl`

- `requestUrl({url, method, contentType, body: string | ArrayBuffer, headers, throw})`.
- It bypasses CORS and works on desktop and mobile.
- There is no FormData support, so the multipart body is built by hand into an `ArrayBuffer`.
- With `throw: false` the plugin reads `status`, `json`, `arrayBuffer` and `headers` itself.

### Markdown to PDF

The public API has nothing for print or PDF export. "Export to PDF" is a core app command, and calling it through `app.commands` is not public API. The first version only handles existing `.pdf` files. Converting Markdown through Lumin (upload a DOCX or similar) belongs to the cloud zone and is out of scope for the first version.

### Obsidian directory

- `id`: lowercase letters and hyphens only, must not end with `plugin`, must not contain `obsidian`, and must be unique. `lumin` is free (checked against `community-plugins.json`, 11,077 entries).
- `name`: Basic Latin, no "Obsidian" or "Plugin". `Lumin` is free.
- `description`: at most 250 characters, ends with a period, starts with an action verb, capitalizes "PDF" and "Obsidian" correctly.
- Command IDs must not include the plugin ID. No default hotkeys. Sentence case in UI. No `innerHTML`. Use `normalizePath` on user-supplied paths. Prefer `FileManager.processFrontMatter`. Remove sample code.
- Policies: no obfuscation, no client-side telemetry, no self-updating. The README must disclose network use (which services and why), required accounts, and payment.
- Since 2026-05 every release is scanned automatically for policy, code quality and security, and scorecards will add declared capabilities (network, file system) later. Running `eslint-plugin-obsidianmd` (v0.6.0) locally is the closest equivalent.

### Mobile (question 12)

Recommendation: **`isDesktopOnly: false`**. Reasons:
- The plugin uses only `requestUrl`, the Vault API, `SecretStorage`, views and modals. All of these are cross-platform, and the lint config forbids Node and Electron imports.
- Approving signed documents on a phone is a realistic use case.

Risks: large PDFs are read fully into memory before upload, and the mobile UI is untested. `TESTING.md` includes a mobile pass. If that pass fails, flip to `true` before release.
