import { describe, expect, it } from 'vitest';
import { CloudService } from '../src/cloud/cloudService';
import type { UploadPlan } from '../src/cloud/uploadGate';
import { FM } from '../src/shared/frontmatter';
import { type SignatureForm, type ValidatedForm, defaultForm, validateForm } from '../src/shared/signatureForm';
import { setup } from './setup';
import { jsonResponse, writeCalls } from './helpers';

const NOW = new Date('2026-11-30T10:00:00');

const form: ValidatedForm = {
	title: 'NDA',
	signers: [
		{ name: 'Signer One', email: 'signer1@example.com', order: 1 },
		{ name: 'Signer Two', email: 'signer2@example.com', order: 2 },
	],
	expiresAt: new Date('2026-12-14T23:59:59Z'),
	signingType: 'ORDER',
	emailHeading: 'Please sign',
};

const uploaded = jsonResponse(201, {
	id: 'doc_1',
	name: 'NDA.pdf',
	size: 10,
	preview_url: 'https://app.luminpdf.com/viewer/doc_1',
	location: { workspace_id: 'ws_1' },
});
const sent = jsonResponse(201, { signature_request: { signature_request_id: 'sr_1', created_at: '1', status: 'WAITING_FOR_PROCESSING' } });

describe('send for signature from Local', () => {
	it('shows exactly one confirmation naming the upload and every recipient', async () => {
		const t = setup({ confirmShareUploads: false });
		t.http.on('POST', '/documents', uploaded).on('POST', '/signature_request/send', sent);
		await new CloudService(t.deps).sendForSignature('Contracts/NDA.pdf', form);
		expect(t.confirm).toHaveBeenCalledOnce();
		const plan = t.confirm.mock.calls[0]![0] as unknown as UploadPlan;
		expect(plan.kind).toBe('sign');
		expect(plan.uploadToWorkspace).toBe(true);
		expect(plan.workspace.name).toBe('Acme');
		expect(plan.recipients.map((r) => r.email)).toEqual(['signer1@example.com', 'signer2@example.com']);
	});

	it('logs the upload and the request with a signer count, never an email', async () => {
		const t = setup();
		const log: Array<{ kind: string; detail?: string }> = [];
		t.http.on('POST', '/documents', uploaded).on('POST', '/signature_request/send', sent);
		await new CloudService({ ...t.deps, log: (e) => log.push(e) }).sendForSignature('Contracts/NDA.pdf', form);
		expect(log.map((e) => e.kind)).toEqual(['uploaded', 'sent']);
		expect(log[1]!.detail).toBe('2 signers, in order');
		expect(JSON.stringify(log)).not.toContain('example.com');
	});

	it('moves the file to Shared, then sends, and records the request', async () => {
		const t = setup();
		t.http.on('POST', '/documents', uploaded).on('POST', '/signature_request/send', sent);
		const r = await new CloudService(t.deps).sendForSignature('Contracts/NDA.pdf', form);
		expect(writeCalls(t.http)).toEqual([
			'POST /v1/documents',
			'POST /v1/signature_request/send',
		]);
		expect(r?.status).toBe('signing');
		const fm = await t.vault.readFrontmatter('Lumin/NDA (Lumin).md');
		expect(fm?.[FM.documentId]).toBe('doc_1');
		expect(fm?.[FM.signatureRequestId]).toBe('sr_1');
		expect(fm?.[FM.status]).toBe('signing');
		expect(fm?.[FM.apiStatus]).toBe('WAITING_FOR_PROCESSING');
		expect(fm?.[FM.title]).toBe('NDA');
	});

	it('sends no request when the confirmation is canceled', async () => {
		const t = setup({ confirm: false });
		expect(await new CloudService(t.deps).sendForSignature('Contracts/NDA.pdf', form)).toBeNull();
		expect(writeCalls(t.http)).toEqual([]);
		expect(t.vault.writes).toEqual([]);
		expect(t.store.stateOf('Contracts/NDA.pdf')).toBe('local');
	});

	it('keeps the document Shared when sending fails after the upload', async () => {
		const t = setup();
		t.http.on('POST', '/documents', uploaded).on('POST', '/signature_request/send', jsonResponse(400, { error_code: 'invalid_signer', error_message: 'bad' }));
		await expect(new CloudService(t.deps).sendForSignature('Contracts/NDA.pdf', form)).rejects.toMatchObject({ status: 400 });
		expect(t.store.stateOf('Contracts/NDA.pdf')).toBe('shared');
	});
});

describe('send for signature from Shared', () => {
	it('does not upload to the workspace again but still confirms recipients', async () => {
		const t = setup({ confirmShareUploads: false });
		t.http.on('POST', '/documents', uploaded).on('POST', '/signature_request/send', sent);
		const svc = new CloudService(t.deps);
		await svc.share('Contracts/NDA.pdf');
		expect(t.confirm).not.toHaveBeenCalled();
		await svc.sendForSignature('Contracts/NDA.pdf', form);
		expect(t.confirm).toHaveBeenCalledOnce();
		expect((t.confirm.mock.calls[0]![0] as unknown as UploadPlan).uploadToWorkspace).toBe(false);
		expect(t.http.calls.filter((c) => c.url.endsWith('/documents'))).toHaveLength(1);
	});

	it('refuses while a request is already out for signature', async () => {
		const t = setup();
		t.http.on('POST', '/documents', uploaded).on('POST', '/signature_request/send', sent);
		const svc = new CloudService(t.deps);
		await svc.sendForSignature('Contracts/NDA.pdf', form);
		await expect(svc.sendForSignature('Contracts/NDA.pdf', form)).rejects.toThrow(/already/);
	});
});

describe('cancel', () => {
	it('cancels and records the canceled state', async () => {
		const t = setup();
		t.http
			.on('POST', '/documents', uploaded)
			.on('POST', '/signature_request/send', sent)
			.on('PUT', '/signature_request/cancel/sr_1', jsonResponse(200, { signature_request_id: 'sr_1', status: 'CANCELLED' }));
		const svc = new CloudService(t.deps);
		const r = await svc.sendForSignature('Contracts/NDA.pdf', form);
		const c = await svc.cancel(r!);
		expect(c.status).toBe('canceled');
		expect((await t.vault.readFrontmatter('Lumin/NDA (Lumin).md'))?.[FM.apiStatus]).toBe('CANCELLED');
		await expect(svc.cancel(c)).rejects.toThrow(/Only a request/);
	});
});

describe('signature form validation', () => {
	const base = (over: Partial<SignatureForm> = {}): SignatureForm => ({
		...defaultForm('NDA', NOW),
		signers: [{ name: 'Signer', email: 'signer@example.com', order: 1 }],
		...over,
	});

	it('defaults the due date to 14 days out', () => {
		expect(defaultForm('x', NOW).dueDate).toBe('2026-12-14');
	});

	it('accepts a valid form and maps signing order', () => {
		const r = validateForm(
			base({
				signingOrder: true,
				signers: [
					{ name: 'B', email: 'b@example.com', order: 2 },
					{ name: 'A', email: 'a@example.com', order: 1 },
				],
			}),
			NOW,
		);
		expect(r.ok).toBe(true);
		if (r.ok) {
			expect(r.value.signingType).toBe('ORDER');
			expect(r.value.signers.map((s) => s.email)).toEqual(['a@example.com', 'b@example.com']);
		}
	});

	it('flattens order when signing order is off', () => {
		const r = validateForm(base({ signers: [{ name: 'A', email: 'a@example.com', order: 3 }] }), NOW);
		expect(r.ok && r.value.signers[0]!.order).toBe(1);
	});

	it('reports problems', () => {
		const r = validateForm(
			base({
				title: ' ',
				dueDate: '2026-11-01',
				signers: [
					{ name: '', email: 'not-an-email', order: 1 },
					{ name: 'X', email: 'dup@example.com', order: 1 },
					{ name: 'Y', email: 'DUP@example.com', order: 1 },
				],
			}),
			NOW,
		);
		expect(r.ok).toBe(false);
		if (!r.ok) {
			expect(r.errors).toEqual(
				expect.arrayContaining([
					'Enter a title.',
					'Signer 1: enter a name.',
					'Signer 1: enter a valid email address.',
					'Each signer needs a different email address.',
					'The due date must be in the future.',
				]),
			);
		}
	});

	it('ignores fully empty signer rows but needs at least one signer', () => {
		const r = validateForm(base({ signers: [{ name: '', email: '', order: 1 }] }), NOW);
		expect(!r.ok && r.errors).toContain('Add at least one signer.');
	});
});
