import { describe, expect, it, vi } from 'vitest';
import { CloudService } from '../src/cloud/cloudService';
import { GateError } from '../src/cloud/errors';
import { approvedDestination } from '../src/cloud/gateTicket';
import { type UploadPlan, UploadGate } from '../src/cloud/uploadGate';
import { type UploadDestination, defaultDestination, destinationKey, sanitizeSettings } from '../src/settings';
import { MockHttp, bodyText, jsonResponse, makeClient, writeCalls } from './helpers';
import { setup } from './setup';

const sales: UploadDestination = { type: 'space', space: { id: 'sp_1', name: 'Sales' } };
const uploaded = jsonResponse(201, { id: 'doc_1', name: 'NDA.pdf', size: 10, preview_url: 'https://app.luminpdf.com/viewer/doc_1' });

const plan = (over: Partial<UploadPlan> = {}): UploadPlan => ({
	kind: 'share',
	filePath: 'a/NDA.pdf',
	fileName: 'NDA.pdf',
	size: 10,
	workspace: { id: 'ws_1', name: 'Acme' },
	destination: { type: 'workspace' },
	destinationChoices: [{ type: 'workspace' }, { type: 'personal' }, sales],
	uploadToWorkspace: true,
	recipients: [],
	...over,
});

describe('UploadGate destinations', () => {
	it('binds the destination picked in the confirmation to the ticket', async () => {
		const gate = new UploadGate(async () => sales, () => ({ confirmShareUploads: true }));
		const t = await gate.approve(plan());
		expect(approvedDestination(t!)).toEqual(sales);
	});

	it('uses the default destination when the user confirms as shown', async () => {
		const gate = new UploadGate(async () => true, () => ({ confirmShareUploads: true }));
		const t = await gate.approve(plan({ destination: { type: 'personal' } }));
		expect(approvedDestination(t!)).toEqual({ type: 'personal' });
	});

	it('rejects a destination that was not offered', async () => {
		const other: UploadDestination = { type: 'space', space: { id: 'sp_x', name: 'Other' } };
		const gate = new UploadGate(async () => other, () => ({ confirmShareUploads: true }));
		await expect(gate.approve(plan())).rejects.toBeInstanceOf(GateError);
	});
});

describe('LuminClient spaces', () => {
	it('lists spaces across pages', async () => {
		const page1 = Array.from({ length: 50 }, (_, i) => ({ space_id: `sp_${i}`, name: `S${i}` }));
		let n = 0;
		const http = new MockHttp().on('GET', '/workspaces/spaces', () =>
			++n === 1
				? jsonResponse(200, { page: 1, limit: 50, total_count: 51, data: page1 })
				: jsonResponse(200, { page: 2, limit: 50, total_count: 51, data: [{ space_id: 'sp_50', name: '' }] }),
		);
		const spaces = await makeClient(http).listSpaces();
		expect(spaces).toHaveLength(51);
		expect(spaces[50]).toEqual({ id: 'sp_50', name: 'Untitled space' });
		expect(http.calls.map((c) => new URL(c.url).search)).toEqual(['?page=1&limit=50', '?page=2&limit=50']);
	});
});

describe('CloudService destinations', () => {
	it('offers workspace, personal and every Space, preselecting the default', async () => {
		const t = setup();
		t.http.on('POST', '/documents', uploaded);
		await new CloudService(t.deps).share('Contracts/NDA.pdf');
		const shown = t.confirm.mock.calls[0]![0];
		expect(shown.destination).toEqual({ type: 'workspace' });
		expect(shown.destinationChoices.map(destinationKey)).toEqual(['workspace', 'personal', 'space:sp_1']);
	});

	it('uploads to the Space picked in the confirmation', async () => {
		const t = setup({ confirm: sales });
		t.http.on('POST', '/documents', uploaded);
		await new CloudService(t.deps).share('Contracts/NDA.pdf');
		const body = bodyText(t.http.calls.find((c) => c.method === 'POST')!);
		expect(body).toContain('name="location[type]"\r\n\r\nspace');
		expect(body).toContain('name="location[space_id]"\r\n\r\nsp_1');
	});

	it('preselects the saved default Space', async () => {
		const t = setup();
		t.s.uploadLocation = 'space';
		t.s.defaultSpace = { id: 'sp_1', name: 'Sales' };
		t.http.on('POST', '/documents', uploaded);
		await new CloudService(t.deps).share('Contracts/NDA.pdf');
		expect(t.confirm.mock.calls[0]![0].destination).toEqual(sales);
	});

	it('falls back to the workspace when the saved Space no longer exists', async () => {
		const t = setup();
		t.s.uploadLocation = 'space';
		t.s.defaultSpace = { id: 'sp_gone', name: 'Old' };
		t.http.on('POST', '/documents', uploaded);
		await new CloudService(t.deps).share('Contracts/NDA.pdf');
		expect(t.confirm.mock.calls[0]![0].destination).toEqual({ type: 'workspace' });
	});

	it('still asks when Spaces cannot be listed, offering the saved default', async () => {
		const t = setup();
		t.s.uploadLocation = 'space';
		t.s.defaultSpace = { id: 'sp_9', name: 'Legal' };
		const http = new MockHttp()
			.on('GET', '/workspaces/spaces', jsonResponse(500, { error_code: 'server_error', error_message: 'x' }))
			.on('POST', '/documents', uploaded);
		const svc = new CloudService({ ...t.deps, client: makeClient(http, t.creds) });
		await svc.share('Contracts/NDA.pdf');
		const shown = t.confirm.mock.calls[0]![0];
		expect(shown.destination).toEqual({ type: 'space', space: { id: 'sp_9', name: 'Legal' } });
		expect(shown.destinationChoices.map(destinationKey)).toEqual(['workspace', 'personal', 'space:sp_9']);
	});

	it('uses the default without listing Spaces when share confirmation is off', async () => {
		const t = setup({ confirmShareUploads: false });
		t.s.uploadLocation = 'personal';
		t.http.on('POST', '/documents', uploaded);
		await new CloudService(t.deps).share('Contracts/NDA.pdf');
		expect(t.http.calls.map((c) => c.method)).toEqual(['POST']);
		expect(bodyText(t.http.calls[0]!)).toContain('name="location[type]"\r\n\r\npersonal');
	});

	it('reuses the Spaces list within a session and forgets it on disconnect', async () => {
		const t = setup();
		const svc = new CloudService(t.deps);
		await svc.listSpaces();
		await svc.listSpaces();
		expect(t.http.calls).toHaveLength(1);
		expect(svc.knownSpaces()).toEqual([{ id: 'sp_1', name: 'Sales' }]);
		await svc.disconnect();
		expect(svc.knownSpaces()).toEqual([]);
		expect(writeCalls(t.http)).toEqual([]);
	});

	it('offers no destination when a Shared file is sent for signature (nothing is uploaded)', async () => {
		const confirm = vi.fn(async (_p: Readonly<UploadPlan>) => true);
		const gate = new UploadGate(confirm, () => ({ confirmShareUploads: true }));
		const t = await gate.approve(plan({ kind: 'sign', uploadToWorkspace: false, recipients: [{ name: 'A', email: 'a@example.com', order: 1 }] }));
		expect(t!.approved.destination).toBeNull();
	});
});

describe('settings', () => {
	it('keeps a default Space only with its id and name', () => {
		expect(defaultDestination(sanitizeSettings({ uploadLocation: 'space', defaultSpace: { id: 'sp_1', name: 'Sales' } }))).toEqual(sales);
		expect(sanitizeSettings({ uploadLocation: 'space' }).uploadLocation).toBe('workspace');
		expect(sanitizeSettings({ uploadLocation: 'space', defaultSpace: { id: 1 } }).uploadLocation).toBe('workspace');
	});
});


describe('share after export', () => {
	it('always asks, offers Spaces and records where the PDF went', async () => {
		const t = setup({ confirmShareUploads: false, confirm: sales });
		t.http.on('POST', '/documents', uploaded);
		const r = await new CloudService(t.deps).share('Contracts/NDA.pdf', { afterExport: true });
		expect(t.confirm).toHaveBeenCalledOnce();
		const shown = t.confirm.mock.calls[0]![0];
		expect(shown.context).toBe('export');
		expect(shown.destinationChoices.map(destinationKey)).toContain('space:sp_1');
		expect(r?.location).toBe('Space: Sales');
	});

	it('uploads nothing when the user picks Not now', async () => {
		const t = setup({ confirmShareUploads: false, confirm: false });
		expect(await new CloudService(t.deps).share('Contracts/NDA.pdf', { afterExport: true })).toBeNull();
		expect(writeCalls(t.http)).toEqual([]);
	});
});

describe('uploading a file that was uploaded before (D-29)', () => {
	it('always asks, even with confirmation off, and says when', async () => {
		const t = setup({ confirmShareUploads: false });
		t.http.on('POST', '/documents', uploaded);
		const svc = new CloudService({ ...t.deps, lastUpload: (p) => (p === 'Contracts/NDA.pdf' ? '2026-12-02T10:00:00.000Z' : null) });
		await svc.share('Contracts/NDA.pdf');
		expect(t.confirm).toHaveBeenCalledOnce();
		const shown = t.confirm.mock.calls[0]![0];
		expect(shown.previousUploadAt).toBe('2026-12-02T10:00:00.000Z');
		expect(shown.destinationChoices.length).toBeGreaterThan(0);
	});

	it('does not ask for a first upload when confirmation is off', async () => {
		const t = setup({ confirmShareUploads: false });
		t.http.on('POST', '/documents', uploaded);
		await new CloudService({ ...t.deps, lastUpload: () => null }).share('Contracts/NDA.pdf');
		expect(t.confirm).not.toHaveBeenCalled();
	});

	it('uploads nothing when the user cancels the warning', async () => {
		const t = setup({ confirmShareUploads: false, confirm: false });
		const svc = new CloudService({ ...t.deps, lastUpload: () => '2026-12-02T10:00:00.000Z' });
		expect(await svc.share('Contracts/NDA.pdf')).toBeNull();
		expect(writeCalls(t.http)).toEqual([]);
	});
});
