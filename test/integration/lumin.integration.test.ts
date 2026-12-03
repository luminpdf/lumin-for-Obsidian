/**
 * Integration test against the real Lumin API.
 *
 * Skipped unless LUMIN_API_KEY is set (in the environment or in a gitignored
 * `.env.local` at the repo root). LUMIN_ENV=sandbox|production (default production).
 *
 * The signature tests also need LUMIN_TEST_SIGNING=1. Lumin's signature API is
 * on a paid quota and the feature is switched off in the plugin (D-28), so they
 * don't run by default.
 *
 * What it does in the key's workspace:
 *   - uploads small generated PDFs (named "Lumin Obsidian integration test ...")
 *   - creates signature requests to @example.com addresses only (undeliverable)
 *   - cancels every request it created
 * It never prints the API key or signer emails.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { RequestUrlParam, RequestUrlResponse } from 'obsidian';
import { afterAll, describe, expect, it } from 'vitest';
import { CloudService } from '../../src/cloud/cloudService';
import { LuminApiError } from '../../src/cloud/errors';
import { LuminClient } from '../../src/cloud/luminClient';
import { UploadGate } from '../../src/cloud/uploadGate';
import { TrackingStore } from '../../src/local/trackingStore';
import type { ValidatedForm } from '../../src/shared/signatureForm';
import type { TrackingRecord } from '../../src/shared/types';
import { DEFAULT_SETTINGS, type LuminSettings } from '../../src/settings';
import { FakeVault } from '../fakeVault';
import { MemoryCredentials } from '../helpers';

function loadEnv(): Record<string, string> {
	const out: Record<string, string> = {};
	const file = resolve(__dirname, '../../.env.local');
	if (existsSync(file)) {
		for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
			const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
			if (m) out[m[1]!] = m[2]!.replace(/^['"]|['"]$/g, '');
		}
	}
	return { ...out, ...(process.env as Record<string, string>) };
}

const env = loadEnv();
const KEY = env.LUMIN_API_KEY ?? '';
const ENVIRONMENT = env.LUMIN_ENV === 'sandbox' ? 'sandbox' : 'production';
const SIGNING = env.LUMIN_TEST_SIGNING === '1';

/** Real HTTP with the same shape as Obsidian's requestUrl (throw: false). */
async function realHttp(req: RequestUrlParam): Promise<RequestUrlResponse> {
	const headers: Record<string, string> = { ...(req.headers ?? {}) };
	if (req.contentType) headers['Content-Type'] = req.contentType;
	const res = await fetch(req.url, { method: req.method ?? 'GET', headers, body: req.body as BodyInit | undefined });
	const buf = await res.arrayBuffer();
	const text = new TextDecoder().decode(buf);
	const h: Record<string, string> = {};
	res.headers.forEach((v, k) => (h[k] = v));
	return {
		status: res.status,
		headers: h,
		arrayBuffer: buf,
		text,
		get json(): unknown {
			return JSON.parse(text) as unknown;
		},
	} as RequestUrlResponse;
}

/** A minimal, valid one-page PDF with a correct xref table. */
function makePdf(label: string): ArrayBuffer {
	const objs = [
		'<< /Type /Catalog /Pages 2 0 R >>',
		'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
		'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
		'',
		'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
	];
	const stream = `BT /F1 18 Tf 72 720 Td (${label.replace(/[()\\]/g, '')}) Tj ET`;
	objs[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
	let pdf = '%PDF-1.4\n';
	const offsets: number[] = [];
	objs.forEach((o, i) => {
		offsets.push(pdf.length);
		pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
	});
	const xref = pdf.length;
	pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
	for (const off of offsets) pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
	pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
	return new TextEncoder().encode(pdf).buffer as ArrayBuffer;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Logs method, path and status of every error response (never headers or bodies with PII). */
async function loggingHttp(req: RequestUrlParam): Promise<RequestUrlResponse> {
	const res = await realHttp(req);
	if (res.status >= 400) {
		const path = new URL(req.url).pathname;
		let code = '';
		try {
			const j = JSON.parse(res.text) as { error_code?: string; error_message?: string };
			code = `${j.error_code ?? ''} ${j.error_message ?? ''}`.trim();
		} catch {
			code = '(non-JSON body)';
		}
		console.info(`HTTP ${req.method ?? 'GET'} ${path} -> ${res.status} ${code}`);
	}
	return res;
}
const stamp = new Date().toISOString().replace(/[:.]/g, '-');

describe.skipIf(!KEY)(`Lumin API integration (${ENVIRONMENT})`, { timeout: 120_000 }, () => {
	const vault = new FakeVault();
	const creds = new MemoryCredentials(null);
	const settings: LuminSettings = { ...DEFAULT_SETTINGS, environment: ENVIRONMENT };
	const client = new LuminClient({ apiKey: () => creds.getApiKey(), environment: () => ENVIRONMENT, http: loggingHttp, sleep });
	const store = new TrackingStore(vault, () => 'Lumin');
	const confirmations: string[] = [];
	const svc = new CloudService({
		client,
		gate: new UploadGate(async (plan) => {
			confirmations.push(`${plan.kind}:${plan.uploadToWorkspace ? 'upload+' : ''}${plan.recipients.length}`);
			return true;
		}, () => ({ confirmShareUploads: true })),
		credentials: creds,
		store,
		vault,
		settings: () => settings,
		saveSettings: async () => {},
		signingEnabled: () => SIGNING,
	});
	const toCancel: TrackingRecord[] = [];

	const sharedPath = `Test/Lumin Obsidian integration test ${stamp} shared.pdf`;
	const localPath = `Test/Lumin Obsidian integration test ${stamp} local.pdf`;
	const addPdf = (path: string) => {
		const data = makePdf(path.split('/').pop()!);
		vault.files.set(path, { kind: 'binary', data, size: data.byteLength });
	};

	const form = (signers: ValidatedForm['signers'], ordered: boolean): ValidatedForm => ({
		title: `Lumin Obsidian integration test ${stamp}`,
		signers,
		expiresAt: new Date(Date.now() + 3 * 24 * 3600 * 1000),
		signingType: ordered ? 'ORDER' : 'SAME_TIME',
		emailHeading: 'Integration test, please ignore',
	});

	async function waitProcessed(r: TrackingRecord): Promise<TrackingRecord> {
		let cur = r;
		for (let i = 0; i < 15; i++) {
			cur = await svc.refresh(cur);
			if (cur.apiStatus !== 'WAITING_FOR_PROCESSING') return cur;
			await sleep(2000);
		}
		return cur;
	}

	afterAll(async () => {
		for (const r of toCancel) {
			const cur = store.forNote(r.notePath);
			if (cur?.status === 'signing') await svc.cancel(cur).catch(() => undefined);
		}
	});

	it('rejects a wrong key with 401 invalid_credentials', async () => {
		const err = await client.getUserInfo('definitely-not-a-key').catch((e: unknown) => e);
		expect(err).toBeInstanceOf(LuminApiError);
		expect((err as LuminApiError).status).toBe(401);
		console.info('wrong key ->', (err as LuminApiError).code);
	});

	it('connects with the key and caches the workspace', async () => {
		const ws = await svc.connect(KEY);
		expect(ws.id).toBeTruthy();
		const info = await client.getWorkspaceInfo();
		console.info('workspace role:', info.user_role ?? '(none)');
		expect(svc.isConnected()).toBe(true);
	});

	it('shares a PDF to the workspace (multipart POST /documents)', async () => {
		addPdf(sharedPath);
		const r = await svc.share(sharedPath);
		expect(r?.status).toBe('shared');
		expect(r?.documentId).toBeTruthy();
		expect(r?.url).toMatch(/^https:\/\//);
		console.info('document id:', r?.documentId, 'url host:', new URL(r!.url!).host);
	});

	it.skipIf(!SIGNING)('sends a Shared document for signature in order (signers[i][group])', async () => {
		const r = await svc.sendForSignature(
			sharedPath,
			form(
				[
					{ name: 'Integration Signer One', email: 'lumin-obsidian-test-1@example.com', order: 1 },
					{ name: 'Integration Signer Two', email: 'lumin-obsidian-test-2@example.com', order: 2 },
				],
				true,
			),
		);
		expect(r?.signatureRequestId).toBeTruthy();
		toCancel.push(r!);
		const processed = await waitProcessed(r!);
		console.info('send(order) api status after processing:', processed.apiStatus, '->', processed.status);
		expect(processed.status).toBe('signing');

		const raw = await client.getSignatureRequest(processed.signatureRequestId!);
		console.info(
			'signing_type:',
			(raw as { signing_type?: string }).signing_type,
			'signer groups:',
			JSON.stringify(raw.signers?.map((s) => ({ group: s.group, status: s.status }))),
			'details_url host:',
			raw.details_url ? new URL(raw.details_url).host : '(none)',
		);
		expect(raw.signers?.map((s) => Number(s.group))).toEqual([1, 2]);
	});

	it.skipIf(!SIGNING)('downloads the agreement file of a pending request (download path works)', async () => {
		const r = store.forSource(sharedPath)!;
		const buf = await client.downloadSignedFile(r.signatureRequestId!);
		expect(new TextDecoder().decode(buf.slice(0, 4))).toBe('%PDF');
		console.info('agreement bytes:', buf.byteLength);
	});

	it.skipIf(!SIGNING)('cancels the request', async () => {
		const r = store.forSource(sharedPath)!;
		const c = await svc.cancel(r);
		expect(c.status).toBe('canceled');
		const again = await svc.refresh({ ...c, status: 'signing' });
		console.info('after cancel api status:', again.apiStatus);
		expect(again.status).toBe('canceled');
	});

	it.skipIf(!SIGNING)('sends a Local document: upload then send, one confirmation', async () => {
		addPdf(localPath);
		const before = confirmations.length;
		const r = await svc.sendForSignature(
			localPath,
			form([{ name: 'Integration Signer', email: 'lumin-obsidian-test-3@example.com', order: 1 }], false),
		);
		expect(confirmations.length - before).toBe(1);
		expect(confirmations.at(-1)).toBe('sign:upload+1');
		expect(r?.documentId).toBeTruthy();
		expect(r?.signatureRequestId).toBeTruthy();
		toCancel.push(r!);
		const processed = await waitProcessed(r!);
		console.info('send(local) api status:', processed.apiStatus);
		expect(processed.status).toBe('signing');
		const c = await svc.cancel(processed);
		expect(c.status).toBe('canceled');
	});

	it('disconnect removes the key', async () => {
		await svc.disconnect();
		expect(creds.getApiKey()).toBeNull();
		expect(settings.workspace).toBeNull();
	});
});
