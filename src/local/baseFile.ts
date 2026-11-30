import { FM, TRACKING_TAG } from '../shared/frontmatter';
import { join } from '../shared/paths';
import type { VaultPort } from './vaultPort';

export const BASE_FILE_NAME = 'Lumin documents.base';

/** A Bases file listing tracking notes grouped by status. */
export function baseFileContent(): string {
	return `filters:
  and:
    - file.hasTag("${TRACKING_TAG}")
    - file.ext == "md"
properties:
  note.${FM.status}:
    displayName: Status
  note.${FM.source}:
    displayName: File
  note.${FM.title}:
    displayName: Request title
  note.${FM.updatedAt}:
    displayName: Updated
  note.${FM.expiresAt}:
    displayName: Expires
  note.${FM.url}:
    displayName: Open in Lumin
  note.${FM.signedCopy}:
    displayName: Signed copy
views:
  - type: table
    name: By status
    groupBy:
      property: note.${FM.status}
      direction: ASC
    order:
      - file.name
      - note.${FM.status}
      - note.${FM.source}
      - note.${FM.title}
      - note.${FM.updatedAt}
      - note.${FM.expiresAt}
      - note.${FM.signedCopy}
      - note.${FM.url}
`;
}

/** Creates the `.base` file in the tracking folder once; never overwrites a user's edits. */
export async function ensureBaseFile(vault: VaultPort, folder: string): Promise<void> {
	const path = join(folder, BASE_FILE_NAME);
	if (vault.exists(path)) return;
	await vault.createText(path, baseFileContent());
}
