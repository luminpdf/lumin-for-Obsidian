import { vi } from 'vitest';
import { UploadGate } from '../src/cloud/uploadGate';
import { TrackingStore } from '../src/local/trackingStore';
import { FakeVault } from './fakeVault';
import { MemoryCredentials, MockHttp, makeClient, settings } from './helpers';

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
