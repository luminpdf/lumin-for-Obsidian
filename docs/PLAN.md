# Plan

Where the project stands and what comes next. Update this file as work lands. Record decisions in [DECISIONS.md](DECISIONS.md) and user-visible changes in [CHANGELOG.md](../CHANGELOG.md).

_Last updated: 2026-11-30 · branch `feat/lumin-plugin-mvp`_

## Status at a glance

| Area | State |
|------|-------|
| MVP code (Phases 0–5) | ✅ Done |
| Unit tests | ✅ 106 passing (`npm test`) |
| Lint (`eslint-plugin-obsidianmd`) | ✅ 0 errors, 0 warnings |
| CI | ✅ Green on GitHub Actions |
| Integration test on the real API | ⏳ Written, **not run yet** |
| Manual checklist ([TESTING.md](TESTING.md)) | ⏳ Not run |
| Open product/API questions | ⏳ 6 open ([PRD §10](PRD.md#10-open-questions)) |
| Directory submission | ⏳ Blocked on verification and Q5 |

## Phases (done)

| Phase | Scope | Commit |
|-------|-------|--------|
| 0 Research | Lumin API and Obsidian research, decisions D-01–D-13 | `docs: Phase 0 research and decisions` |
| 1 Scaffold and Local zone | Scaffold, sidebar view, tracking notes, rename/delete, boundary lint and tests | `feat: Phase 1 scaffold and Local zone` |
| 2 Connection and Shared | `LuminClient`, SecretStorage, `UploadGate` + tickets, Share to workspace, settings | `feat: Phase 2 connection and Shared workspace` |
| 3 Send for signature | Form modal, Local → Shared → sign with one confirmation, Cancel | `feat: Phase 3 send for signature` |
| 4 Status and signed copy | Refresh, polling, Download signed copy, `.base` file | `feat: Phase 4 status polling and signed copies` |
| 5 Directory compliance | MIT, README disclosures, declarative settings, lint clean, CI | `chore: Phase 5 directory compliance` |
| — Integration test | Real-API test, gated by `LUMIN_API_KEY` | `test: integration test against the real Lumin API` |

## Next steps (in order)

### 1. Verify against the real API — owner: dev

- [ ] Run `npm run test:integration` with the production test account key. See [TESTING.md → Integration test](TESTING.md#integration-test-real-api).
- [ ] If the signer groups aren't `[1, 2]`, or `POST /documents` rejects the body, fix `src/cloud/multipart.ts` ([D-09](DECISIONS.md#d-09)) and re-run.
- [ ] Check response shapes against the assumptions in `luminClient.ts`: `DocumentSummary` at the top level or under `document`, `workspace` at the top level or wrapped, and whether `details_url` exists. Tighten the code and update [RESEARCH.md](RESEARCH.md) with what was observed.
- [ ] Delete the test documents from the workspace afterwards.

### 2. Manual pass in Obsidian — owner: dev

- [ ] Build (`npm run build`) and copy `main.js`, `manifest.json` and `styles.css` to `<vault>/.obsidian/plugins/lumin/`.
- [ ] Run TESTING.md T-1.x to T-5.x on desktop. T-4.3/T-4.4 (sign and reject) need real inboxes.
- [ ] Mobile pass (T-5.7). Decide on `isDesktopOnly` ([D-11](DECISIONS.md#d-11)).
- [ ] Take screenshots for the README and the directory listing.

### 3. Close open questions — owner: product / Lumin API team

- [ ] Q1 OAuth for third-party desktop apps (unblocks non-owner users)
- [ ] Q2 `document_id` on signature send (avoids uploading twice)
- [ ] Q3 Fix the auth header in the docs
- [ ] Q4 Sandbox access
- [ ] Q5 Legal entity for `LICENSE` and the manifest
- [ ] Q6 Mobile in v0.1 or not

### 4. Release v0.1.0 — owner: dev

- [ ] Merge `feat/lumin-plugin-mvp` into `main` through a PR.
- [ ] `npm version 0.1.0` (already the version; bump if needed). Tag `0.1.0`, no `v` prefix.
- [ ] GitHub release with `main.js`, `manifest.json` and `styles.css`.
- [ ] Make the repo public (directory requirement). Submit through the Obsidian Community developer dashboard and review the automated scorecard.

## Backlog

| Item | Why | Priority | Depends on |
|------|-----|----------|------------|
| OAuth (PKCE) sign-in via `obsidian://lumin-auth` | Non-owner users | P1 | Q1 |
| Send by `document_id` | Upload once | P1 | Q2 |
| Signing status per signer in the panel | See who still needs to sign | P1 | — |
| Request history in the tracking note (previous request IDs) | Resending currently replaces the ID | P1 | — |
| Retry button when the send fails after upload | Clearer recovery than "send again" | P1 | — |
| Send reminder (`POST /signature_request/remind/{id}`) | Common signing need | P2 | — |
| Extend due date (`PATCH /signature_request/{id}`) | Avoid expiry | P2 | — |
| Viewers (CC) in the send form | API supports it | P2 | — |
| Upload to a Space or folder (`location.space_id`, `folder_id`) | Organisation | P2 | List Spaces endpoint |
| Download Certificate of Completion or merged PDF | Audit trail | P2 | — |
| Markdown → PDF via Lumin (DOCX upload) | Notes as documents | P2 | Product decision |
| Streaming or chunked upload for large files | Mobile memory | P3 | API support |
| Localization | Non-English users | P3 | Obsidian i18n API |

## Working agreements

- Work on feature branches and open a PR to `main`. Run `npm test && npm run lint && npm run build` before committing.
- Commits are authored as `nhantct-lumin` (repo-local git config).
- Never commit API keys or real customer data. Use `@example.com` in tests.
- Section 2 (two zones) and section 3 (invariants) of the brief can't be changed without a product decision. See [AGENTS.md](../AGENTS.md).
