# Decisions

Each entry records a point where research disagreed with the plan or where the plan left a choice open. Sections 2 (two-zone model) and 3 (technical invariants) of the plan are not changed by any entry here.

Status: **Accepted** means implemented. **Needs owner** means a human should confirm.

## D-01 Auth: API key first, OAuth later — Accepted / Needs owner

The plan assumed API keys. Research found OAuth 2.0 with PKCE, but public clients get no refresh token (hourly re-authorization). It's also unclear whether a user from another workspace can authorize an app registered in Lumin's workspace.

API keys can only be created by **Workspace Owners**, so members and admins can't use the plugin with key auth.

Decision: the first version uses API keys. Auth sits behind `LuminClient`'s credential provider, so OAuth can be added without touching callers.

Owner question: can Lumin register a public OAuth app usable by any Lumin user with an `obsidian://` redirect URI, and can public clients get refresh tokens?

## D-02 Header `X-API-Key`, not `Authorization: API-key` — Accepted

Verified on both hosts: `Authorization: API-key …` is treated as missing credentials, while `X-API-Key` is recognized. The API reference page should be fixed. Reported here for the docs team.

## D-03 Key storage and Disconnect — Accepted

SecretStorage is shared across plugins and has no delete method. The plugin stores the key under its own fixed secret ID `lumin-api-key`. It's entered through a password field in a "Connect account" modal, not the shared-secret picker. That way "Disconnect" can clear exactly what the plugin wrote: it overwrites the secret with an empty string, which the plugin treats as "not connected". `data.json` never holds the key or a reference to a user-chosen secret.

## D-04 Send for signature re-sends the file — Accepted / Needs owner

`POST /signature_request/send` can't reference a workspace document. To keep the two-zone model (a document in the signature flow is in Shared), sending a **Local** file for signature does two uploads after **one** confirmation:

1. `POST /documents`. The file enters the workspace, and the tracking note is created with `shared` status.
2. `POST /signature_request/send` with the same bytes. The status becomes `signing`.

The UploadGate modal states both uploads, the destination workspace, and every recipient. If step 2 fails, the document stays `shared` and the user can retry. For a file already in Shared, only step 2 runs, and the gate still confirms the recipients.

Owner question: can the API accept a `document_id` (or confirm that signature requests appear in the workspace), so the file only leaves the device once?

## D-05 Status mapping — Accepted

| API `status` | Plugin state |
|--------------|--------------|
| (no tracking note) | `local` |
| document uploaded, no request | `shared` |
| `WAITING_FOR_PROCESSING`, `NEED_TO_SIGN`, `WAITING_FOR_OTHERS` | `signing` |
| `APPROVED` | `signed` |
| `REJECTED` | `rejected` |
| `CANCELLED` | `canceled` |
| `FAILED` | `failed` (added: the API has this terminal state, the plan did not) |
| pending status and `expires_at` in the past | `expired` (derived locally: the API has no `EXPIRED`) |

The raw API status is also stored (`lumin_api_status`), so the derivation can be audited.

## D-06 Endpoint paths corrected — Accepted

The upload path is `POST /documents` (the plan said `/documents/upload`). Workspace info is `GET /workspaces/info`.

## D-07 "Message" field in the send modal — Accepted / Needs owner

The API has no free-text message for signers. The modal's message field maps to `custom_email.title` (the email heading), and the request title doubles as `custom_email.subject_name`. `sender_email` is never set. The modal labels the field "Email heading", so users aren't promised a body text.

## D-08 Shared tab shows plugin-uploaded documents only — Accepted

There is no list-documents endpoint, so the Shared tab is built from tracking notes alone.

## D-09 Multipart nested fields use bracket notation — Accepted, needs sandbox verification

`signers[0][email_address]`, `location[type]`, `document_data[file]`. This is isolated in `buildMultipart` and its field-flattening helper, so a different convention is a one-function change.

## D-10 Signed copy download — Accepted

`GET /signature_request/{id}/file?type=agreement` with `Accept: application/pdf, application/json`. If JSON with `signed_url` comes back, the plugin fetches the URL **without** the API key header and only over `https`. The file is saved as `<original name> (signed).pdf` in the configurable folder (default `Lumin/Signed`). If that name exists, a suffix is added. The original is never overwritten.

## D-11 Mobile support — Accepted / Needs owner

`isDesktopOnly: false` (see RESEARCH.md §Mobile). Flip to `true` if the mobile pass in TESTING.md fails.

## D-12 Sandbox base URL is a setting — Accepted

Settings offer "Production" and "Sandbox" (default **Production** for end users). Development and integration tests use the sandbox through `LUMIN_API_BASE`. The sandbox isn't in public docs, so its existence is an open question for the API team.

## D-13 Plugin identity — Accepted

`id: lumin` and `name: Lumin` (both free in the directory). `minAppVersion: 1.11.4` (SecretStorage). MIT license.

## D-14 "Open in Lumin" command is named "Open document on the web" — Accepted

The official lint rule `obsidianmd/commands/no-plugin-name-in-command-name` rejects a command name containing the plugin name. Obsidian shows it as "Lumin: Open document on the web". The panel button keeps the tooltip "Open in Lumin". The command ID stays `open-in-lumin`.

## D-15 Unminified bundle — Accepted

The sample plugin minifies production builds. The bundle here is left unminified, so reviewers and users can read exactly what ships. That keeps clear of the "no obfuscation" policy. The bundle is about 60 KB.

## D-16 Declarative settings with fallback — Accepted

On Obsidian 1.13+ the settings tab uses `getSettingDefinitions()`, so it shows up in settings search. That satisfies `obsidianmd/settings-tab/prefer-setting-definitions`. `display()` remains as the fallback for 1.11.4–1.12, which `minAppVersion` still allows. Buttons avoid APIs newer than 1.11.4 (`setDestructive`), and the lint rule `obsidianmd/no-unsupported-api` checks this.

## D-17 Copyright holder — Needs owner

`LICENSE` and `manifest.json` say "Lumin". Replace with the legal entity name (and `authorUrl` if needed) before submitting to the directory.
