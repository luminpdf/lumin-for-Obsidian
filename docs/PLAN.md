# Plan

Where the project stands and what comes next. Update this file as work lands. Record decisions in [DECISIONS.md](DECISIONS.md) and user-visible changes in [CHANGELOG.md](../CHANGELOG.md).

_Last updated: 2026-12-03 · branch `feat/lumin-plugin-mvp`_

## Status at a glance

| Area | State |
|------|-------|
| MVP code (Phases 0–5) | ✅ Done |
| Unit tests | ✅ 182 passing (`npm test`) |
| Signing (send, status, cancel, signed copy) | ⏸ **Switched off** behind `FEATURES.signing` until there is a clearer plan; the API is on a paid quota ([D-28](DECISIONS.md#d-28)) |
| UX review of the panel | ✅ Five steps built ([UX_PLAN.md](UX_PLAN.md), [D-29](DECISIONS.md#d-29)); manual pass T-9.x not run |
| Lint (`eslint-plugin-obsidianmd`) | ✅ 0 errors, 0 warnings |
| CI | ✅ Green on GitHub Actions |
| Integration test on the real API | ⏳ Written, **not run yet** |
| Manual checklist ([TESTING.md](TESTING.md)) | ⏳ Not run |
| Open product/API questions | ⏳ 6 open ([PRD §10](PRD.md#10-open-questions)) |
| Repository | ✅ Moved to [luminpdf/obsidian-pdf-export-live-preview](https://github.com/luminpdf/obsidian-pdf-export-live-preview) (private) |
| Release | ✅ [0.1.0](https://github.com/luminpdf/obsidian-pdf-export-live-preview/releases/tag/0.1.0) published 2026-12-03 |
| Directory submission | ⏳ Blocked: the repo must be public (needs an org owner, or admin access for the maintainer) |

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

### 0. Panel UX fixes — owner: dev

Full detail, files and tests for each step are in [UX_PLAN.md](UX_PLAN.md). Its decisions are settled in [D-29](DECISIONS.md#d-29).

- [x] Commit A: **Local** / **Last uploaded on …** labels, a View button that says what it opens, honest wording for notes without change tracking (steps 1, 2, 4)
- [x] Commit B: warn before a duplicate upload, always asking first (step 3)
- [x] Commit C: one verb, **Upload** (step 5)

### 0b. Decide what happens with signing — owner: product

- [ ] Which plan or quota the signature API needs, and whether the plugin should check it before offering the action
- [ ] Sandbox key for end-to-end tests (Q4)
- [ ] When decided: flip `FEATURES.signing`, update D-28, and do [UX_PLAN.md → When signing comes back](UX_PLAN.md#6-when-signing-comes-back)

### 1. Verify against the real API — owner: dev

- [ ] Run `npm run test:integration` with the production test account key. See [TESTING.md → Integration test](TESTING.md#integration-test-real-api).
- [ ] If the signer groups aren't `[1, 2]`, or `POST /documents` rejects the body, fix `src/cloud/multipart.ts` ([D-09](DECISIONS.md#d-09)) and re-run.
- [ ] Check response shapes against the assumptions in `luminClient.ts`: `DocumentSummary` at the top level or under `document`, `workspace` at the top level or wrapped, and whether `details_url` exists. Tighten the code and update [RESEARCH.md](RESEARCH.md) with what was observed.
- [ ] Delete the test documents from the workspace afterwards.

### 2. Manual pass in Obsidian — owner: dev

- [ ] Build (`npm run build`) and copy `main.js`, `manifest.json` and `styles.css` to `<vault>/.obsidian/plugins/pdf-export-live-preview/`.
- [ ] Run TESTING.md T-1.x, T-2.x, T-5.x, T-7.x, T-8.x and T-9.x on desktop. T-3.x and T-4.x (signing) are skipped while signing is off.
- [ ] Mobile pass (T-5.7). Decide on `isDesktopOnly` ([D-11](DECISIONS.md#d-11)).
- [ ] Take screenshots for the README and the directory listing.

### 3. Close open questions — owner: product / Lumin API team

- [ ] Q1 OAuth for third-party desktop apps (unblocks non-owner users)
- [ ] Q2 `document_id` on signature send (avoids uploading twice)
- [ ] Q3 Fix the auth header in the docs
- [ ] Q4 Sandbox access
- [x] Q5 Author for `LICENSE` and the manifest: keep "Lumin" ([D-17](DECISIONS.md#d-17))
- [ ] Q6 Mobile in v0.1 or not
- [ ] Document endpoints the panel needs (read, replace, delete, list, events): see [UX_PLAN.md §5](UX_PLAN.md#5-ask-the-lumin-api-team)

### 4. Release and submit — owner: dev, with an org owner

- [x] Merge `feat/lumin-plugin-mvp` into `main` (PR #1).
- [x] Release `0.1.0` (tag without `v`, matching `manifest.json`) with `main.js`, `manifest.json` and `styles.css`.
- [x] Move the repo to the `luminpdf` organisation.
- [x] Q5: keep "Lumin" as `LICENSE` holder and manifest `author` ([D-17](DECISIONS.md#d-17)). No new release needed.
- [ ] An org owner makes the repo public, or gives the maintainer admin access. Update the repo description: it still says "PDF + eSign".
- [ ] Submit on [community.obsidian.md](https://community.obsidian.md): sign in with an Obsidian account, link GitHub, **Add your plugin**. The automated review reads `manifest.json` on the default branch; fix anything it reports with a new release.

## Backlog

Signing rows wait for [D-28](DECISIONS.md#d-28) to be lifted.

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
| Upload to a folder (`folder_id`). Spaces are done ([D-23](DECISIONS.md#d-23)) | Organisation | P2 | List folders endpoint |
| Download Certificate of Completion or merged PDF | Audit trail | P2 | — |
| Export to PDF: more styles, Mermaid check, per-page orientation (`/// landscape`), print | Closer to Advanced PDF Export | P3 | — |
| Streaming or chunked upload for large files | Mobile memory | P3 | API support |
| Localization | Non-English users | P3 | Obsidian i18n API |

## Working agreements

- Work on feature branches and open a PR to `main`. Run `npm test && npm run lint && npm run build` before committing.
- Commits are authored as `nhantct-lumin` (repo-local git config).
- Never commit API keys or real customer data. Use `@example.com` in tests.
- Section 2 (two zones) and section 3 (invariants) of the brief can't be changed without a product decision. See [AGENTS.md](../AGENTS.md).
