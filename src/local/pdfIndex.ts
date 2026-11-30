import type { VaultFileInfo, VaultPort } from './vaultPort';

/** All PDFs in the vault, sorted by path. Reads the in-memory file list only. */
export function listPdfs(vault: VaultPort, excludeFolder?: string): VaultFileInfo[] {
	const prefix = excludeFolder ? `${excludeFolder.replace(/\/+$/, '')}/` : null;
	return vault
		.listFiles()
		.filter((f) => f.extension === 'pdf')
		.filter((f) => !prefix || !f.path.startsWith(prefix))
		.sort((a, b) => a.path.localeCompare(b.path));
}

export function isPdfPath(path: string): boolean {
	return path.toLowerCase().endsWith('.pdf');
}
