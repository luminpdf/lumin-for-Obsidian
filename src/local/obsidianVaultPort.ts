import { type App, TFile, TFolder, getFrontMatterInfo, normalizePath, parseYaml } from 'obsidian';
import type { VaultFileInfo, VaultPort } from './vaultPort';

function info(f: TFile): VaultFileInfo {
	return { path: f.path, extension: f.extension.toLowerCase(), size: f.stat.size, mtime: f.stat.mtime };
}

/** VaultPort backed by the public Obsidian Vault / FileManager APIs. */
export class ObsidianVaultPort implements VaultPort {
	constructor(private readonly app: App) {}

	listFiles(): VaultFileInfo[] {
		return this.app.vault.getFiles().map(info);
	}

	listMarkdownIn(folder: string): string[] {
		const root = this.app.vault.getAbstractFileByPath(normalizePath(folder));
		if (!(root instanceof TFolder)) return [];
		const out: string[] = [];
		const walk = (f: TFolder): void => {
			for (const child of f.children) {
				if (child instanceof TFolder) walk(child);
				else if (child instanceof TFile && child.extension === 'md') out.push(child.path);
			}
		};
		walk(root);
		return out;
	}

	exists(path: string): boolean {
		return this.app.vault.getAbstractFileByPath(normalizePath(path)) !== null;
	}

	fileInfo(path: string): VaultFileInfo | null {
		const f = this.app.vault.getFileByPath(normalizePath(path));
		return f ? info(f) : null;
	}

	async readFrontmatter(path: string): Promise<Record<string, unknown> | null> {
		const f = this.app.vault.getFileByPath(normalizePath(path));
		if (!f) return null;
		const cached = this.app.metadataCache.getFileCache(f)?.frontmatter;
		if (cached) return { ...cached };
		// The metadata cache can lag behind on startup; parse the file directly.
		const text = await this.app.vault.cachedRead(f);
		const fmInfo = getFrontMatterInfo(text);
		if (!fmInfo.exists) return null;
		const parsed: unknown = parseYaml(fmInfo.frontmatter);
		return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
	}

	async updateFrontmatter(path: string, fn: (fm: Record<string, unknown>) => void): Promise<void> {
		const f = this.app.vault.getFileByPath(normalizePath(path));
		if (!f) throw new Error(`Tracking note not found: ${path}`);
		await this.app.fileManager.processFrontMatter(f, (fm: Record<string, unknown>) => fn(fm));
	}

	async ensureFolder(path: string): Promise<void> {
		const p = normalizePath(path);
		if (p === '/' || p === '') return;
		const existing = this.app.vault.getAbstractFileByPath(p);
		if (existing instanceof TFolder) return;
		if (existing) throw new Error(`A file already exists where the folder should be: ${p}`);
		await this.app.vault.createFolder(p);
	}

	async createText(path: string, content: string): Promise<void> {
		await this.app.vault.create(normalizePath(path), content);
	}

	async readBinary(path: string): Promise<ArrayBuffer> {
		const f = this.app.vault.getFileByPath(normalizePath(path));
		if (!f) throw new Error(`File not found: ${path}`);
		return this.app.vault.readBinary(f);
	}

	async createBinary(path: string, data: ArrayBuffer): Promise<void> {
		await this.app.vault.createBinary(normalizePath(path), data);
	}
}
