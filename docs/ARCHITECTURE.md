# Architecture

Developer guide to the code. Product intent is in [PRD.md](PRD.md); UI structure and copy are in [INFORMATION_ARCHITECTURE.md](INFORMATION_ARCHITECTURE.md).

## 1. Layers and zones

```
                    ┌──────────────────────────────┐
                    │ src/main.ts  (LuminPlugin)   │  wiring: commands, menus, view host, events
                    └──────┬───────────────┬───────┘
                           │               │
                ┌──────────▼───┐     ┌─────▼──────────┐
                │   src/ui/    │     │   src/cloud/   │  network zone
                │ view, modals,│────▶│ CloudService   │
                │ settings tab │     │ UploadGate ──┐ │
                └──────┬───────┘     │ LuminClient ◀┘ │── requestUrl ──▶ api.luminpdf.com
                       │             │ StatusPoller   │
                       │             └─────┬──────────┘
                       │                   │ uses (one way)
                ┌──────▼───────────────────▼──┐
                │        src/local/           │  Local zone: vault only, no network
                │ TrackingStore, VaultPort,   │
                │ pdfIndex, signedCopies, base│
                └──────────────┬──────────────┘
                               │
                ┌──────────────▼──────────────┐
                │        src/shared/          │  pure: types, state machine, frontmatter,
                │ (no obsidian import at all) │  paths, form validation
                └─────────────────────────────┘
```

Import rules. They're enforced by `eslint.config.mts` (`no-restricted-imports`, `no-restricted-globals`) and by `test/boundaries.test.ts`.

| From \ To | shared | local | cloud | ui | `requestUrl` / `fetch` |
|-----------|:------:|:-----:|:-----:|:--:|:----------------------:|
| shared | ✓ | ✗ | ✗ | ✗ | ✗ (and no `obsidian` import) |
| local | ✓ | ✓ | ✗ | ✗ | ✗ |
| cloud | ✓ | ✓ | ✓ | ✗ | only `luminClient.ts` |
| ui | ✓ | ✓ | ✓ | ✓ | ✗ |
| main | ✓ | ✓ | ✓ | ✓ | ✗ |

## 2. Modules

### `src/shared/` (pure)

| File | Responsibility |
|------|----------------|
| `types.ts` | `DocState`, `TrackedState`, `TrackingRecord`, the API status list |
| `state.ts` | State machine (`canTransition`), action guards (`canShare`, `canSend`, `canCancel`, `canRefresh`, `canDownload`), `mapApiStatus`, labels, group order |
| `frontmatter.ts` | `lumin_*` property names (`FM`), `writeRecord` / `readRecord`, wiki-link helpers |
| `paths.ts` | `basename`, `stem`, `safeFileName`, `availablePath` (never overwrite), `formatBytes` |
| `signatureForm.ts` | Signature form model, defaults (due date in 14 days), `validateForm` |

### `src/local/` (vault, no network)

| File | Responsibility |
|------|----------------|
| `vaultPort.ts` | `VaultPort` interface: the Local zone's only view of the vault |
| `obsidianVaultPort.ts` | `VaultPort` over the public Vault, FileManager and MetadataCache APIs (`processFrontMatter`, `createBinary`, ...) |
| `trackingStore.ts` | In-memory index of tracking notes. `load`, `create`, `update`, `forSource`, `forNote`, `resolve`, `stateOf`, plus vault event handlers `handleRename`, `handleDelete`, `handleCreate`. Emits change events. |
| `baseFile.ts` | Content of `Lumin documents.base`, created once |
| `pdfIndex.ts` | `listPdfs`, `isPdfPath` |
| `signedCopies.ts` | `saveSignedCopy` picks a free name and refuses to overwrite |

### `src/cloud/` (network)

| File | Responsibility |
|------|----------------|
| `luminClient.ts` | **The only HTTP client.** `call()` adds `X-API-Key`, sets `throw: false`, retries 429/503 up to 2 times (honours `Retry-After`, capped at 30 s), and maps errors. Endpoints: `getUserInfo`, `getWorkspaceInfo`, `testKey`, `uploadDocument`*, `sendSignatureRequest`*, `getSignatureRequest`, `cancelSignatureRequest`, `downloadSignedFile`. *Requires a gate ticket. |
| `multipart.ts` | `flattenFields` (bracket notation) and `buildMultipart` into an `ArrayBuffer` |
| `gateTicket.ts` | Opaque single-use tickets: `issueTicket`, `consumeTicket` (checks file name, size, recipients, and remaining uses) |
| `uploadGate.ts` | `UploadGate.approve(plan)`: validates the plan, asks the user (always for `sign`, optionally for `share`), issues a ticket |
| `cloudService.ts` | Use cases: `connect`, `testConnection`, `disconnect`, `share`, `sendForSignature`, `cancel`, `refresh`, `refreshAll`, `pendingRecords`, `downloadSigned` |
| `statusPoller.ts` | Interval polling with the run conditions (panel open, connected, something pending) and suspension on auth errors |
| `credentials.ts` | `SecretStorageCredentials` (ID `lumin-api-key`; clearing writes `''`) |
| `errors.ts` | `NotConnectedError`, `NetworkError`, `FileTooLargeError`, `GateError`, `LuminApiError`, and `describeError` → notice text |

### `src/ui/`

| File | Responsibility |
|------|----------------|
| `luminView.ts` | `LuminView` (ItemView, type `lumin-panel`) with Local and Shared workspace tabs. Depends only on the `ViewHost` interface; cloud actions are optional. |
| `uploadConfirmModal.ts` | The gate's confirmation dialog (`UploadConfirmModal.ask(app, plan)`) |
| `sendSignatureModal.ts` | Signature form (`SendSignatureModal.ask`) |
| `connectModal.ts` | API key entry, verify-then-store |
| `confirmModal.ts` | Generic yes/no (cancel request) |
| `settingsTab.ts` | Declarative `getSettingDefinitions()` (1.13+) plus a `display()` fallback |

### `src/main.ts`

Builds the object graph in `onload`, registers the view, ribbon, commands and file menu, and subscribes to vault `rename` / `delete` / `create` after layout is ready. Wraps actions in `run()`, which turns errors into notices.

```
settings ─┐
          ├─ ObsidianVaultPort ─ TrackingStore
App ──────┤
          ├─ SecretStorageCredentials ─┐
          │                            ├─ LuminClient ─┐
          │                            │               ├─ CloudService ─ StatusPoller
          └─ UploadGate(UploadConfirmModal.ask) ───────┘
```

## 3. Key mechanisms

### 3.1 Upload gate tickets

Every upload method on `LuminClient` takes a `GateTicket` first and calls `consumeTicket` before building the request.

```
CloudService ──plan──▶ UploadGate.approve ──(modal)──▶ issueTicket(approved) ──▶ GateTicket
CloudService ──ticket+bytes──▶ LuminClient.uploadDocument / sendSignatureRequest
                                 └─ consumeTicket: issued here? uses left? same file name/size? same recipients?
```

- `Ticket` is not exported, and issued tickets are tracked in a `WeakMap`, so a structurally identical fake object fails.
- A share ticket allows 1 upload. A sign ticket allows 1 send, plus 1 upload if the file was Local ([D-04](DECISIONS.md#d-04)).
- `test/uploadGate.test.ts` statically checks three things: only `uploadGate.ts` issues tickets, `consumeTicket` runs before `this.call(`, and every caller of an upload method calls `gate.approve(`.

### 3.2 Tracking store

- The source of truth is the notes' frontmatter. `TrackingStore` keeps a `Map<notePath, TrackingRecord>` that it builds by scanning the tracking folder (`load`) and then keeps current on every write.
- Writes go through `VaultPort.updateFrontmatter`, which uses `FileManager.processFrontMatter`.
- Vault events keep paths in sync. A rename of a note rekeys it; a rename of a source or signed copy patches the note. Deleting a note drops it, which makes the PDF Local. Deleting a source sets `sourceMissing`. Deleting a signed copy clears the link.

### 3.3 Status mapping and polling

- `mapApiStatus(apiStatus, expiresAtMs, now)`: `APPROVED`→signed, `REJECTED`→rejected, `CANCELLED`→canceled, `FAILED`→failed. Anything else is pending → `signing`, or `expired` if past due. Unknown values count as pending.
- `refresh` writes only when something changed.
- `StatusPoller.tick()` returns early if a tick is already running, if not connected, or if nothing is pending. A 401 or `NotConnectedError` suspends polling until `resume()` (called after a successful connect). Network errors and 5xx retry on the next tick.

### 3.4 Errors

`LuminClient` throws typed errors, `CloudService` lets them propagate, and `main.run()` shows `describeError(e)` in a `Notice`. Nothing is written to the console.

## 4. Lumin API usage

| Use | Request | Notes |
|-----|---------|-------|
| Verify key | `GET /user/info`, `GET /workspaces/info` | The workspace `{id, name}` is cached in settings. `owner` (an email) is discarded. |
| Share | `POST /documents` multipart: `method=file-upload`, `document_name`, `location[type]`, `document_data[file]` | Response: `id`, `preview_url`, `location.workspace_id` |
| Send | `POST /signature_request/send` multipart: `title`, `expires_at` (ms), `signing_type`, `signers[i][email_address|name|group]`, `custom_email[title|subject_name]`, `file` | Initial status `WAITING_FOR_PROCESSING` |
| Status | `GET /signature_request/{id}` | `status`, `details_url`, `expires_at`, `signers[]` |
| Cancel | `PUT /signature_request/cancel/{id}` | |
| Signed file | `GET /signature_request/{id}/file?type=agreement`, `Accept: application/pdf, application/json` | PDF bytes, or `signed_url` (fetched without the key, `https` only, `%PDF` check) |

Base URLs: `https://api.luminpdf.com/v1` and `https://api-sandbox.luminpdf.com/v1`. See [RESEARCH.md](RESEARCH.md) for evidence.

## 5. Tests

| File | Covers |
|------|--------|
| `test/boundaries.test.ts` | Zone import rules, no network primitives in local/shared, single HTTP client |
| `test/uploadGate.test.ts` | Gate behaviour plus static "every upload goes through the gate" checks |
| `test/luminClient.test.ts` | Headers, not connected means no requests, error mapping, retries, ticket enforcement, multipart body, download path, credentials |
| `test/trackingStore.test.ts` | Create, reload, rename, delete, external create, signed-copy naming |
| `test/cloudService.test.ts` | Connect, disconnect, share; canceling sends nothing |
| `test/signing.test.ts` | One confirmation, upload-then-send, failure keeps `shared`, cancel, form validation |
| `test/status.test.ts` | Refresh mapping, expired, no-op writes, refreshAll, download, poller rules |
| `test/state.test.ts` | State machine, frontmatter round trip, paths, settings sanitising |
| `test/integration/lumin.integration.test.ts` | Real API (skipped without `LUMIN_API_KEY`) |

Helpers: `test/mocks/obsidian.ts` (aliased as `obsidian` in `vitest.config.ts`), `test/fakeVault.ts` (in-memory `VaultPort`), `test/helpers.ts` (`MockHttp`, `MemoryCredentials`, responses), `test/setup.ts` (CloudService fixture).

## 6. How to extend

**Add an API call**
1. Add a method to `LuminClient` that uses `this.call()`. Never import `requestUrl` anywhere else.
2. If it uploads file bytes, take a `GateTicket` first and `consumeTicket` before `this.call`, then extend `ApprovedUpload` / `UploadPlan` and the confirmation modal so the user sees what's sent.
3. Add the use case to `CloudService`, and the wiring in `main.ts` (`run()` for errors).
4. Test with `MockHttp`. Extend the integration test if possible.

**Add a state**: update `DocState` / `TrackedState`, `TRANSITIONS`, the guards, `STATE_LABEL`, `SHARED_GROUP_ORDER`, `mapApiStatus`, `readRecord`'s accepted list, CSS `.lumin-badge-*`, and the IA table.

**Add a setting**: update `LuminSettings`, `DEFAULT_SETTINGS`, `sanitizeSettings` (whitelist), both rendering paths in `settingsTab.ts` (definitions and `display()`), and `apply()`.

**Add a tracking property**: add it to `FM`, `TrackingRecord`, `writeRecord` / `readRecord`, and optionally the base file columns.

## 7. Build and release

- `npm run build` runs `tsc --noEmit`, then esbuild bundles `src/main.ts` into `main.js` (CJS, ES2021, **unminified**, [D-15](DECISIONS.md#d-15)).
- Release assets: `main.js`, `manifest.json`, `styles.css`. Bump the version with `npm version <x.y.z>` (`version-bump.mjs` updates `manifest.json` and `versions.json`). Tags have no `v` prefix (`.npmrc`).
- CI (`.github/workflows/ci.yml`) runs lint, test and build on pushes to `main` and `feat/**`.
