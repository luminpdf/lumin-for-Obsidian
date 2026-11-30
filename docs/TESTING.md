# Testing

## Automated

```bash
npm test          # unit tests (HTTP mocked), zone-boundary and upload-gate checks
npm run lint      # eslint-plugin-obsidianmd + boundary rules
npm run build     # type check + bundle
```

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
