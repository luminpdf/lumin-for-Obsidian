import { describe, expect, it } from 'vitest';
import { CloudService } from '../src/cloud/cloudService';
import {
	type ActivityEntry,
	MAX_ACTIVITY,
	addActivity,
	describeActivity,
	groupByDay,
	lastUploadOf,
	renameInActivity,
	sanitizeActivity,
} from '../src/shared/activity';
import { sanitizeSettings } from '../src/settings';
import { jsonResponse } from './helpers';
import { setup } from './setup';

const e = (over: Partial<ActivityEntry> = {}): ActivityEntry => ({
	at: '2026-12-01T10:00:00.000Z',
	kind: 'uploaded',
	path: 'Contracts/NDA.pdf',
	detail: 'Space: Sales',
	...over,
});

describe('activity log', () => {
	it('keeps the newest first and caps the length', () => {
		let log: ActivityEntry[] = [];
		for (let i = 0; i < MAX_ACTIVITY + 5; i++) log = addActivity(log, e({ path: `${i}.pdf` }));
		expect(log).toHaveLength(MAX_ACTIVITY);
		expect(log[0]!.path).toBe(`${MAX_ACTIVITY + 4}.pdf`);
	});

	it('drops malformed entries from data.json', () => {
		const raw = [e(), { at: 'nope', kind: 'uploaded', path: 'a.pdf' }, { ...e(), kind: 'hacked' }, { ...e(), path: '' }, 5];
		expect(sanitizeActivity(raw)).toEqual([e()]);
		expect(sanitizeActivity('x')).toEqual([]);
		expect(sanitizeSettings({ activity: raw }).activity).toEqual([e()]);
		expect(sanitizeSettings({}).activity).toEqual([]);
	});

	it('describes each kind in one line', () => {
		expect(describeActivity(e())).toBe('Uploaded NDA.pdf to Space: Sales');
		expect(describeActivity(e({ kind: 'exported', detail: undefined }))).toBe('Exported NDA.pdf');
		expect(describeActivity(e({ kind: 'sent', detail: '2 signers, in order' }))).toBe('Sent NDA.pdf for signature (2 signers, in order)');
		expect(describeActivity(e({ kind: 'status', detail: 'Signed' }))).toBe('NDA.pdf: Signed');
		expect(describeActivity(e({ kind: 'canceled', detail: undefined }))).toBe('Canceled the signature request for NDA.pdf');
	});

	it('groups by day with Today and Yesterday', () => {
		const now = new Date(2026, 11, 3, 15).getTime();
		const groups = groupByDay(
			[e({ at: new Date(2026, 11, 3, 9).toISOString() }), e({ at: new Date(2026, 11, 2, 9).toISOString() }), e({ at: new Date(2026, 10, 20).toISOString() })],
			now,
		);
		expect(groups.map((g) => g.label).slice(0, 2)).toEqual(['Today', 'Yesterday']);
		expect(groups).toHaveLength(3);
	});

	it('follows renamed files', () => {
		const log = [e(), e({ path: 'Other.pdf' })];
		expect(renameInActivity(log, 'Contracts/NDA.pdf', 'Done/NDA.pdf')!.map((x) => x.path)).toEqual(['Done/NDA.pdf', 'Other.pdf']);
		expect(renameInActivity(log, 'Nope.pdf', 'x.pdf')).toBeNull();
	});
});

describe('lastUploadOf', () => {
	const log: ActivityEntry[] = [
		{ at: '2026-12-03T10:00:00.000Z', kind: 'exported', path: 'a.pdf' },
		{ at: '2026-12-02T10:00:00.000Z', kind: 'newVersion', path: 'a.pdf' },
		{ at: '2026-12-01T10:00:00.000Z', kind: 'uploaded', path: 'a.pdf' },
		{ at: '2026-11-01T10:00:00.000Z', kind: 'uploaded', path: 'b.pdf' },
	];
	it('finds the latest upload or new version of a path', () => {
		expect(lastUploadOf(log, 'a.pdf')).toBe('2026-12-02T10:00:00.000Z');
		expect(lastUploadOf(log, 'b.pdf')).toBe('2026-11-01T10:00:00.000Z');
		expect(lastUploadOf(log, 'c.pdf')).toBeNull();
	});
	it('still finds it after the file was renamed', () => {
		expect(lastUploadOf(renameInActivity(log, 'b.pdf', 'x/b.pdf')!, 'x/b.pdf')).toBe('2026-11-01T10:00:00.000Z');
	});
});

describe('CloudService records activity', () => {
	it('logs an upload with its location and never an email', async () => {
		const t = setup();
		const log: ActivityEntry[] = [];
		t.http.on('POST', '/documents', jsonResponse(201, { id: 'doc_1', name: 'NDA.pdf', size: 10, preview_url: 'https://app.luminpdf.com/viewer/doc_1' }));
		await new CloudService({ ...t.deps, log: (x) => log.push(x) }).share('Contracts/NDA.pdf');
		expect(log).toHaveLength(1);
		expect(log[0]).toMatchObject({ kind: 'uploaded', path: 'Contracts/NDA.pdf', detail: 'Workspace documents' });
		expect(JSON.stringify(log)).not.toContain('@');
	});
});
