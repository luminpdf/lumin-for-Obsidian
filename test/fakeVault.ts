import type { VaultFileInfo, VaultPort } from '../src/local/vaultPort';

interface Entry {
	kind: 'text' | 'binary' | 'folder';
	text?: string;
	data?: ArrayBuffer;
	fm?: Record<string, unknown>;
	size: number;
	mtime?: number;
}

/** In-memory VaultPort for unit tests. */
export class FakeVault implements VaultPort {
	readonly files = new Map<string, Entry>();
	readonly writes: string[] = [];

	addPdf(path: string, size = 1000): void {
		this.files.set(path, { kind: 'binary', data: new ArrayBuffer(size), size });
	}

	listFiles(): VaultFileInfo[] {
		return [...this.files.entries()]
			.filter(([, e]) => e.kind !== 'folder')
			.map(([path, e]) => ({ path, extension: path.split('.').pop()!.toLowerCase(), size: e.size, mtime: e.mtime ?? 0 }));
	}

	listMarkdownIn(folder: string): string[] {
		return [...this.files.keys()].filter((p) => p.startsWith(`${folder}/`) && p.endsWith('.md'));
	}

	exists(path: string): boolean {
		return this.files.has(path);
	}

	fileInfo(path: string): VaultFileInfo | null {
		return this.listFiles().find((f) => f.path === path) ?? null;
	}

	async readFrontmatter(path: string): Promise<Record<string, unknown> | null> {
		const fm = this.files.get(path)?.fm;
		return fm ? structuredClone(fm) : null;
	}

	async updateFrontmatter(path: string, fn: (fm: Record<string, unknown>) => void): Promise<void> {
		const e = this.files.get(path);
		if (!e) throw new Error(`missing ${path}`);
		const fm = e.fm ?? {};
		fn(fm);
		e.fm = fm;
		this.writes.push(path);
	}

	async ensureFolder(path: string): Promise<void> {
		if (!this.files.has(path)) this.files.set(path, { kind: 'folder', size: 0 });
	}

	async createText(path: string, content: string): Promise<void> {
		if (this.files.has(path)) throw new Error(`exists ${path}`);
		this.files.set(path, { kind: 'text', text: content, size: content.length });
		this.writes.push(path);
	}

	async readBinary(path: string): Promise<ArrayBuffer> {
		const e = this.files.get(path);
		if (!e?.data) throw new Error(`missing ${path}`);
		return e.data;
	}

	async createBinary(path: string, data: ArrayBuffer): Promise<void> {
		if (this.files.has(path)) throw new Error(`exists ${path}`);
		this.files.set(path, { kind: 'binary', data, size: data.byteLength });
		this.writes.push(path);
	}

	/** Simulates editing a PDF outside the plugin: new bytes and a later modification time. */
	editPdf(path: string, data: ArrayBuffer, mtime: number): void {
		this.files.set(path, { kind: 'binary', data, size: data.byteLength, mtime });
	}

	/** Changes only the modification time (as sync tools sometimes do). */
	touch(path: string, mtime: number): void {
		this.files.get(path)!.mtime = mtime;
	}

	/** Simulates a rename in the vault (the store is notified separately). */
	move(oldPath: string, newPath: string): void {
		const e = this.files.get(oldPath)!;
		this.files.delete(oldPath);
		this.files.set(newPath, e);
	}
}
