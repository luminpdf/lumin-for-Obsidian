# Agent guide

Instructions for coding agents (and humans) working in this repo. Read this first. Then read `docs/PLAN.md` for what's next, and `docs/ARCHITECTURE.md` for the code layout.

## Commands

```bash
npm ci
npm test                 # unit tests (no network)
npm run lint             # must report 0 errors and 0 warnings
npm run build            # tsc + esbuild → main.js
npm run test:integration # real Lumin API; needs LUMIN_API_KEY in env or .env.local (gitignored)
```

Run `npm test`, `npm run lint` and `npm run build` before every commit.

## Non-negotiable rules

These come from the product brief (`docs/PRD.md` §4 and §7.1). Don't change them without a product decision recorded in `docs/DECISIONS.md`.

1. **Two zones.** Local = vault files, with no network. Shared workspace = documents the user uploaded to Lumin. Local → Shared only on an explicit user command. No background sync, no vault scanning. Shared → Local is a new copy and never overwrites the original.
2. **Sending for signature always goes through the cloud.** A Local file is uploaded first, after one confirmation.
3. `src/local/` and `src/shared/` never import `src/cloud/` or `src/ui/`, and never use `requestUrl`, `request`, `fetch`, `XMLHttpRequest`, `WebSocket` or `EventSource`. `src/shared/` doesn't import `obsidian` at all.
4. **Only `src/cloud/luminClient.ts` makes HTTP requests**, through Obsidian's `requestUrl`.
5. **Every upload needs an `UploadGate` ticket.** The confirmation for signing can't be turned off and must show the file, size, workspace and every recipient.
6. The API key lives only in SecretStorage (`lumin-api-key`). Never put it in `data.json`, frontmatter, logs or test output.
7. No telemetry, no self-update, no minification or obfuscation, no private Obsidian APIs, no patching of the PDF viewer.
8. Never log signer emails. Use `@example.com` in tests.

## Conventions

- TypeScript strict. Follow the `eslint-plugin-obsidianmd` rules: sentence case in UI, no `innerHTML`, `createDiv`/`createEl`, no default hotkeys, command IDs without the plugin ID, and no API newer than `minAppVersion` (1.11.4) without a guard.
- The UI never calls `LuminClient` directly. Go through `CloudService`, and wrap actions in `main.run()` so errors become notices via `describeError`.
- Tracking notes are written only through `TrackingStore`, and their properties only through `src/shared/frontmatter.ts`.
- Never overwrite vault files. Use `availablePath`.
- **Signing is switched off** (`FEATURES.signing` in `src/shared/features.ts`, D-28). Keep the signing code and tests working, but don't add signing UI outside that switch, and don't turn it on without a product decision.
- Record non-obvious choices in `docs/DECISIONS.md` (the next ID is in that file). Update `CHANGELOG.md` under *Unreleased*.
- Commit messages: `feat|fix|docs|test|chore: …`. Never commit `.env*`, `data.json` or `main.js`.

## Where things are

| Need | Look at |
|------|---------|
| What and why | `docs/PRD.md` |
| Screens, states, copy, vault layout | `docs/INFORMATION_ARCHITECTURE.md` |
| Code structure, how to extend | `docs/ARCHITECTURE.md` |
| Lumin API facts and evidence | `docs/RESEARCH.md` |
| Why something is the way it is | `docs/DECISIONS.md` |
| What's done and what's next | `docs/PLAN.md` |
| Planned UX fixes for the panel, step by step | `docs/UX_PLAN.md` |
| Manual and integration test steps | `docs/TESTING.md` |
