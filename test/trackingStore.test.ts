import { beforeEach, describe, expect, it } from 'vitest';
import { listPdfs } from '../src/local/pdfIndex';
import { saveSignedCopy } from '../src/local/signedCopies';
import { TrackingStore } from '../src/local/trackingStore';
import { FM } from '../src/shared/frontmatter';
import type { TrackingInit } from '../src/shared/types';
import { FakeVault } from './fakeVault';

const init = (sourcePath: string, extra: Partial<TrackingInit> = {}): TrackingInit => ({
	sourcePath,
	documentId: 'doc_1',
	workspaceId: 'ws_1',
	signatureRequestId: null,
	status: 'shared',
	apiStatus: null,
	url: 'https://app.luminpdf.com/viewer/doc_1',
	signedCopyPath: null,
	expiresAt: null,
	title: null,
	...extra,
});

describe('TrackingStore', () => {
	let vault: FakeVault;
	let store: TrackingStore;

	beforeEach(() => {
		vault = new FakeVault();
		vault.addPdf('Contracts/NDA.pdf');
		vault.addPdf('Contracts/Lease.pdf');
		store = new TrackingStore(vault, () => 'Lumin', () => new Date('2026-11-30T00:00:00Z'));
	});

	it('treats files without a tracking note as local', async () => {
		await store.load();
		expect(store.stateOf('Contracts/NDA.pdf')).toBe('local');
		expect(store.all()).toEqual([]);
	});

	it('creates a tracking note with properties and no .base file', async () => {
		const r = await store.create(init('Contracts/NDA.pdf'));
		expect(r.notePath).toBe('Lumin/NDA (Lumin).md');
		expect([...vault.files.keys()].filter((p) => p.endsWith('.base'))).toEqual([]);
		const fm = await vault.readFrontmatter('Lumin/NDA (Lumin).md');
		expect(fm?.[FM.source]).toBe('[[Contracts/NDA.pdf]]');
		expect(fm?.[FM.status]).toBe('shared');
		expect(fm?.[FM.documentId]).toBe('doc_1');
		expect(fm?.[FM.updatedAt]).toBe('2026-11-30T00:00:00.000Z');
		expect(fm?.tags).toEqual(['lumin']);
		expect(store.stateOf('Contracts/NDA.pdf')).toBe('shared');
	});

	it('picks a unique note name when two PDFs share a basename', async () => {
		vault.addPdf('Other/NDA.pdf');
		await store.create(init('Contracts/NDA.pdf'));
		const second = await store.create(init('Other/NDA.pdf'));
		expect(second.notePath).toBe('Lumin/NDA (Lumin) 2.md');
	});

	it('names the note differently from a PDF kept in the tracking folder', async () => {
		vault.addPdf('Lumin/Welcome.pdf');
		const r = await store.create(init('Lumin/Welcome.pdf'));
		expect(r.notePath).toBe('Lumin/Welcome (Lumin).md');
		expect(store.forSource('Lumin/Welcome.pdf')?.notePath).toBe(r.notePath);
		expect(listPdfs(vault).map((f) => f.path)).toContain('Lumin/Welcome.pdf');
	});

	it('refuses to track the same source twice', async () => {
		await store.create(init('Contracts/NDA.pdf'));
		await expect(store.create(init('Contracts/NDA.pdf'))).rejects.toThrow(/Already tracked/);
	});

	it('reloads records from notes on disk', async () => {
		await store.create(init('Contracts/NDA.pdf', { status: 'signing', signatureRequestId: 'sr_1' }));
		const fresh = new TrackingStore(vault, () => 'Lumin');
		await fresh.load();
		expect(fresh.forSource('Contracts/NDA.pdf')?.signatureRequestId).toBe('sr_1');
		expect(fresh.stateOf('Contracts/NDA.pdf')).toBe('signing');
	});

	it('ignores notes in the folder that are not tracking notes', async () => {
		await vault.createText('Lumin/My notes.md', 'hello');
		await vault.updateFrontmatter('Lumin/My notes.md', (fm) => (fm.title = 'x'));
		await store.load();
		expect(store.all()).toEqual([]);
	});

	it('adds a README to the tracking folder with the first note, and never overwrites it', async () => {
		await store.create(init('Contracts/NDA.pdf'));
		expect(vault.exists('Lumin/README.md')).toBe(true);
		vault.files.set('Lumin/README.md', { kind: 'text', text: 'my own words', size: 12 });
		await store.create(init('Contracts/Lease.pdf'));
		expect(vault.files.get('Lumin/README.md')?.text).toBe('my own words');
		const fresh = new TrackingStore(vault, () => 'Lumin');
		await fresh.load();
		expect(fresh.all().map((r) => r.notePath).sort()).toEqual(['Lumin/Lease (Lumin).md', 'Lumin/NDA (Lumin).md']);
	});

	it('adds the README on load to a folder that already has notes', async () => {
		await store.create(init('Contracts/NDA.pdf'));
		vault.files.delete('Lumin/README.md');
		await new TrackingStore(vault, () => 'Lumin').load();
		expect(vault.exists('Lumin/README.md')).toBe(true);
	});

	it('creates no README when nothing is tracked', async () => {
		await store.load();
		expect(vault.exists('Lumin/README.md')).toBe(false);
	});

	it('follows a renamed source PDF', async () => {
		await store.create(init('Contracts/NDA.pdf'));
		vault.move('Contracts/NDA.pdf', 'Archive/NDA 2025.pdf');
		await store.handleRename('Archive/NDA 2025.pdf', 'Contracts/NDA.pdf');
		expect(store.stateOf('Contracts/NDA.pdf')).toBe('local');
		expect(store.stateOf('Archive/NDA 2025.pdf')).toBe('shared');
		expect((await vault.readFrontmatter('Lumin/NDA (Lumin).md'))?.[FM.source]).toBe('[[Archive/NDA 2025.pdf]]');
	});

	it('follows a renamed tracking note', async () => {
		await store.create(init('Contracts/NDA.pdf'));
		vault.move('Lumin/NDA (Lumin).md', 'Lumin/Done/NDA (Lumin).md');
		await store.handleRename('Lumin/Done/NDA (Lumin).md', 'Lumin/NDA (Lumin).md');
		expect(store.forSource('Contracts/NDA.pdf')?.notePath).toBe('Lumin/Done/NDA (Lumin).md');
		await store.update('Lumin/Done/NDA (Lumin).md', { status: 'signing' });
		expect((await vault.readFrontmatter('Lumin/Done/NDA (Lumin).md'))?.[FM.status]).toBe('signing');
	});

	it('marks the source as missing when the PDF is deleted, keeping the record', async () => {
		await store.create(init('Contracts/NDA.pdf'));
		expect(await store.handleDelete('Contracts/NDA.pdf')).toBeNull();
		const r = store.forSource('Contracts/NDA.pdf');
		expect(r?.sourceMissing).toBe(true);
		expect((await vault.readFrontmatter('Lumin/NDA (Lumin).md'))?.[FM.sourceMissing]).toBe(true);
	});

	it('returns the PDF to local when its tracking note is deleted', async () => {
		const r = await store.create(init('Contracts/NDA.pdf'));
		expect(await store.handleDelete('Lumin/NDA (Lumin).md')).toEqual(r);
		expect(store.stateOf('Contracts/NDA.pdf')).toBe('local');
	});

	it('clears the signed copy link when the signed copy is deleted', async () => {
		const r = await store.create(init('Contracts/NDA.pdf', { status: 'signed', signedCopyPath: 'Lumin/Signed/NDA (signed).pdf' }));
		await store.handleDelete('Lumin/Signed/NDA (signed).pdf');
		expect(store.forNote(r.notePath)?.signedCopyPath).toBeNull();
	});

	it('picks up tracking notes created outside the plugin', async () => {
		await vault.createText('Lumin/Synced.md', '');
		await vault.updateFrontmatter('Lumin/Synced.md', (fm) => {
			fm[FM.source] = '[[Contracts/Lease.pdf]]';
			fm[FM.status] = 'signed';
		});
		await store.handleCreate('Lumin/Synced.md');
		expect(store.stateOf('Contracts/Lease.pdf')).toBe('signed');
	});

	it('notifies listeners on change', async () => {
		let calls = 0;
		store.onChange(() => calls++);
		await store.create(init('Contracts/NDA.pdf'));
		expect(calls).toBe(1);
	});
});

describe('listPdfs', () => {
	it('lists PDFs sorted by path, optionally excluding a folder', () => {
		const vault = new FakeVault();
		vault.addPdf('b.pdf');
		vault.addPdf('a/x.PDF');
		vault.addPdf('Lumin/Signed/x (signed).pdf');
		void vault.createText('note.md', '');
		expect(listPdfs(vault).map((f) => f.path)).toEqual(['a/x.PDF', 'b.pdf', 'Lumin/Signed/x (signed).pdf']);
		expect(listPdfs(vault, 'Lumin/Signed').map((f) => f.path)).toEqual(['a/x.PDF', 'b.pdf']);
	});
});

describe('saveSignedCopy', () => {
	it('saves a new file and never overwrites', async () => {
		const vault = new FakeVault();
		vault.addPdf('Contracts/NDA.pdf');
		const original = await vault.readBinary('Contracts/NDA.pdf');
		const a = await saveSignedCopy(vault, 'Lumin/Signed', 'Contracts/NDA.pdf', new ArrayBuffer(5));
		const b = await saveSignedCopy(vault, 'Lumin/Signed', 'Contracts/NDA.pdf', new ArrayBuffer(6));
		expect(a).toBe('Lumin/Signed/NDA (signed).pdf');
		expect(b).toBe('Lumin/Signed/NDA (signed) 2.pdf');
		expect(await vault.readBinary('Contracts/NDA.pdf')).toBe(original);
	});

	it('does not overwrite when the signed folder is the source folder', async () => {
		const vault = new FakeVault();
		vault.addPdf('Contracts/NDA (signed).pdf');
		const p = await saveSignedCopy(vault, 'Contracts', 'Contracts/NDA.pdf', new ArrayBuffer(5));
		expect(p).toBe('Contracts/NDA (signed) 2.pdf');
	});
});
