import { join } from '../shared/paths';
import type { VaultPort } from './vaultPort';

/**
 * A README in the tracking folder that explains what the folder is for.
 * Created with the first tracking note, never overwritten (so users can edit
 * or delete it). It has no `lumin_*` properties, so it is never read as a
 * tracking note.
 */

export const TRACKING_README_NAME = 'README.md';

export function trackingReadmeContent(folder: string): string {
	return `# About this folder

The **Lumin** plugin keeps one note here for every PDF you've uploaded to Lumin.

## What the notes are for

Lumin's API can't list the documents in your workspace, so these notes are how the plugin remembers:

- which PDF in your vault was uploaded (\`lumin_source\`)
- when it was last uploaded (\`lumin_uploaded_at\`), shown as **Last uploaded on …**
- its Lumin document and link (\`lumin_document_id\`, \`lumin_url\`), used by **View**
- where it was saved in Lumin (\`lumin_location\`)
- the file's size, last edit and fingerprint when it was uploaded (\`lumin_uploaded_size\`, \`lumin_uploaded_modified\`, \`lumin_uploaded_sha256\`), so the panel can tell you when it was **edited since upload**

Notes from an earlier version may also have signature request properties (\`lumin_signature_request_id\`, \`lumin_expires\`, \`lumin_signed_copy\`). Sending for signature is switched off in this version, so they are no longer updated.

The Lumin panel reads these notes to show each PDF as **Local** or **Last uploaded on …**. Lumin keeps a separate copy: edits on either side don't sync, and each new upload adds another document in Lumin.

## Good to know

- The notes are plain Markdown. You can add your own text and properties below the \`lumin_*\` ones; the plugin only changes its own properties.
- Renaming or moving a PDF updates its note automatically.
- **Deleting a note** makes its PDF show as Local again. It does **not** delete anything in Lumin, and uploading the PDF again creates a second copy there.
- If you sync your vault, the notes travel with it, so other devices see the same status.
- To use another folder, change **Tracking folder** in Settings → Lumin. Move the notes there yourself.

The plugin created this README in \`${folder || '/'}\` and never overwrites it. If you delete it, it comes back the next time you upload a PDF.
`;
}

/** Creates the README if it doesn't exist. Never overwrites. */
export async function ensureTrackingReadme(vault: VaultPort, folder: string): Promise<void> {
	const path = join(folder, TRACKING_README_NAME);
	if (vault.exists(path)) return;
	await vault.createText(path, trackingReadmeContent(folder));
}
