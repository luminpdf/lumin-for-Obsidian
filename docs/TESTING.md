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
git clone https://github.com/luminpdf/obsidian-pdf-export-live-preview.git
cd obsidian-pdf-export-live-preview
npm ci
printf 'LUMIN_API_KEY=%s\n' '<key>' > .env.local   # gitignored; or export LUMIN_API_KEY
npm run test:integration                             # LUMIN_ENV=sandbox to use the sandbox
```

The signature cases (send, download, cancel) are skipped unless `LUMIN_TEST_SIGNING=1` is also set. Lumin's signature API is on a paid quota and signing is switched off in the plugin ([D-28](DECISIONS.md#d-28)), so by default the test only connects, uploads one PDF and disconnects.

In the key's workspace it:
- uploads two small generated PDFs named "Lumin Obsidian integration test ..."
- creates signature requests to `@example.com` addresses only
- cancels every request it created

The uploaded documents stay in the workspace; delete them by hand if needed. The console output shows statuses, IDs and hosts, never the key or signer emails. It covers T-2.1, T-2.4, T-3.5, T-3.6 (signer groups), T-3.7, T-3.9, and the download path of T-4.6 (an agreement file can be fetched before signing).

## Manual checklist

Install by copying `main.js`, `manifest.json` and `styles.css` into `<vault>/.obsidian/plugins/pdf-export-live-preview/`. Use a throwaway vault. Watch network traffic in the developer tools (View → Toggle developer tools → Network, "Preserve log" on).

### Phase 1: Local zone

- [ ] T-1.1 Enable the plugin with no key configured. Open the Lumin panel and switch between the All, Local and Uploaded filters. **The Network tab shows no request** to any `luminpdf.com` host.
- [ ] T-1.2 The panel lists every PDF in the vault as **Local · <folder>**. Search narrows the list.
- [ ] T-1.3 Add, rename and delete a PDF. The list updates.
- [ ] T-1.4 Create a tracking note by hand in `Lumin/Tracking/` with `lumin_source: "[[some.pdf]]"` and `lumin_status: shared`. The PDF shows as **Uploaded** (no date is known) with a **View** button.
- [ ] T-1.5 Rename that PDF. `lumin_source` follows the new path.
- [ ] T-1.6 Delete the PDF. `lumin_source_missing` becomes `true` and the row says "Local file deleted".
- [ ] T-1.7 Delete the tracking note. The PDF goes back to Local.

### Phase 2: Connection and Shared workspace (sandbox)

Set **Server → Sandbox** in settings and use a sandbox API key from a workspace owner account.

- [ ] T-2.1 "Connect account" with a wrong key shows "Lumin rejected your API key" and stores nothing. In the developer console, `app.secretStorage.getSecret('lumin-api-key')` is empty or null.
- [ ] T-2.2 Connect with a valid key. The settings show "Connected to <workspace>". `data.json` in the plugin folder contains no key.
- [ ] T-2.3 Right-click a PDF → "Upload to Lumin". The confirmation shows file name, size and workspace. Click **Cancel**: the Network tab shows **no** request.
- [ ] T-2.4 Repeat and click **Upload**. One `POST /v1/documents` goes out. The document appears in the Lumin web app. `Lumin/Tracking/<name> (Lumin).md` is created with `lumin_status: shared`, `lumin_document_id`, `lumin_url` and `lumin_uploaded_at`. No `.base` file is created. The row reads **Last uploaded on <today>**, and hovering the label shows where it was saved (`lumin_location`). **This verifies the multipart encoding (D-09).**
- [ ] T-2.5 "Open document on the web" (command or panel button) opens `lumin_url`.
- [ ] T-2.6 Turn off "Confirm before uploading" and upload another PDF. It uploads without a dialog.
- [ ] T-2.7 Upload a PDF over 20 MB on a free plan. A readable "too large" notice appears and no tracking note is created.
- [ ] T-2.8 "Disconnect account". `getSecret('lumin-api-key')` returns `''`, the settings show "Not connected", and tracking notes remain.

### Signing switched off (D-28)

- [ ] T-8.1 Command palette, typing "Lumin": no **Send for signature**, **Refresh status**, **Download signed copy** or **Cancel signature request**.
- [ ] T-8.2 Right-click a PDF: **Upload to Lumin** only, no **Send for signature with Lumin**.
- [ ] T-8.3 Panel: the ⋯ menu of a Local and of an uploaded PDF has no signing item, and the toolbar has no **Refresh status** icon.
- [ ] T-8.4 Settings → Lumin: no **Status check interval** and no **Signed copies folder**.
- [ ] T-8.5 Leave the panel open for longer than the old check interval with the Network tab open: no `/signature_request` request goes out.
- [ ] T-8.6 Upload, View and Upload new version work as before (T-2.x, T-7.x).

### Phase 3: Send for signature (sandbox)

> Skip Phases 3 and 4 while signing is switched off ([D-28](DECISIONS.md#d-28)). They apply again when `FEATURES.signing` is `true`.

Use only `example.com` addresses you control, or a test inbox on the sandbox.

- [ ] T-3.1 On a **Local** PDF, run "Send for signature". The form opens (title, signing order, signers, due date, email heading) and the Network tab is still empty.
- [ ] T-3.2 Submit an invalid form (no signer, bad email, past date). Inline errors appear and nothing is sent.
- [ ] T-3.3 Submit a valid form. **Exactly one** confirmation appears. It says the file will be uploaded to the workspace, gives the workspace name, and lists every recipient (with order if signing order is on).
- [ ] T-3.4 Click **Cancel** in that confirmation. The Network tab shows **no** request, and no tracking note is created.
- [ ] T-3.5 Repeat and confirm. `POST /v1/documents` goes out, then `POST /v1/signature_request/send`. The tracking note shows `lumin_status: signing` and a `lumin_signature_request_id`. Signers receive the email.
- [ ] T-3.6 With signing order on, only group 1 is emailed first. **This verifies `signers[i][group]` in multipart (D-09).**
- [ ] T-3.7 On a **Shared** PDF, send for signature. The confirmation does not mention a workspace upload, and only `POST /signature_request/send` goes out.
- [ ] T-3.8 Turn off "Confirm before uploading". Sending for signature still asks.
- [ ] T-3.9 "Cancel signature request" asks to confirm. After confirming, the status becomes `canceled`, and the request shows as canceled on the Lumin web app.

### Phase 4: Status and signed copies (sandbox)

- [ ] T-4.1 With the panel open and one request out for signature, a `GET /v1/signature_request/{id}` goes out every *N* minutes (the setting). Close the panel and the requests stop.
- [ ] T-4.2 With no request out for signature, the open panel makes **no** periodic requests.
- [ ] T-4.3 Sign as each signer. "Refresh status" moves the note to `signed`, and `lumin_api_status: APPROVED` matches the request on the Lumin web app.
- [ ] T-4.4 Reject as a signer, then refresh. The note shows `rejected`.
- [ ] T-4.5 Create a request due tomorrow and let it pass its due date (or use the API to shorten it). After refresh it shows `expired`, and `lumin_api_status` keeps the raw API value.
- [ ] T-4.6 "Download signed copy" saves `Lumin/Signed/<name> (signed).pdf` (or the configured folder) and opens it. The original PDF is unchanged (same size and modified time). `lumin_signed_copy` links the new file.
- [ ] T-4.7 Download again. A second file `<name> (signed) 2.pdf` is created. Nothing is overwritten.
- [ ] T-4.8 The ⋯ menu shows only the actions that apply to each row's state.
- [ ] T-4.9 Revoke the API key in Lumin while the panel is open. One "rejected your API key" notice appears and polling stops. Reconnecting resumes it.

### Export to PDF (desktop, no account needed)

- [ ] T-6.1 Right-click a note → **Export to PDF (Advanced)**. The window opens with a preview of the real pages.
- [ ] T-6.2 Change paper size, orientation, margins, style and font size. The preview updates within a second.
- [ ] T-6.3 Put `///` on its own line and inside a code block. Only the first starts a new page. Turn on **New page before each H1** and check the breaks.
- [ ] T-6.4 Set a header, a footer and `Page {{current}} of {{total}}`. Every page shows them; the numbers are right.
- [ ] T-6.5 A note with an embedded vault image (`![[pic.png]]` and `![](pic.png)`) and a web image. The vault images appear; the web image shows "[Image not included]". With DevTools → Network open, no request is made during export.
- [ ] T-6.6 **Export**. `<note>.pdf` appears next to the note; exporting again creates `<note> 2.pdf`. The PDF opens in Obsidian and has bookmarks.
- [ ] T-6.7 After **Export**, an **Upload to Lumin?** window appears even with "Confirm before uploading" off. **Not now** uploads nothing; **Upload** uploads to the chosen **Save to**. When not connected it offers **Connect and upload**.
- [ ] T-6.8 Close and reopen the window. The last options are preselected.
- [ ] T-6.9 On mobile the command and menu item are not shown.

### Panel tabs and tracking README

- [ ] T-7.1 Open the panel. It shows **Files** and **Activity** tabs. Files shows one line under each PDF, starting with its label: **Local · <folder>** or **Last uploaded on <date>**.
- [ ] T-7.2 Export a note, upload a PDF to a Space, send one for signature with two signers, refresh a status, cancel, download a signed copy. Each appears on **Activity** under "Today", newest first, with the location or signer count and no names or emails. Clicking an entry opens the file.
- [ ] T-7.3 Rename an exported PDF. Its Activity entries still open it. Restart Obsidian; the log is still there. The bin icon clears it.
- [ ] T-7.4 After the first upload, `Lumin/Tracking/README.md` exists. Edit it and upload another PDF: your edit stays. Delete it and restart Obsidian: it comes back. It never appears in the panel as a document.

- [ ] T-7.5 Upload a PDF, then edit it in the vault (for example annotate it in Obsidian's PDF viewer, or replace it with another file of the same name). The row shows **Last uploaded on <date> · Edited since upload** and an upload icon.
- [ ] T-7.6 Select the icon. **Upload new version?** appears with **Save to** preset to where the first version went. **Upload**: **View** opens the new document; the flag is gone; Activity shows "Uploaded a new version of …". The earlier document is still in Lumin.
- [ ] T-7.7 Only touch the file's modification time (`touch file.pdf`). The flag appears; **Upload new version** says "No changes found" and sends nothing (DevTools → Network); the flag goes away.
- [ ] T-7.8 While out for signature, the menu item is disabled and the icon isn't shown.

### Phase 5: Errors, compliance, mobile

- [ ] T-5.1 Turn off the network and share a file. "Could not reach Lumin" appears, and no tracking note is created.
- [ ] T-5.2 Put an invalid key into secret storage by hand (`app.secretStorage.setSecret('lumin-api-key','x')`) and refresh. "Lumin rejected your API key" appears.
- [ ] T-5.3 Try a file over 200 MB. The plugin refuses before showing the confirmation, and nothing is sent.
- [ ] T-5.4 `npm run lint` reports 0 errors and 0 warnings.
- [ ] T-5.5 Search Obsidian settings (1.13+) for "tracking folder". The Lumin setting appears.
- [ ] T-5.6 On Obsidian 1.11.x or 1.12.x the settings tab renders through the `display()` fallback.
- [ ] T-5.7 **Mobile** (iOS or Android): open the panel, share a small PDF, send for signature, refresh, download the signed copy. If any step fails, set `isDesktopOnly: true` (D-11).
- [ ] T-5.8 Read `main.js`. It is readable, has no telemetry, and its only network calls go through `requestUrl` in the LuminClient code.

### Panel labels and duplicate uploads (D-29)

- [ ] T-9.1 Upload a PDF. Its row reads **Last uploaded on <today>** (no pill next to the name) and the tracking note has `lumin_uploaded_at`. Hover the label: it gives the date with the year, the location, and says the copy in Lumin is separate.
- [ ] T-9.2 Hover **View**: "Open the copy uploaded on <date> in Lumin". Edit the PDF: the hint adds that Lumin has the earlier version.
- [ ] T-9.3 A tracking note from an older build (no `lumin_uploaded_*` properties): the row shows **Last uploaded on <date>** if this device's Activity log has the upload, otherwise **Uploaded**. Hovering the label says the plugin can't tell whether the file changed, and ⋯ shows **Upload new version** without "(no changes found)".
- [ ] T-9.4 Delete a tracking note. A notice says the PDF now shows as Local and its copy in Lumin wasn't deleted.
- [ ] T-9.5 With "Confirm before uploading" **off**, press **Upload** on that PDF. The confirmation still appears with "This file was uploaded before, on <date>. Uploading again creates another copy in Lumin." **Cancel** sends nothing.
- [ ] T-9.6 No user-visible text says "Share", "Offline" or "Cloud": command palette (**Lumin: Upload PDF**), PDF right-click menu (**Upload to Lumin**), the window after export, settings (**Confirm before uploading**), the tracking README of a new vault.

