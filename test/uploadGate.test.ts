import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { FileTooLargeError, GateError } from '../src/cloud/errors';
import { type UploadPlan, UploadGate } from '../src/cloud/uploadGate';

const plan = (over: Partial<UploadPlan> = {}): UploadPlan => ({
	kind: 'share',
	filePath: 'a/NDA.pdf',
	fileName: 'NDA.pdf',
	size: 10,
	workspace: { id: 'ws_1', name: 'Acme' },
	destination: { type: 'workspace' },
	destinationChoices: [],
	uploadToWorkspace: true,
	recipients: [],
	...over,
});

const signer = { name: 'Signer', email: 'signer@example.com', order: 1 };

describe('UploadGate', () => {
	it('asks before sharing by default and returns null on cancel', async () => {
		const confirm = vi.fn(async () => false);
		const gate = new UploadGate(confirm, () => ({ confirmShareUploads: true }));
		expect(await gate.approve(plan())).toBeNull();
		expect(confirm).toHaveBeenCalledOnce();
	});

	it('lets the user skip confirmation for share only', async () => {
		const confirm = vi.fn(async () => true);
		const gate = new UploadGate(confirm, () => ({ confirmShareUploads: false }));
		expect(await gate.approve(plan())).not.toBeNull();
		expect(confirm).not.toHaveBeenCalled();
	});

	it('always asks before sending for signature, even with share confirmation off', async () => {
		const confirm = vi.fn(async () => false);
		const gate = new UploadGate(confirm, () => ({ confirmShareUploads: false }));
		expect(await gate.approve(plan({ kind: 'sign', recipients: [signer] }))).toBeNull();
		expect(confirm).toHaveBeenCalledOnce();
	});

	it('shows recipients and the workspace upload in a single confirmation', async () => {
		const confirm = vi.fn(async () => true);
		const gate = new UploadGate(confirm, () => ({ confirmShareUploads: true }));
		await gate.approve(plan({ kind: 'sign', recipients: [signer], uploadToWorkspace: true }));
		expect(confirm).toHaveBeenCalledOnce();
		const shown = confirm.mock.calls[0]![0] as UploadPlan;
		expect(shown.recipients).toEqual([signer]);
		expect(shown.uploadToWorkspace).toBe(true);
		expect(shown.workspace.name).toBe('Acme');
	});

	it('rejects invalid plans before asking', async () => {
		const confirm = vi.fn(async () => true);
		const gate = new UploadGate(confirm, () => ({ confirmShareUploads: true }));
		await expect(gate.approve(plan({ kind: 'sign', recipients: [] }))).rejects.toBeInstanceOf(GateError);
		await expect(gate.approve(plan({ size: 300 * 1024 * 1024 }))).rejects.toBeInstanceOf(FileTooLargeError);
		await expect(gate.approve(plan({ recipients: [signer] }))).rejects.toBeInstanceOf(GateError);
		expect(confirm).not.toHaveBeenCalled();
	});
});

describe('every upload path goes through the gate (static)', () => {
	const ROOT = resolve(__dirname, '..');
	const walk = (dir: string): string[] =>
		readdirSync(dir).flatMap((n) => {
			const p = join(dir, n);
			return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : [];
		});
	const files = walk(join(ROOT, 'src')).map((p) => ({ path: relative(ROOT, p).split('\\').join('/'), code: readFileSync(p, 'utf8') }));

	it('only uploadGate.ts issues tickets', () => {
		const issuers = files.filter((f) => /\bissueTicket\b/.test(f.code)).map((f) => f.path).sort();
		expect(issuers).toEqual(['src/cloud/gateTicket.ts', 'src/cloud/uploadGate.ts']);
	});

	it('upload methods take a ticket as their first argument', () => {
		const client = files.find((f) => f.path === 'src/cloud/luminClient.ts')!.code;
		expect(client).toMatch(/async uploadDocument\(\s*ticket: GateTicket/);
		expect(client).toMatch(/async sendSignatureRequest\(ticket: GateTicket/);
		// Both consume the ticket before building the request.
		for (const m of ['uploadDocument', 'sendSignatureRequest']) {
			const body = client.slice(client.indexOf(`async ${m}(`));
			expect(body.indexOf('consumeTicket(')).toBeLessThan(body.indexOf('this.call('));
		}
	});

	it('no other code posts to upload endpoints', () => {
		const offenders = files
			.filter((f) => f.path !== 'src/cloud/luminClient.ts')
			.filter((f) => /['"`]\/(documents|signature_request\/send)/.test(f.code))
			.map((f) => f.path);
		expect(offenders).toEqual([]);
	});

	it('callers of upload methods obtain a ticket from gate.approve', () => {
		const callers = files.filter((f) => /\.(uploadDocument|sendSignatureRequest)\(/.test(f.code));
		expect(callers.length).toBeGreaterThan(0);
		for (const f of callers) expect(f.code, f.path).toMatch(/gate\.approve\(/);
	});
});
