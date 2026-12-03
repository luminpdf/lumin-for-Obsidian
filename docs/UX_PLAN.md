# UX plan: the Files panel

_Written 2026-12-03 after a UX review of the panel. Decisions settled the same day ([D-29](DECISIONS.md#d-29)). Status: **steps 1–5 built 2026-12-03**; §5 and §6 remain open._
_Signing is switched off ([D-28](DECISIONS.md#d-28)), so signing-only work is parked [at the end](#6-when-signing-comes-back)._

Read [AGENTS.md](../AGENTS.md) first. Each step below is one commit: code, tests, docs (`CHANGELOG.md` under *Unreleased*, `README.md` → Panel, `INFORMATION_ARCHITECTURE.md` §4 and §6, `TESTING.md`), then `npm test && npm run lint && npm run build`.

## 1. What the review found

| # | Finding | Why it happens | Fixed by |
|---|---------|----------------|----------|
| F1 | **"Cloud" reads as "synced".** It only means a copy was uploaded once. "Offline" reads as "no network", not "not uploaded". | Labels describe a place, but the plugin only knows about an event (an upload). | Step 1 |
| F2 | **One PDF can have several copies in Lumin**, and the panel shows only the latest. | **Upload new version** creates a new document. Deleting a tracking note makes the PDF look never-uploaded, so the next upload is a duplicate. | Step 1 (the label says "Last"), Step 3 |
| F3 | **The file can change after upload.** Vault edits are flagged (D-27); edits, moves or deletion in Lumin are invisible. | Lumin's API can't read a document (see §2). | Step 1 (say so), §5 (ask Lumin) |
| F4 | **View doesn't say which version it opens.** After a vault edit it opens the earlier copy with no hint on the button. | The button has no tooltip. | Step 2 |
| F5 | Notes from before change tracking are never flagged, and their menu says **"no changes found"**, which isn't known. | No upload snapshot on those notes; `changedSinceUpload` returns `false`. | Step 4 |
| F6 | **Share** and **Upload** are used for the same action. | Command and file menu say "Share", the panel and confirmation say "Upload". | Step 5 |
| F7 | Signed copies in `Lumin/Signed` are listed as files to upload. | `listPdfs` is called without an excluded folder. | Parked: signing is off (§6) |

## 2. What the plugin can and can't know

Checked against Lumin's API reference on 2026-12-03. These limits shape every step.

- The plugin knows: that it uploaded a file, when, where to, the document ID and link it got back, and the file's size, modification time and SHA-256 at that moment.
- It can't know what happened in Lumin afterwards. Under `/documents` the API only has `POST` (upload, merge, split, compress, password, summarize, translate). There is no read, list, replace, move or delete, and webhooks cover signature requests only.
- So **the panel describes what the plugin did** ("Last uploaded on 2 Dec"), not the current state of Lumin ("in the cloud"), and says once, in a tooltip, that the copy in Lumin is separate.

## 3. Decisions (settled 2026-12-03, [D-29](DECISIONS.md#d-29))

| Question | Decision |
|----------|----------|
| Wording for the two kinds of file | **Local** and **Last uploaded on &lt;date&gt;** |
| Ask again before re-uploading a file that was uploaded before, even when "Confirm before sharing" is off | **Yes** |
| Signed copies shown as files to upload | **Not now.** Signing is off; do it when signing comes back (§6) |
| Keep links to earlier uploads of the same PDF | **No.** The note keeps only the latest link, as today |

## 4. Steps, in build order

Sizes: S is under half a day, M is about a day.

### Step 1 · "Local" and "Last uploaded on …" (F1, F2, F3) · M

**Change**

- Rename the zones in code: `offline` → `local`, `cloud` → `uploaded` (type `Zone`, `ZONE_LABEL`, `FILTER_LABEL`, CSS classes).
- Record when the upload happened: add `uploadedAt` (ISO) to `UploadSnapshot`, written as `lumin_uploaded_at`. `snapshotOf(bytes, file, now)` takes the time from `CloudService.now()`. Notes without it read as `null`.
- Labels:

  | File | Label | Notes |
  |------|-------|-------|
  | Never uploaded | `Local` | |
  | Uploaded, date known | `Last uploaded on 2 Dec` | `shortDate`: the year is added when it isn't this year |
  | Uploaded, date not recorded (notes written before this step) | `Uploaded` | See the backfill below |
  | Uploaded, local file deleted | `Last uploaded on 2 Dec` + the existing `Local file deleted` line | |

- Filter chips: **All / Local / Uploaded** (chips can't carry a date).
- Layout: "Last uploaded on 2 Dec" is too long for a pill next to the file name in a narrow sidebar. Move the label to the start of the line under the name, for both kinds, so the name gets the full row width:
  - Local: `Local · Contracts` (label, then the folder)
  - Uploaded: `Last uploaded on 2 Dec`, plus ` · Edited since upload` when flagged
  - Check at a 280 px wide sidebar: the name and the line each truncate with an ellipsis, and the buttons never wrap.
- The word "Shared" is no longer shown. Statuses left on old notes from signing (`Out for signature · Due …`, `Signed`, …) follow the label on the same line.
- Tooltip on the label (`title` and `aria-label`):
  - Uploaded: `Last uploaded to Lumin on 2 Dec 2026 (Space: Sales). The copy in Lumin is separate: changes here or in Lumin don't sync, and earlier uploads stay in Lumin.`
  - Local: `Only in this vault. Nothing was uploaded.`
- Backfill for existing notes (small, optional): on load, a note without `lumin_uploaded_at` takes the date from this device's Activity log when it has an upload entry for that PDF (`lastUploadOf`, added in Step 3). Otherwise the label stays `Uploaded`.
- Same wording everywhere else: the not-connected hint and the empty states in `luminView.ts`, the tracking README (`trackingReadme.ts`: "Offline or Cloud", "show as Offline again"), `README.md`, IA §4.

**Files** `src/shared/panelItems.ts`, `src/shared/types.ts`, `src/shared/changes.ts`, `src/shared/frontmatter.ts` (`FM.uploadedAt`, `readSnapshot`), `src/cloud/cloudService.ts` (`readForUpload`), `src/ui/luminView.ts`, `src/local/trackingReadme.ts`, `styles.css` (`.lumin-zone-*`, row layout).

**Tests** `panelItems.test.ts` (the four labels, counts, line with and without "Edited since upload"), `state.test.ts` (frontmatter round trip with `lumin_uploaded_at`; a note without it still loads), `newVersion.test.ts` (the snapshot carries the time, and a new version moves the date).

**Done when** no user-visible string says "Cloud" or "Offline" (`grep -rn "Cloud\|Offline" src` shows only code comments, if any), and a freshly uploaded PDF shows `Last uploaded on <today>`.

### Step 2 · View says what it opens (F4) · S

**Change**

- Add a pure helper `viewHint(item, now)` in `panelItems.ts` and use it for the View button's `title` and `aria-label`:

  | Case | Hint |
  |------|------|
  | Normal | `Open the copy uploaded on 2 Dec in Lumin` |
  | Edited since upload | `Open the copy uploaded on 2 Dec in Lumin. This file was edited since, so Lumin has the earlier version.` |
  | No date on the note | `Open the uploaded copy in Lumin` |
  | No link | `No Lumin link for this document` (button disabled, as today) |

- No storage change. With signing off, `lumin_url` is always the latest uploaded document and nothing overwrites it.

**Files** `src/shared/panelItems.ts`, `src/ui/luminView.ts`. **Tests** `panelItems.test.ts` (the four hints).

**Done when** hovering View always names an upload date or says none is known.

### Step 3 · Warn before a duplicate upload (F2) · M

**Change**

- Deleting a tracking note: `TrackingStore.handleDelete` returns the dropped record; `main.ts` shows a notice: `Tracking note deleted. "NDA.pdf" now shows as Local. Its copy in Lumin wasn't deleted.`
- Uploading a Local PDF that this device uploaded before:
  - Add `lastUploadOf(log, path)` to `activity.ts`: the latest `uploaded` or `newVersion` entry for the path (entries already follow renames).
  - `CloudService` gets it through a new optional dependency and sets `previousUploadAt` on the `UploadPlan`.
  - The plan also sets `alwaysAsk`, so the confirmation appears **even when "Confirm before sharing" is off** (decided, §3).
  - The confirmation shows, in the existing `lumin-modal-warning` style: `This file was uploaded before, on 2 Dec. Uploading again creates another copy in Lumin.`
- Limits to state in the README: the Activity log is per device, holds 200 entries and can be cleared, so this is a best-effort warning.

**Files** `src/local/trackingStore.ts`, `src/shared/activity.ts`, `src/cloud/cloudService.ts` (`CloudDeps`, `share`), `src/cloud/uploadGate.ts` (`UploadPlan.previousUploadAt`), `src/ui/uploadConfirmModal.ts`, `src/main.ts`.

**Tests** `trackingStore.test.ts` (`handleDelete` returns the record for a note, nothing for other files), `activity.test.ts` (`lastUploadOf`, including after a rename), `destinations.test.ts` (the plan carries the date and asks even with confirmation off; no date and no forced question for a first upload).

**Done when** delete a tracking note, press Upload on that PDF with confirmation turned off, and the confirmation still appears and names the earlier upload.

### Step 4 · Notes from before change tracking (F5) · S

**Change**

- Replace `PanelItem.changed: boolean` with `change: 'none' | 'edited' | 'unknown'`. `unknown` = uploaded, file present, no snapshot on the note.
- ⋯ menu label: `Upload new version` for `edited` and `unknown`; `Upload new version (no changes found)` only for `none`.
- Add to the label tooltip for `unknown`: `Uploaded before the plugin tracked edits, so it can't tell whether this file changed.` Nothing is added to the row line.

**Files** `src/shared/changes.ts`, `src/shared/panelItems.ts`, `src/ui/luminView.ts`. **Tests** `panelItems.test.ts`, `newVersion.test.ts`.

**Done when** the menu never claims "no changes found" for a note without `lumin_uploaded_sha256`.

### Step 5 · One verb: Upload (F6) · S

**Change** user-visible text only. Internal names (`share()`, `kind: 'share'`, status `shared`) and the command ID `share-to-workspace` stay, because command IDs must not change.

| Where | Now | Becomes |
|-------|-----|---------|
| Command name | Share to workspace | Upload PDF (the lint rule forbids "Lumin" in command names) |
| PDF file menu | Share to Lumin workspace | Upload to Lumin |
| Modal after export | Share to Lumin? / button Share | Upload to Lumin? / button Upload |
| Setting | Confirm before sharing | Confirm before uploading |
| Not-connected prompt after export | Connect and share | Connect and upload |

**Files** `src/main.ts`, `src/ui/uploadConfirmModal.ts`, `src/ui/settingsTab.ts`, `README.md`, IA §5–§7, `TESTING.md`. **Tests** none new; lint checks sentence case.

**Done when** `grep -rni "share" src/ui src/main.ts` shows no user-visible string.

### Suggested grouping

| Commit | Steps | Why together |
|--------|-------|--------------|
| A | 1, 2, 4 | Same files (`panelItems.ts`, `luminView.ts`); together they answer "what does this row mean and what does View open". |
| B | 3 | The only step that changes the upload flow. Do the Step 1 backfill here if it wasn't done in A. |
| C | 5 | Wording only; easy to review alone. |

## 5. Ask the Lumin API team

Only the API can fix F3 fully. Add these to the open questions in [PRD §10](PRD.md#10-open-questions) when they are raised.

| Ask | What it would allow |
|-----|---------------------|
| `GET /documents/{id}` with `updated_at` and a deleted flag | "Changed in Lumin" and "Deleted in Lumin" in the panel; a View button that knows its link is dead |
| Replace a document's content, or versions | A real new version instead of a second document |
| `DELETE /documents/{id}` | Remove the earlier copy after a new version |
| List documents | Rebuild tracking after a note is deleted; no duplicate uploads |
| Document webhooks or an events feed | No polling for any of the above |
| `document_id` on signature send (already Q2) | A signature request for the uploaded document instead of a third copy |

## 6. When signing comes back

Not to be built while `FEATURES.signing` is `false`.

- **Signed copies aren't files to upload (F7).** `buildPanelItems` marks a PDF whose path is some record's `signedCopyPath`; such a row gets a **Signed copy** label, the line `Signed copy of NDA.pdf`, no Upload button, and counts under **All** only. Using the tracking record instead of the folder also covers copies the user moved.
- **The send confirmation must say which file is sent.** Sending always uses the current vault file, not the document in Lumin. Add a line saying so, and a warning when the row is "Edited since upload".
- **Two links.** Keep the document link and the request link apart (`lumin_url` for the document, a new `lumin_request_url`), so a status refresh no longer overwrites the document link. The ⋯ menu gets **View document** and **View signature request**; the main button opens the request while one is out.
- **A signature request is its own copy in Lumin** (the API takes a file, not a `document_id`). Say so in the label tooltip, or solve it with Q2.
- Request history, from the [PLAN backlog](PLAN.md#backlog).
- Review the panel and ribbon icon (`file-signature`): fine with signing on, odd with it off.

## 7. Out of scope

- Two-way sync, detecting changes made in Lumin, and deleting or moving documents in Lumin. None is possible with the current API (§2); they depend on §5.
- Links to earlier uploads of the same PDF (decided, §3). The Activity tab still shows when each upload happened.
