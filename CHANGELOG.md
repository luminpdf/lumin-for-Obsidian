# Changelog

All notable changes to this plugin. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/). Release tags have no `v` prefix.

## [Unreleased]

### Added
- Project docs: PRD, information architecture, architecture guide, plan, decision log (D-01–D-20), and an agent guide (`AGENTS.md`, `CLAUDE.md`).
- Integration test against the real Lumin API (`npm run test:integration`). It's skipped unless `LUMIN_API_KEY` is set.

## [0.1.0] - unreleased (MVP on `feat/lumin-plugin-mvp`)

First version. Not yet verified against the live API or published to the community directory.

### Added
- **Lumin panel** in the right sidebar with **Local** (every PDF in the vault, with state and filter) and **Shared workspace** (tracked documents grouped by status) tabs.
- **Connect account** with an API key. The key is verified before saving, stored only in Obsidian secret storage, and removed by **Disconnect account**.
- **Share to workspace**: uploads one PDF to the Lumin workspace (or personal documents) after a confirmation showing file, size and workspace.
- **Send for signature**: form with title, signers (name, email, order), signing order, due date and email heading. A single confirmation lists the upload (for Local files) and every recipient, and it can't be turned off. Local files are uploaded to the workspace and then sent.
- **Cancel signature request**, with confirmation.
- **Refresh status** for one document or all pending requests. Automatic polling runs only while the panel is open and a request is pending, and pauses on a rejected key.
- **Download signed copy** as a new file in a configurable folder. Originals are never overwritten.
- **Tracking notes**: one Markdown note per shared document with `lumin_*` properties. They follow renames and moves and mark deleted originals. A `Lumin documents.base` file groups them by status.
- **Open document on the web** command and panel action.
- File context menu items: **Share to Lumin workspace** and **Send for signature with Lumin**.
- Settings: server (production or sandbox), upload location, confirm before sharing, status check interval, tracking folder, signed copies folder. Settings are searchable on Obsidian 1.13+.
- Readable error notices for network failures, rejected or expired keys, oversized files, rate limiting and server errors. Automatic retry on HTTP 429/503.

### Security and privacy
- No network requests until connected, and then only on a user action or while polling a pending request with the panel open.
- All requests go through one client (`requestUrl`). Every upload needs a single-use confirmation ticket.
- No telemetry, no self-update, unminified bundle, no private APIs.
- The API key is never written to `data.json`, notes or logs. Signer emails are never logged.

### Known limitations
- API keys can only be created by Lumin workspace owners. OAuth isn't supported yet.
- Sending a Shared document uploads its bytes again, because the API has no `document_id` input.
- The Shared workspace tab lists only documents uploaded from this vault.
- The multipart encoding of signer fields is unverified against the live API.
- Mobile hasn't been tested on a device.

[Unreleased]: https://github.com/nhantct-lumin/lumin-for-Obsidian/compare/main...feat/lumin-plugin-mvp
