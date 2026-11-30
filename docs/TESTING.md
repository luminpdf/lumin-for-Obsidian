# Testing

## Automated

```bash
npm test          # unit tests (HTTP mocked), zone-boundary and upload-gate checks
npm run lint      # eslint-plugin-obsidianmd + boundary rules
npm run build     # type check + bundle
```

### Integration test (real API)

`test/integration/lumin.integration.test.ts` runs the cloud flow against the real API. It is skipped unless `LUMIN_API_KEY` is set.

```bash
git clone https://github.com/nhantct-lumin/lumin-for-Obsidian.git
cd lumin-for-Obsidian
git checkout feat/lumin-plugin-mvp
npm ci
printf 'LUMIN_API_KEY=%s\n' '<key>' > .env.local   # gitignored; or export LUMIN_API_KEY
npm run test:integration                             # LUMIN_ENV=sandbox to use the sandbox
```

In the key's workspace it:
- uploads two small generated PDFs named "Lumin Obsidian integration test ..."
- creates signature requests to `@example.com` addresses only
- cancels every request it created

The uploaded documents stay in the workspace; delete them by hand if needed. The console output shows statuses, IDs and hosts, never the key or signer emails. It covers T-2.1, T-2.4, T-3.5, T-3.6 (signer groups), T-3.7, T-3.9, and the download path of T-4.6 (an agreement file can be fetched before signing).

## Manual checklist

Install by copying `main.js`, `manifest.json` and `styles.css` into `<vault>/.obsidian/plugins/lumin/`. Use a throwaway vault. Watch network traffic in the developer tools (View → Toggle developer tools → Network, "Preserve log" on).

### Phase 1: Local zone

- [ ] T-1.1 Enable the plugin with no key configured. Open the Lumin panel and switch between both tabs. **The Network tab shows no request** to any `luminpdf.com` host.
- [ ] T-1.2 The Local tab lists every PDF in the vault, and the filter narrows the list.
- [ ] T-1.3 Add, rename and delete a PDF. The list updates.
- [ ] T-1.4 Create a tracking note by hand in `Lumin/` with `lumin_source: "[[some.pdf]]"` and `lumin_status: shared`. The PDF shows as Shared, and the note appears under Shared workspace.
- [ ] T-1.5 Rename that PDF. `lumin_source` follows the new path.
- [ ] T-1.6 Delete the PDF. `lumin_source_missing` becomes `true` and the row says "Local file deleted".
- [ ] T-1.7 Delete the tracking note. The PDF goes back to Local.

### Phase 2: Connection and Shared workspace (sandbox)

Set **Server → Sandbox** in settings and use a sandbox API key from a workspace owner account.

- [ ] T-2.1 "Connect account" with a wrong key shows "Lumin rejected your API key" and stores nothing. In the developer console, `app.secretStorage.getSecret('lumin-api-key')` is empty or null.
- [ ] T-2.2 Connect with a valid key. The settings show "Connected to <workspace>". `data.json` in the plugin folder contains no key.
- [ ] T-2.3 Right-click a PDF → "Share to Lumin workspace". The confirmation shows file name, size and workspace. Click **Cancel**: the Network tab shows **no** request.
- [ ] T-2.4 Repeat and click **Upload**. One `POST /v1/documents` goes out. The document appears in the Lumin web app. `Lumin/<name>.md` is created with `lumin_status: shared`, `lumin_document_id` and `lumin_url`. `Lumin/Lumin documents.base` exists. **This verifies the multipart encoding (D-09).**
- [ ] T-2.5 "Open document on the web" (command or panel button) opens `lumin_url`.
- [ ] T-2.6 Turn off "Confirm before sharing" and share another PDF. It uploads without a dialog.
- [ ] T-2.7 Upload a PDF over 20 MB on a free plan. A readable "too large" notice appears and no tracking note is created.
- [ ] T-2.8 "Disconnect account". `getSecret('lumin-api-key')` returns `''`, the settings show "Not connected", and tracking notes remain.

### Phase 3: Send for signature (sandbox)

Use only `example.com` addresses you control, or a test inbox on the sandbox.

- [ ] T-3.1 On a **Local** PDF, run "Send for signature". The form opens (title, signing order, signers, due date, email heading) and the Network tab is still empty.
- [ ] T-3.2 Submit an invalid form (no signer, bad email, past date). Inline errors appear and nothing is sent.
- [ ] T-3.3 Submit a valid form. **Exactly one** confirmation appears. It says the file will be uploaded to the workspace, gives the workspace name, and lists every recipient (with order if signing order is on).
- [ ] T-3.4 Click **Cancel** in that confirmation. The Network tab shows **no** request, and no tracking note is created.
- [ ] T-3.5 Repeat and confirm. `POST /v1/documents` goes out, then `POST /v1/signature_request/send`. The tracking note shows `lumin_status: signing` and a `lumin_signature_request_id`. Signers receive the email.
- [ ] T-3.6 With signing order on, only group 1 is emailed first. **This verifies `signers[i][group]` in multipart (D-09).**
- [ ] T-3.7 On a **Shared** PDF, send for signature. The confirmation does not mention a workspace upload, and only `POST /signature_request/send` goes out.
- [ ] T-3.8 Turn off "Confirm before sharing". Sending for signature still asks.
- [ ] T-3.9 "Cancel signature request" asks to confirm. After confirming, the status becomes `canceled`, and the request shows as canceled on the Lumin web app.

### Phase 4: Status and signed copies (sandbox)

- [ ] T-4.1 With the panel open and one request out for signature, a `GET /v1/signature_request/{id}` goes out every *N* minutes (the setting). Close the panel and the requests stop.
- [ ] T-4.2 With no request out for signature, the open panel makes **no** periodic requests.
- [ ] T-4.3 Sign as each signer. "Refresh status" moves the note to `signed`, and `lumin_api_status: APPROVED` matches the request on the Lumin web app.
- [ ] T-4.4 Reject as a signer, then refresh. The note shows `rejected`.
- [ ] T-4.5 Create a request due tomorrow and let it pass its due date (or use the API to shorten it). After refresh it shows `expired`, and `lumin_api_status` keeps the raw API value.
- [ ] T-4.6 "Download signed copy" saves `Lumin/Signed/<name> (signed).pdf` (or the configured folder) and opens it. The original PDF is unchanged (same size and modified time). `lumin_signed_copy` links the new file.
- [ ] T-4.7 Download again. A second file `<name> (signed) 2.pdf` is created. Nothing is overwritten.
- [ ] T-4.8 Open `Lumin/Lumin documents.base`. Tracking notes are grouped by status.
- [ ] T-4.9 Revoke the API key in Lumin while the panel is open. One "rejected your API key" notice appears and polling stops. Reconnecting resumes it.

### Phase 5: Errors, compliance, mobile

- [ ] T-5.1 Turn off the network and share a file. "Could not reach Lumin" appears, and no tracking note is created.
- [ ] T-5.2 Put an invalid key into secret storage by hand (`app.secretStorage.setSecret('lumin-api-key','x')`) and refresh. "Lumin rejected your API key" appears.
- [ ] T-5.3 Try a file over 200 MB. The plugin refuses before showing the confirmation, and nothing is sent.
- [ ] T-5.4 `npm run lint` reports 0 errors and 0 warnings.
- [ ] T-5.5 Search Obsidian settings (1.13+) for "tracking folder". The Lumin setting appears.
- [ ] T-5.6 On Obsidian 1.11.x or 1.12.x the settings tab renders through the `display()` fallback.
- [ ] T-5.7 **Mobile** (iOS or Android): open the panel, share a small PDF, send for signature, refresh, download the signed copy. If any step fails, set `isDesktopOnly: true` (D-11).
- [ ] T-5.8 Read `main.js`. It is readable, has no telemetry, and its only network calls go through `requestUrl` in the LuminClient code.
