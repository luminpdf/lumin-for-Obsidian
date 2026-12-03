import { describe, expect, it } from 'vitest';
import { fromWikiLink, readRecord, writeRecord } from '../src/shared/frontmatter';
import { availablePath, formatBytes, safeFileName, stem } from '../src/shared/paths';
import { canCancel, canDownload, canSend, canShare, canTransition, mapApiStatus } from '../src/shared/state';
import { sanitizeSettings, DEFAULT_SETTINGS } from '../src/settings';

const NOW = Date.parse('2026-11-30T12:00:00Z');

describe('mapApiStatus', () => {
	it.each([
		['WAITING_FOR_PROCESSING', 'signing'],
		['NEED_TO_SIGN', 'signing'],
		['WAITING_FOR_OTHERS', 'signing'],
		['APPROVED', 'signed'],
		['REJECTED', 'rejected'],
		['CANCELLED', 'canceled'],
		['FAILED', 'failed'],
		['SOMETHING_NEW', 'signing'],
	])('%s -> %s', (api, state) => {
		expect(mapApiStatus(api, NOW + 1000, NOW)).toBe(state);
	});

	it('derives expired for pending requests past their due date', () => {
		expect(mapApiStatus('NEED_TO_SIGN', NOW - 1, NOW)).toBe('expired');
		expect(mapApiStatus('WAITING_FOR_OTHERS', NOW, NOW)).toBe('expired');
	});

	it('never overrides a final status with expired', () => {
		expect(mapApiStatus('APPROVED', NOW - 1, NOW)).toBe('signed');
		expect(mapApiStatus('CANCELLED', NOW - 1, NOW)).toBe('canceled');
	});
});

describe('transitions', () => {
	it('follows the documented state machine', () => {
		expect(canTransition('local', 'shared')).toBe(true);
		expect(canTransition('local', 'signing')).toBe(true);
		expect(canTransition('shared', 'signing')).toBe(true);
		expect(canTransition('signing', 'signed')).toBe(true);
		expect(canTransition('signed', 'signing')).toBe(false);
		expect(canTransition('shared', 'local')).toBe(false);
		expect(canTransition('signing', 'shared')).toBe(false);
	});

	it('gates actions by state', () => {
		expect(canShare('local')).toBe(true);
		expect(canShare('shared')).toBe(false);
		expect(canSend('local')).toBe(true);
		expect(canSend('shared')).toBe(true);
		expect(canSend('signing')).toBe(false);
		expect(canSend('signed')).toBe(false);
		expect(canSend('rejected')).toBe(true);
		expect(canCancel('signing')).toBe(true);
		expect(canCancel('signed')).toBe(false);
		expect(canDownload('signed')).toBe(true);
		expect(canDownload('signing')).toBe(false);
	});
});

describe('frontmatter', () => {
	it('round-trips a record', () => {
		const fm: Record<string, unknown> = { tags: ['work'] };
		const rec = {
			sourcePath: 'a/b.pdf',
			sourceMissing: false,
			documentId: 'd',
			workspaceId: 'w',
			signatureRequestId: 's',
			status: 'signing' as const,
			apiStatus: 'NEED_TO_SIGN',
			updatedAt: '2026-11-30T00:00:00.000Z',
			url: 'https://example.com/x',
			signedCopyPath: null,
			expiresAt: '2026-12-30T00:00:00.000Z',
			title: 'T',
			location: 'Space: Sales',
			uploaded: { size: 10, mtime: Date.parse('2026-11-29T00:00:00.000Z'), sha256: 'a'.repeat(64) },
			uploadedAt: '2026-11-29T08:30:00.000Z',
		};
		writeRecord(fm, rec);
		expect(fm.tags).toEqual(['work', 'lumin']);
		expect(readRecord('Lumin/b.md', fm)).toEqual({ notePath: 'Lumin/b.md', ...rec });
		expect(fm.lumin_uploaded_at).toBe('2026-11-29T08:30:00.000Z');
	});

	it('reads a note without an upload date (written before it was recorded)', () => {
		const fm = { lumin_source: '[[a.pdf]]', lumin_status: 'shared', lumin_uploaded_at: 'not a date' };
		expect(readRecord('n.md', fm)?.uploadedAt).toBeNull();
		expect(readRecord('n.md', { lumin_source: '[[a.pdf]]', lumin_status: 'shared' })?.uploadedAt).toBeNull();
	});

	it('rejects notes without a source or with an unknown status', () => {
		expect(readRecord('x.md', { lumin_status: 'shared' })).toBeNull();
		expect(readRecord('x.md', { lumin_source: '[[a.pdf]]', lumin_status: 'local' })).toBeNull();
		expect(readRecord('x.md', null)).toBeNull();
	});

	it('parses wiki links with aliases', () => {
		expect(fromWikiLink('[[a/b.pdf|B]]')).toBe('a/b.pdf');
		expect(fromWikiLink('a/b.pdf')).toBe('a/b.pdf');
		expect(fromWikiLink('')).toBeNull();
	});
});

describe('paths', () => {
	it('sanitizes and deduplicates names', () => {
		expect(safeFileName('a/b:c?')).toBe('a-b-c-');
		expect(stem('x/y.z.pdf')).toBe('y.z');
		const taken = new Set(['F/a.md', 'F/a 2.md']);
		expect(availablePath('F', 'a', 'md', (p) => taken.has(p))).toBe('F/a 3.md');
		expect(availablePath('', 'a', 'md', () => false)).toBe('a.md');
		expect(formatBytes(2048)).toBe('2.0 KB');
	});
});

describe('settings', () => {
	it('never keeps an API key or unknown fields from data.json', () => {
		const s = sanitizeSettings({ apiKey: 'secret', token: 'x', pollMinutes: 0, environment: 'sandbox' });
		expect(Object.keys(s).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort());
		expect(JSON.stringify(s)).not.toContain('secret');
		expect(s.pollMinutes).toBe(1);
		expect(s.environment).toBe('sandbox');
	});
});
