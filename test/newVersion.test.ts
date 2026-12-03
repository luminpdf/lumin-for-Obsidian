import { describe, expect, it } from 'vitest';
import { CloudService } from '../src/cloud/cloudService';
import type { ActivityEntry } from '../src/shared/activity';
import { changedSinceUpload, sha256Hex } from '../src/shared/changes';
import { FM, readRecord, writeRecord } from '../src/shared/frontmatter';
import { buildPanelItems, describeItem } from '../src/shared/panelItems';
import type { TrackingRecord } from '../src/shared/types';
import { bodyText, jsonResponse, writeCalls } from './helpers';
import { setup } from './setup';

const doc = (id: string) =>
	jsonResponse(201, { id, name: 'NDA.pdf', size: 10, preview_url: `https://app.luminpdf.com/viewer/${id}`, location: { workspace_id: 'ws_1' } });

const bytes = (n: number, fill = 1): ArrayBuffer => new Uint8Array(n).fill(fill).buffer;

/** Each upload gets the next document ID: doc_1, doc_2, ... */
async function shared(t: ReturnType<typeof setup>): Promise<TrackingRecord> {
	let n = 0;
	t.http.on('POST', '/documents', () => doc(`doc_${++n}`));
	const r = await new CloudService(t.deps).share('Contracts/NDA.pdf');
	return r!;
}

describe('upload snapshot', () => {
	it('records size, modification time and SHA-256 when a file is uploaded', async () => {
		const t = setup();
		const r = await shared(t);
		expect(r.uploaded).toEqual({ size: 10, mtime: 0, sha256: await sha256Hex(bytes(10, 0)) });
		const fm = await t.vault.readFrontmatter(r.notePath);
		expect(fm?.[FM.uploadedSize]).toBe(10);
		expect(fm?.[FM.uploadedSha256]).toMatch(/^[0-9a-f]{64}$/);
		expect(readRecord(r.notePath, fm)?.uploaded).toEqual(r.uploaded);
		expect(r.uploadedAt).toBe('2026-11-30T00:00:00.000Z');
		expect(fm?.[FM.uploadedAt]).toBe('2026-11-30T00:00:00.000Z');
	});

	it('reads older notes without a snapshot as unknown', () => {
		const fm: Record<string, unknown> = {};
		writeRecord(fm, {
			sourcePath: 'a.pdf', sourceMissing: false, documentId: 'd', workspaceId: 'w', signatureRequestId: null, status: 'shared',
			apiStatus: null, updatedAt: '', url: null, signedCopyPath: null, expiresAt: null, title: null, location: null, uploaded: null,
		});
		expect(readRecord('n.md', fm)?.uploaded).toBeNull();
		expect(readRecord('n.md', { ...fm, [FM.uploadedSize]: 5, [FM.uploadedModified]: 'x', [FM.uploadedSha256]: 'nope' })?.uploaded).toBeNull();
	});
});

describe('changedSinceUpload', () => {
	const rec = { sourceMissing: false, uploaded: { size: 10, mtime: 1_000_000, sha256: 'a'.repeat(64) } } as TrackingRecord;
	it('flags a different size or a later modification time', () => {
		expect(changedSinceUpload(rec, { size: 11, mtime: 1_000_000 })).toBe(true);
		expect(changedSinceUpload(rec, { size: 10, mtime: 1_000_000 + 60_000 })).toBe(true);
	});
	it('ignores small time differences, missing files and notes without a snapshot', () => {
		expect(changedSinceUpload(rec, { size: 10, mtime: 1_001_500 })).toBe(false);
		expect(changedSinceUpload({ ...rec, sourceMissing: true }, { size: 11, mtime: 0 })).toBe(false);
		expect(changedSinceUpload({ ...rec, uploaded: null }, { size: 11, mtime: 0 })).toBe(false);
		expect(changedSinceUpload(null, { size: 11, mtime: 0 })).toBe(false);
	});
	it('shows "Edited since upload" in the panel', () => {
		const [item] = buildPanelItems([{ path: 'NDA.pdf', size: 12, mtime: 5 }], [{ ...rec, sourcePath: 'NDA.pdf', status: 'shared', updatedAt: '' }]);
		expect(item!.change).toBe('edited');
		expect(describeItem(item!, 0)).toBe('Uploaded · Edited since upload');
	});
});

describe('upload new version', () => {
	it('uploads the edited file as a new document, after a confirmation, and repoints the note', async () => {
		const t = setup({ confirmShareUploads: false });
		const log: ActivityEntry[] = [];
		const first = await shared(t);
		t.vault.editPdf('Contracts/NDA.pdf', bytes(20), 5_000_000);
		const r = await new CloudService({ ...t.deps, log: (e) => log.push(e) }).uploadNewVersion(first);
		expect(t.confirm).toHaveBeenCalledOnce();
		expect(t.confirm.mock.calls[0]![0].context).toBe('newVersion');
		expect(r).not.toBe('unchanged');
		const rec = r as TrackingRecord;
		expect(rec.documentId).toBe('doc_2');
		expect(rec.notePath).toBe(first.notePath);
		expect(rec.status).toBe('shared');
		expect(rec.uploaded).toMatchObject({ size: 20, mtime: 5_000_000 });
		expect(rec.uploadedAt).toBe('2026-11-30T00:00:00.000Z');
		expect(log.map((e) => e.kind)).toEqual(['newVersion']);
		expect(writeCalls(t.http)).toEqual(['POST /v1/documents', 'POST /v1/documents']);
	});

	it('preselects where the previous version was saved', async () => {
		const t = setup({ confirm: { type: 'space', space: { id: 'sp_1', name: 'Sales' } } });
		const first = await shared(t);
		expect(first.location).toBe('Space: Sales');
		t.vault.editPdf('Contracts/NDA.pdf', bytes(20), 5_000_000);
		await new CloudService(t.deps).uploadNewVersion(first);
		expect(t.confirm.mock.calls[1]![0].destination).toEqual({ type: 'space', space: { id: 'sp_1', name: 'Sales' } });
		expect(bodyText(t.http.calls.filter((c) => c.method === 'POST')[1]!)).toContain('name="location[space_id]"\r\n\r\nsp_1');
	});

	it('sends nothing when only the modification time changed, and clears the flag', async () => {
		const t = setup();
		const first = await shared(t);
		t.vault.touch('Contracts/NDA.pdf', 9_000_000);
		expect(await new CloudService(t.deps).uploadNewVersion(first)).toBe('unchanged');
		expect(writeCalls(t.http)).toEqual(['POST /v1/documents']);
		expect(t.confirm).toHaveBeenCalledOnce(); // only the first upload
		const now = t.store.forNote(first.notePath)!;
		expect(changedSinceUpload(now, t.vault.fileInfo('Contracts/NDA.pdf'))).toBe(false);
	});

	it('uploads nothing when the user cancels', async () => {
		const t = setup();
		const first = await shared(t);
		t.vault.editPdf('Contracts/NDA.pdf', bytes(20), 5_000_000);
		t.confirm.mockResolvedValueOnce(false);
		expect(await new CloudService(t.deps).uploadNewVersion(first)).toBeNull();
		expect(writeCalls(t.http)).toEqual(['POST /v1/documents']);
	});

	it('refuses while out for signature', async () => {
		const t = setup();
		const first = await shared(t);
		const signing = await t.store.update(first.notePath, { status: 'signing', signatureRequestId: 'sr_1' });
		await expect(new CloudService(t.deps).uploadNewVersion(signing)).rejects.toThrow(/Cancel the request first/);
		expect(writeCalls(t.http)).toEqual(['POST /v1/documents']);
	});
});
