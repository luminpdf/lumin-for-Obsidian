import { readRecord, toWikiLink, writeRecord } from '../shared/frontmatter';
import { availablePath, basename, trackingNoteBase } from '../shared/paths';
import { ensureTrackingReadme } from './trackingReadme';
import type { DocState, TrackingInit, TrackingPatch, TrackingRecord } from '../shared/types';
import type { VaultPort } from './vaultPort';

type Listener = () => void;

/**
 * Tracking notes: one Markdown note per document that has left the Local zone.
 * A PDF without a tracking note is `local`. Notes live in a configurable folder
 * (default `Lumin/`) and stay readable after the plugin is removed.
 *
 * This class only reads and writes vault files. It never makes network requests.
 */
export class TrackingStore {
	private readonly byNote = new Map<string, TrackingRecord>();
	private readonly listeners = new Set<Listener>();

	constructor(
		private readonly vault: VaultPort,
		private readonly folder: () => string,
		private readonly now: () => Date = () => new Date(),
	) {}

	onChange(listener: Listener): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private emit(): void {
		for (const l of this.listeners) l();
	}

	/** Rebuilds the index from tracking notes found in the tracking folder. */
	async load(): Promise<void> {
		this.byNote.clear();
		for (const path of this.vault.listMarkdownIn(this.folder())) {
			const record = readRecord(path, await this.vault.readFrontmatter(path));
			if (record) this.byNote.set(path, record);
		}
		if (this.byNote.size > 0) {
			// Vaults with notes from before the README existed get one too.
			try {
				await ensureTrackingReadme(this.vault, this.folder());
			} catch {
				// A missing README never blocks loading.
			}
		}
		this.emit();
	}

	all(): TrackingRecord[] {
		return [...this.byNote.values()];
	}

	/** The tracking record for a source PDF, if one exists. */
	forSource(sourcePath: string): TrackingRecord | undefined {
		for (const r of this.byNote.values()) if (r.sourcePath === sourcePath) return r;
		return undefined;
	}

	forNote(notePath: string): TrackingRecord | undefined {
		return this.byNote.get(notePath);
	}

	/** Finds a record from either a source PDF path or a tracking note path. */
	resolve(path: string): TrackingRecord | undefined {
		return this.forNote(path) ?? this.forSource(path);
	}

	stateOf(sourcePath: string): DocState {
		return this.forSource(sourcePath)?.status ?? 'local';
	}

	async create(init: TrackingInit): Promise<TrackingRecord> {
		if (this.forSource(init.sourcePath)) {
			throw new Error(`Already tracked: ${init.sourcePath}`);
		}
		const folder = this.folder();
		await this.vault.ensureFolder(folder);
		await ensureTrackingReadme(this.vault, folder);
		const notePath = availablePath(folder, trackingNoteBase(init.sourcePath), 'md', (p) => this.vault.exists(p));
		const record: TrackingRecord = {
			...init,
			location: init.location ?? null,
			uploaded: init.uploaded ?? null,
			uploadedAt: init.uploadedAt ?? null,
			notePath,
			sourceMissing: false,
			updatedAt: this.now().toISOString(),
		};
		await this.vault.createText(notePath, noteBody(record.sourcePath));
		await this.vault.updateFrontmatter(notePath, (fm) => writeRecord(fm, record));
		this.byNote.set(notePath, record);
		this.emit();
		return record;
	}

	async update(notePath: string, patch: TrackingPatch): Promise<TrackingRecord> {
		const current = this.byNote.get(notePath);
		if (!current) throw new Error(`Not a tracking note: ${notePath}`);
		const next: TrackingRecord = { ...current, ...patch, notePath, updatedAt: this.now().toISOString() };
		await this.vault.updateFrontmatter(notePath, (fm) => writeRecord(fm, next));
		this.byNote.set(notePath, next);
		this.emit();
		return next;
	}

	/** Vault `rename` event: keeps source, signed copy and note paths in sync. */
	async handleRename(newPath: string, oldPath: string): Promise<void> {
		let changed = false;
		const moved = this.byNote.get(oldPath);
		if (moved) {
			this.byNote.delete(oldPath);
			this.byNote.set(newPath, { ...moved, notePath: newPath });
			changed = true;
		}
		for (const r of [...this.byNote.values()]) {
			const patch: TrackingPatch = {};
			if (r.sourcePath === oldPath) patch.sourcePath = newPath;
			if (r.signedCopyPath === oldPath) patch.signedCopyPath = newPath;
			if (Object.keys(patch).length > 0) {
				await this.update(r.notePath, patch);
				changed = false; // update() already emitted
			}
		}
		if (changed) this.emit();
	}

	/**
	 * Vault `delete` event. Deleting a tracking note returns its PDF to Local;
	 * the dropped record is returned so the plugin can say so. Returns null for
	 * any other file.
	 */
	async handleDelete(path: string): Promise<TrackingRecord | null> {
		const dropped = this.byNote.get(path);
		if (dropped && this.byNote.delete(path)) {
			this.emit();
			return dropped;
		}
		for (const r of [...this.byNote.values()]) {
			if (r.sourcePath === path && !r.sourceMissing) {
				await this.update(r.notePath, { sourceMissing: true });
			} else if (r.signedCopyPath === path) {
				await this.update(r.notePath, { signedCopyPath: null });
			}
		}
		return null;
	}

	/** Vault `create` event for notes created outside the plugin (e.g. sync). */
	async handleCreate(path: string): Promise<void> {
		const folder = this.folder();
		if (!path.endsWith('.md') || (folder !== '' && !path.startsWith(`${folder}/`))) return;
		if (this.byNote.has(path)) return;
		const record = readRecord(path, await this.vault.readFrontmatter(path));
		if (record) {
			this.byNote.set(path, record);
			this.emit();
		}
	}
}

function noteBody(sourcePath: string): string {
	return [
		`# ${basename(sourcePath)}`,
		'',
		`This note tracks ${toWikiLink(sourcePath)} in your Lumin workspace.`,
		'The Lumin plugin updates the properties above. Deleting this note marks the file as local again;',
		'it does not delete the document from Lumin.',
		'',
	].join('\n');
}
