import { vi } from 'vitest';
import { type UploadPlan, UploadGate } from '../src/cloud/uploadGate';
import type { UploadDestination } from '../src/settings';
import { TrackingStore } from '../src/local/trackingStore';
import { FakeVault } from './fakeVault';
import { MemoryCredentials, MockHttp, makeClient, settings, spacesResponse } from './helpers';

export function setup(opts: { confirm?: boolean | UploadDestination; connected?: boolean; confirmShareUploads?: boolean } = {}) {
	const vault = new FakeVault();
	vault.addPdf('Contracts/NDA.pdf', 10);
	const http = new MockHttp().on('GET', '/workspaces/spaces', spacesResponse([{ id: 'sp_1', name: 'Sales' }]));
	const creds = new MemoryCredentials(opts.connected === false ? null : 'test-key');
	const s = settings({ confirmShareUploads: opts.confirmShareUploads ?? true });
	const confirm = vi.fn(async (_plan: Readonly<UploadPlan>): Promise<boolean | UploadDestination> => opts.confirm ?? true);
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
		// The signature flow is switched off in the shipped plugin (D-28). These
		// tests keep covering the code, so they turn it on. See features.test.ts.
		signingEnabled: () => true,
	};
	return { vault, http, creds, s, confirm, store, save, deps };
}
