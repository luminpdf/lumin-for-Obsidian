import { availablePath, stem } from '../shared/paths';
import type { VaultPort } from './vaultPort';

/**
 * Saves a signed copy as a new file. Never overwrites the original or any
 * existing file: picks `<name> (signed).pdf`, then `<name> (signed) 2.pdf`, ...
 */
export async function saveSignedCopy(
	vault: VaultPort,
	folder: string,
	sourcePath: string,
	data: ArrayBuffer,
): Promise<string> {
	await vault.ensureFolder(folder);
	const path = availablePath(folder, `${stem(sourcePath)} (signed)`, 'pdf', (p) => vault.exists(p));
	if (path === sourcePath) throw new Error('Refusing to overwrite the original file.');
	await vault.createBinary(path, data);
	return path;
}
