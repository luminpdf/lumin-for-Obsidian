import { describe, expect, it, vi } from 'vitest';
import { CloudService } from '../src/cloud/cloudService';
import { NotConnectedError } from '../src/cloud/errors';
import { UploadGate } from '../src/cloud/uploadGate';
import { TrackingStore } from '../src/local/trackingStore';
import { FM } from '../src/shared/frontmatter';
import { FakeVault } from './fakeVault';
import { MemoryCredentials, MockHttp, jsonResponse, makeClient, settings } from './helpers';

export function setup(opts: { confirm?: boolean; connected?: boolean; confirmShareUploads?: boolean } = {}) {
	const vault = new FakeVault();
	vault.addPdf('Contracts/NDA.pdf', 10);
	const http = new MockHttp();
	const creds = new MemoryCredentials(opts.connected === false ? null : 'test-key');
	const s = settings({ confirmShareUploads: opts.confirmShareUploads ?? true });
	const confirm = vi.fn(async () => opts.confirm ?? true);
	const store = new TrackingStore(vault, () => 'Lumin', () => new Date('2026-11-30T00:00:00Z'));
	const save = vi.fn(async () => {});
	const now = new Date('2026-11-30T00:00:00Z');
	const deps = {
		client: makeClient(http, creds),
		gate: new UploadGate(confirm, () => ({ confirmShareUploads: s.confirmShareUploads })),
		credentials: creds,
		store,
		vault,
		settings: () => s,
		saveSettings: save,
		now: () => now,
	};
	return { vault, http, creds, s, confirm, store, save, deps };
}

describe('CloudService connection', () => {
	it('stores the key only after it is verified', async () => {
		const t = setup({ connected: false });
		t.http.on('GET', '/user/info', jsonResponse(401, { error_code: 'invalid_credentials' }));
		const svc = new CloudService(t.deps);
		await expect(svc.connect('bad')).rejects.toMatchObject({ status: 401 });
		expect(t.creds.key).toBeNull();
	});

	it('caches the workspace on connect and clears everything on disconnect', async () => {
		const t = setup({ connected: false });
		t.s.workspace = null;
		t.http
			.on('GET', '/user/info', jsonResponse(200, { id: 'u', name: 'n', email: 'e@example.com' }))
			.on('GET', '/workspaces/info', jsonResponse(200, { id: 'ws_2', name: 'Beta', owner: 'owner@example.com' }));
		const svc = new CloudService(t.deps);
		await svc.connect('good-key');
		expect(t.creds.key).toBe('good-key');
		expect(t.s.workspace).toEqual({ id: 'ws_2', name: 'Beta' });
		expect(JSON.stringify(t.s)).not.toContain('owner@example.com');
		expect(JSON.stringify(t.s)).not.toContain('good-key');
		await svc.disconnect();
		expect(t.creds.key).toBeNull();
		expect(t.s.workspace).toBeNull();
		expect(svc.isConnected()).toBe(false);
	});
});

describe('CloudService.share', () => {
	it('uploads after confirmation and creates a shared tracking note', async () => {
		const t = setup();
		t.http.on(
			'POST',
			'/documents',
			jsonResponse(201, { id: 'doc_1', name: 'NDA.pdf', size: 10, preview_url: 'https://app.luminpdf.com/viewer/doc_1', location: { type: 'workspace', workspace_id: 'ws_1' } }),
		);
		const r = await new CloudService(t.deps).share('Contracts/NDA.pdf');
		expect(t.confirm).toHaveBeenCalledOnce();
		expect(r?.status).toBe('shared');
		expect(t.store.stateOf('Contracts/NDA.pdf')).toBe('shared');
		const fm = await t.vault.readFrontmatter('Lumin/NDA.md');
		expect(fm?.[FM.documentId]).toBe('doc_1');
		expect(fm?.[FM.workspaceId]).toBe('ws_1');
		expect(fm?.[FM.url]).toBe('https://app.luminpdf.com/viewer/doc_1');
	});

	it('sends nothing and writes nothing when the user cancels', async () => {
		const t = setup({ confirm: false });
		expect(await new CloudService(t.deps).share('Contracts/NDA.pdf')).toBeNull();
		expect(t.http.fn).not.toHaveBeenCalled();
		expect(t.vault.writes).toEqual([]);
		expect(t.store.stateOf('Contracts/NDA.pdf')).toBe('local');
	});

	it('refuses when not connected, before asking', async () => {
		const t = setup({ connected: false });
		await expect(new CloudService(t.deps).share('Contracts/NDA.pdf')).rejects.toBeInstanceOf(NotConnectedError);
		expect(t.confirm).not.toHaveBeenCalled();
		expect(t.http.fn).not.toHaveBeenCalled();
	});

	it('refuses to share a file that is already shared', async () => {
		const t = setup();
		t.http.on('POST', '/documents', jsonResponse(201, { id: 'doc_1', preview_url: 'https://x', size: 10, name: 'NDA.pdf' }));
		const svc = new CloudService(t.deps);
		await svc.share('Contracts/NDA.pdf');
		await expect(svc.share('Contracts/NDA.pdf')).rejects.toThrow(/already/);
		expect(t.http.calls).toHaveLength(1);
	});

	it('does not create a tracking note when the upload fails', async () => {
		const t = setup();
		t.http.on('POST', '/documents', jsonResponse(413, { error_code: 'file_too_large', error_message: 'too big' }));
		await expect(new CloudService(t.deps).share('Contracts/NDA.pdf')).rejects.toMatchObject({ status: 413 });
		expect(t.store.stateOf('Contracts/NDA.pdf')).toBe('local');
	});
});
