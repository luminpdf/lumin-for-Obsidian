import { describe, expect, it } from 'vitest';
import { CloudService, SigningDisabledError } from '../src/cloud/cloudService';
import { describeError } from '../src/cloud/errors';
import { FEATURES } from '../src/shared/features';
import type { ValidatedForm } from '../src/shared/signatureForm';
import type { TrackingRecord } from '../src/shared/types';
import { jsonResponse } from './helpers';
import { setup } from './setup';

const form: ValidatedForm = {
	title: 'NDA',
	signers: [{ name: 'Signer One', email: 'signer1@example.com', order: 1 }],
	expiresAt: new Date('2026-12-14T23:59:59Z'),
	signingType: 'SAME_TIME',
	emailHeading: 'Please sign',
};

const uploaded = jsonResponse(201, { id: 'doc_1', name: 'NDA.pdf', size: 10, preview_url: 'https://app.luminpdf.com/viewer/doc_1' });

/** A service wired like the shipped plugin: no `signingEnabled` override. */
function shipped() {
	const t = setup();
	const { signingEnabled: _on, ...deps } = t.deps;
	return { ...t, svc: new CloudService(deps) };
}

/** A tracking note left over from when signing was on. */
async function legacy(t: ReturnType<typeof setup>, status: TrackingRecord['status']): Promise<TrackingRecord> {
	return t.store.create({
		sourcePath: 'Contracts/NDA.pdf',
		documentId: 'doc_1',
		workspaceId: 'ws_1',
		signatureRequestId: 'sr_1',
		status,
		apiStatus: status === 'signed' ? 'APPROVED' : 'NEED_TO_SIGN',
		url: 'https://app.luminpdf.com/viewer/doc_1',
		signedCopyPath: null,
		expiresAt: null,
		title: 'NDA',
	});
}

describe('signing is switched off in this version (D-28)', () => {
	it('ships with the switch off', () => {
		// Turning signing back on is a product decision: update D-28 and this test together.
		expect(FEATURES.signing).toBe(false);
	});

	it('refuses to send for signature before anything is read, confirmed or sent', async () => {
		const t = shipped();
		expect(t.svc.signingEnabled()).toBe(false);
		await expect(t.svc.sendForSignature('Contracts/NDA.pdf', form)).rejects.toBeInstanceOf(SigningDisabledError);
		expect(t.confirm).not.toHaveBeenCalled();
		expect(t.http.calls).toEqual([]);
		expect(t.store.all()).toEqual([]);
	});

	it('makes no status, cancel or download request for notes left from earlier', async () => {
		const t = shipped();
		const signing = await legacy(t, 'signing');
		expect(t.svc.pendingRecords()).toEqual([]);
		expect(await t.svc.refreshAll()).toEqual({ updated: 0, failed: 0 });
		await expect(t.svc.refresh(signing)).rejects.toBeInstanceOf(SigningDisabledError);
		await expect(t.svc.cancel(signing)).rejects.toBeInstanceOf(SigningDisabledError);
		await expect(t.svc.downloadSigned({ ...signing, status: 'signed' })).rejects.toBeInstanceOf(SigningDisabledError);
		expect(t.http.calls).toEqual([]);
		expect(t.store.forNote(signing.notePath)?.status).toBe('signing');
	});

	it('explains the refusal in plain words', () => {
		expect(describeError(new SigningDisabledError())).toBe('Sending for signature is turned off in this version of the plugin.');
	});

	it('still uploads', async () => {
		const t = shipped();
		t.http.on('POST', '/documents', uploaded);
		const r = await t.svc.share('Contracts/NDA.pdf');
		expect(r?.status).toBe('shared');
		expect(t.http.calls.filter((c) => c.method === 'POST').map((c) => new URL(c.url).pathname.replace(/^.*\/documents/, '/documents'))).toEqual(['/documents']);
	});
});
