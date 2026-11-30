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
