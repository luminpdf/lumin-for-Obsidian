import { describe, expect, it } from 'vitest';
import {
	buildPanelItems,
	countByZone,
	describeItem,
	filterItems,
	longDate,
	shortDate,
	viewHint,
	zoneLabel,
	zoneTooltip,
} from '../src/shared/panelItems';
import type { TrackingRecord } from '../src/shared/types';

const NOW = Date.parse('2026-12-03T12:00:00Z');
const day = 24 * 3600 * 1000;
const UPLOADED = '2026-12-02T09:00:00.000Z';
// Dates follow the system locale, so expected strings are built with the same helpers.
const DEC2 = shortDate(Date.parse(UPLOADED), NOW);
const esc = (x: string): string => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const snap = { size: 2048, mtime: NOW - 5 * day, sha256: 'a'.repeat(64) };

const rec = (sourcePath: string, over: Partial<TrackingRecord> = {}): TrackingRecord => ({
	notePath: `Lumin/Tracking/${sourcePath.split('/').pop()} (Lumin).md`,
	sourcePath,
	sourceMissing: false,
	documentId: 'doc',
	workspaceId: 'ws',
	signatureRequestId: null,
	status: 'shared',
	apiStatus: null,
	updatedAt: new Date(NOW - day).toISOString(),
	url: 'https://app.luminpdf.com/viewer/doc',
	signedCopyPath: null,
	expiresAt: null,
	title: null,
	location: 'Space: Sales',
	uploaded: snap,
	uploadedAt: UPLOADED,
	...over,
});

const pdfs = [
	{ path: 'Contracts/NDA.pdf', size: 2048, mtime: NOW - 5 * day },
	{ path: 'Lease.pdf', size: 1024 * 1024 * 3, mtime: NOW - 2 * day },
	{ path: 'Old/Draft.pdf', size: 100, mtime: NOW - 30 * day },
];

const nda = (over: Partial<TrackingRecord> = {}, files = pdfs) => buildPanelItems(files, [rec('Contracts/NDA.pdf', over)]).find((i) => i.path === 'Contracts/NDA.pdf')!;

describe('panel list', () => {
	it('lists every PDF once, Uploaded when tracked, plus uploaded documents whose file was deleted', () => {
		const items = buildPanelItems(pdfs, [rec('Contracts/NDA.pdf'), rec('Gone/Old.pdf', { sourceMissing: true })]);
		expect(items.map((i) => [i.path, i.zone, i.missing])).toEqual([
			['Contracts/NDA.pdf', 'uploaded', false],
			['Gone/Old.pdf', 'uploaded', true],
			['Lease.pdf', 'local', false],
			['Old/Draft.pdf', 'local', false],
		]);
	});

	it('sorts by latest activity: file edits or Lumin updates', () => {
		const items = buildPanelItems(pdfs, [rec('Old/Draft.pdf', { updatedAt: new Date(NOW - 1000).toISOString() })]);
		expect(items[0]!.path).toBe('Old/Draft.pdf');
	});

	it('filters by zone and search, and counts zones', () => {
		const items = buildPanelItems(pdfs, [rec('Contracts/NDA.pdf', { title: 'Mutual NDA with Acme' })]);
		expect(countByZone(items)).toEqual({ all: 3, uploaded: 1, local: 2 });
		expect(filterItems(items, 'local', '').map((i) => i.path)).toEqual(['Lease.pdf', 'Old/Draft.pdf']);
		expect(filterItems(items, 'all', 'acme').map((i) => i.path)).toEqual(['Contracts/NDA.pdf']);
		expect(filterItems(items, 'uploaded', 'lease')).toEqual([]);
	});
});

describe('row labels (D-29)', () => {
	it('starts a Local row with "Local" and its folder', () => {
		const [, lease, draft] = buildPanelItems(pdfs, [rec('Contracts/NDA.pdf')]);
		expect(describeItem(lease!, NOW)).toBe('Local · Vault root');
		expect(describeItem(draft!, NOW)).toBe('Local · Old');
		expect(zoneTooltip(lease!)).toBe('Only in this vault. Nothing was uploaded.');
	});

	it('says when the file was last uploaded', () => {
		const item = nda();
		expect(item.uploadedAt).toBe(Date.parse(UPLOADED));
		expect(zoneLabel(item, NOW)).toBe(`Last uploaded on ${DEC2}`);
		expect(describeItem(item, NOW)).toBe(zoneLabel(item, NOW));
		expect(zoneTooltip(item).startsWith(`Last uploaded to Lumin on ${longDate(Date.parse(UPLOADED))} (Space: Sales). The copy in Lumin is separate`)).toBe(true);
	});

	it('adds the year for an upload in an earlier year', () => {
		const jun = Date.parse('2025-06-01T09:00:00.000Z');
		expect(shortDate(jun, NOW)).toContain('2025');
		expect(zoneLabel(nda({ uploadedAt: '2025-06-01T09:00:00.000Z' }), NOW)).toBe(`Last uploaded on ${shortDate(jun, NOW)}`);
	});

	it('falls back to the Activity log, then to plain "Uploaded"', () => {
		const old = rec('Contracts/NDA.pdf', { uploadedAt: null });
		const fromLog = buildPanelItems(pdfs, [old], (p) => (p === 'Contracts/NDA.pdf' ? '2026-11-20T09:00:00.000Z' : null))[0]!;
		expect(zoneLabel(fromLog, NOW)).toBe(`Last uploaded on ${shortDate(Date.parse('2026-11-20T09:00:00.000Z'), NOW)}`);
		const unknown = buildPanelItems(pdfs, [old])[0]!;
		expect(zoneLabel(unknown, NOW)).toBe('Uploaded');
		expect(zoneTooltip(unknown)).toMatch(/^Uploaded to Lumin \(Space: Sales\)\./);
	});

	it('shows "Edited since upload" after the label', () => {
		const item = nda({}, [{ path: 'Contracts/NDA.pdf', size: 4096, mtime: NOW }]);
		expect(item.change).toBe('edited');
		expect(describeItem(item, NOW)).toBe(`${zoneLabel(item, NOW)} · Edited since upload`);
		expect(zoneTooltip(item)).toMatch(/Lumin has the earlier version\.$/);
	});

	it('keeps a status left from signing, and marks a deleted file', () => {
		const due = new Date(NOW + 3 * day).toISOString();
		expect(describeItem(nda({ status: 'signing', expiresAt: due }), NOW)).toMatch(new RegExp(`^${esc(`Last uploaded on ${DEC2}`)} · Out for signature · Due `));
		expect(describeItem(nda({ status: 'signed' }), NOW)).toBe(`Last uploaded on ${DEC2} · Signed`);
		const missing = buildPanelItems([], [rec('Gone.pdf', { sourceMissing: true })])[0]!;
		expect(describeItem(missing, NOW)).toBe(`Last uploaded on ${DEC2} · Local file deleted`);
	});
});

describe('notes from before change tracking (D-29)', () => {
	it('reports "unknown" instead of "no changes"', () => {
		const item = nda({ uploaded: null });
		expect(item.change).toBe('unknown');
		expect(describeItem(item, NOW)).toBe(`Last uploaded on ${DEC2}`);
		expect(zoneTooltip(item)).toMatch(/can't tell whether this file changed\.$/);
		expect(nda().change).toBe('none');
		expect(buildPanelItems([], [rec('Gone.pdf', { sourceMissing: true, uploaded: null })])[0]!.change).toBe('none');
	});
});

describe('View button hint (D-29)', () => {
	it('names the copy it opens', () => {
		expect(viewHint(nda(), NOW)).toBe(`Open the copy uploaded on ${DEC2} in Lumin`);
		expect(viewHint(nda({ uploadedAt: null }), NOW)).toBe('Open the uploaded copy in Lumin');
		expect(viewHint(nda({ url: null }), NOW)).toBe('No Lumin link for this document');
	});

	it('warns that Lumin has the earlier version after an edit', () => {
		const item = nda({}, [{ path: 'Contracts/NDA.pdf', size: 4096, mtime: NOW }]);
		expect(viewHint(item, NOW)).toBe(`Open the copy uploaded on ${DEC2} in Lumin. This file was edited since, so Lumin has the earlier version.`);
	});
});
