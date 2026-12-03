import { describe, expect, it, vi } from 'vitest';
import { CloudService } from '../src/cloud/cloudService';
import { LuminApiError, NetworkError } from '../src/cloud/errors';
import { StatusPoller } from '../src/cloud/statusPoller';
import { FM } from '../src/shared/frontmatter';
import type { ValidatedForm } from '../src/shared/signatureForm';
import { jsonResponse, pdfResponse } from './helpers';
import { setup } from './setup';

const form: ValidatedForm = {
	title: 'NDA',
	signers: [{ name: 'Signer', email: 'signer@example.com', order: 1 }],
	expiresAt: new Date('2026-12-14T23:59:59Z'),
	signingType: 'SAME_TIME',
};

async function sentDoc(statusBody: () => unknown) {
	const t = setup();
	t.http
		.on('POST', '/documents', jsonResponse(201, { id: 'doc_1', preview_url: 'https://app.luminpdf.com/viewer/doc_1', size: 10, name: 'NDA.pdf' }))
		.on('POST', '/signature_request/send', jsonResponse(201, { signature_request: { signature_request_id: 'sr_1', status: 'WAITING_FOR_PROCESSING' } }))
		.on('GET', '/signature_request/sr_1/file', pdfResponse('%PDF-1.7 signed bytes'))
		.on('GET', '/signature_request/sr_1', () => jsonResponse(200, statusBody()));
	const svc = new CloudService(t.deps);
	const record = (await svc.sendForSignature('Contracts/NDA.pdf', form))!;
	return { ...t, svc, record };
}

const sr = (status: string, extra: Record<string, unknown> = {}) => ({
	signature_request: {
		signature_request_id: 'sr_1',
		status,
		details_url: 'https://app.luminpdf.com/sign/sr_1',
		expires_at: String(Date.parse('2026-12-14T23:59:59Z')),
		...extra,
	},
});

describe('refresh', () => {
	it.each([
		['NEED_TO_SIGN', 'signing'],
		['WAITING_FOR_OTHERS', 'signing'],
		['APPROVED', 'signed'],
		['REJECTED', 'rejected'],
		['CANCELLED', 'canceled'],
		['FAILED', 'failed'],
	])('API %s -> tracking note %s', async (api, state) => {
		const t = await sentDoc(() => sr(api));
		const next = await t.svc.refresh(t.record);
		expect(next.status).toBe(state);
		const fm = await t.vault.readFrontmatter('Lumin/NDA (Lumin).md');
		expect(fm?.[FM.status]).toBe(state);
		expect(fm?.[FM.apiStatus]).toBe(api);
		expect(fm?.[FM.url]).toBe('https://app.luminpdf.com/sign/sr_1');
	});

	it('derives expired from the due date', async () => {
		const t = await sentDoc(() => sr('NEED_TO_SIGN', { expires_at: String(Date.parse('2026-11-29T00:00:00Z')) }));
		expect((await t.svc.refresh(t.record)).status).toBe('expired');
	});

	it('does not rewrite the note when nothing changed', async () => {
		const t = await sentDoc(() => sr('NEED_TO_SIGN'));
		const first = await t.svc.refresh(t.record);
		const writes = t.vault.writes.length;
		const second = await t.svc.refresh(first);
		expect(second).toBe(first);
		expect(t.vault.writes.length).toBe(writes);
	});

	it('refreshAll checks pending records only', async () => {
		const t = await sentDoc(() => sr('APPROVED'));
		expect(t.svc.pendingRecords()).toHaveLength(1);
		expect(await t.svc.refreshAll()).toEqual({ updated: 1, failed: 0 });
		expect(t.svc.pendingRecords()).toHaveLength(0);
	});

	it('refreshAll stops at the first auth error', async () => {
		let status = 200;
		const t = await sentDoc(() => sr('NEED_TO_SIGN'));
		t.http.calls.length = 0;
		const svc = new CloudService({
			...t.deps,
			client: Object.assign(Object.create(Object.getPrototypeOf(t.deps.client) as object), t.deps.client, {
				getSignatureRequest: async () => {
					status = 401;
					throw new LuminApiError(401, 'invalid_credentials', '');
				},
			}),
		});
		await expect(svc.refreshAll()).rejects.toBeInstanceOf(LuminApiError);
		expect(status).toBe(401);
	});
});

describe('download signed copy', () => {
	it('saves a new file in the signed folder and links it, leaving the original alone', async () => {
		const t = await sentDoc(() => sr('APPROVED'));
		const signed = await t.svc.refresh(t.record);
		const original = await t.vault.readBinary('Contracts/NDA.pdf');
		const done = await t.svc.downloadSigned(signed);
		expect(done.signedCopyPath).toBe('Lumin/Signed/NDA (signed).pdf');
		expect(new TextDecoder().decode(await t.vault.readBinary('Lumin/Signed/NDA (signed).pdf'))).toContain('%PDF');
		expect(await t.vault.readBinary('Contracts/NDA.pdf')).toBe(original);
		expect((await t.vault.readFrontmatter('Lumin/NDA (Lumin).md'))?.[FM.signedCopy]).toBe('[[Lumin/Signed/NDA (signed).pdf]]');
		const again = await t.svc.downloadSigned(done);
		expect(again.signedCopyPath).toBe('Lumin/Signed/NDA (signed) 2.pdf');
	});

	it('refuses before the document is signed', async () => {
		const t = await sentDoc(() => sr('NEED_TO_SIGN'));
		await expect(t.svc.downloadSigned(t.record)).rejects.toThrow(/once everyone has signed/);
	});
});

describe('StatusPoller', () => {
	function poller(over: Partial<ConstructorParameters<typeof StatusPoller>[0]> = {}) {
		const timers: Array<{ fn: () => void; ms: number }> = [];
		const refreshAll = vi.fn(async () => ({}));
		const onAuthFailure = vi.fn();
		const p = new StatusPoller({
			isConnected: () => true,
			pendingCount: () => 1,
			refreshAll,
			intervalMinutes: () => 2,
			onAuthFailure,
			setInterval: (fn, ms) => timers.push({ fn, ms }),
			clearInterval: () => {},
			...over,
		});
		return { p, timers, refreshAll, onAuthFailure };
	}

	it('runs only while a panel is open', () => {
		const { p, timers } = poller();
		expect(p.active).toBe(false);
		p.panelOpened();
		expect(p.active).toBe(true);
		expect(timers[0]!.ms).toBe(120_000);
		p.panelClosed();
		expect(p.active).toBe(false);
	});

	it('never starts or requests when not connected', async () => {
		const { p, refreshAll } = poller({ isConnected: () => false });
		p.panelOpened();
		expect(p.active).toBe(false);
		await p.tick();
		expect(refreshAll).not.toHaveBeenCalled();
	});

	it('skips ticks when nothing is pending', async () => {
		const { p, refreshAll } = poller({ pendingCount: () => 0 });
		p.panelOpened();
		await p.tick();
		expect(refreshAll).not.toHaveBeenCalled();
	});

	it('suspends on an auth error until resumed', async () => {
		const { p, refreshAll, onAuthFailure } = poller();
		refreshAll.mockRejectedValueOnce(new LuminApiError(401, 'invalid_credentials', ''));
		p.panelOpened();
		await p.tick();
		expect(onAuthFailure).toHaveBeenCalledOnce();
		expect(p.active).toBe(false);
		p.restart();
		expect(p.active).toBe(false);
		p.resume();
		expect(p.active).toBe(true);
	});

	it('keeps polling after a network error', async () => {
		const { p, refreshAll, onAuthFailure } = poller();
		refreshAll.mockRejectedValueOnce(new NetworkError(new Error('offline')));
		p.panelOpened();
		await p.tick();
		expect(onAuthFailure).not.toHaveBeenCalled();
		expect(p.active).toBe(true);
	});
});
