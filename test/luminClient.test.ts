import { describe, expect, it } from 'vitest';
import { SECRET_ID, SecretStorageCredentials } from '../src/cloud/credentials';
import { GateError, LuminApiError, NetworkError, NotConnectedError, describeError } from '../src/cloud/errors';
import { issueTicket } from '../src/cloud/gateTicket';
import { BASE_URLS } from '../src/cloud/luminClient';
import { buildMultipart, flattenFields } from '../src/cloud/multipart';
import type { UploadDestination } from '../src/settings';
import { MemoryCredentials, MockHttp, bodyText, jsonResponse, makeClient, pdfResponse } from './helpers';

const pdf = (n = 10): ArrayBuffer => new Uint8Array(n).fill(1).buffer as ArrayBuffer;

const ticketFor = (
	kind: 'share' | 'sign',
	size: number,
	recipients: string[] = [],
	includesWorkspaceUpload = kind === 'share',
	destination: UploadDestination = { type: 'workspace' },
) =>
	issueTicket({
		kind,
		filePath: 'a/NDA.pdf',
		fileName: 'NDA.pdf',
		size,
		workspaceId: 'ws_1',
		recipients,
		includesWorkspaceUpload,
		destination: includesWorkspaceUpload ? destination : null,
	});

describe('LuminClient transport', () => {
	it('sends the key in X-API-Key to the configured base URL', async () => {
		const http = new MockHttp().on('GET', '/user/info', jsonResponse(200, { id: 'u1', name: 'A', email: 'a@example.com' }));
		await makeClient(http).getUserInfo();
		expect(http.calls[0]!.url).toBe(`${BASE_URLS.sandbox}/user/info`);
		expect(http.calls[0]!.headers?.['X-API-Key']).toBe('test-key');
		expect(http.calls[0]!.headers?.Authorization).toBeUndefined();
		expect(http.calls[0]!.throw).toBe(false);
	});

	it('makes no request at all when not connected', async () => {
		const http = new MockHttp();
		const client = makeClient(http, new MemoryCredentials(null));
		expect(client.isConnected()).toBe(false);
		await expect(client.getWorkspaceInfo()).rejects.toBeInstanceOf(NotConnectedError);
		await expect(client.getSignatureRequest('x')).rejects.toBeInstanceOf(NotConnectedError);
		expect(http.fn).not.toHaveBeenCalled();
	});

	it('maps API errors and keeps error_code', async () => {
		const http = new MockHttp().on(
			'GET',
			'/user/info',
			jsonResponse(401, { status_code: 401, error_code: 'invalid_credentials', error_message: 'The provided API key is invalid or not found.' }),
		);
		const err = await makeClient(http).getUserInfo().catch((e: unknown) => e);
		expect(err).toBeInstanceOf(LuminApiError);
		expect((err as LuminApiError).code).toBe('invalid_credentials');
		expect(describeError(err)).toMatch(/rejected your API key/);
	});

	it('retries 429 then succeeds, honouring Retry-After', async () => {
		let n = 0;
		const waits: number[] = [];
		const http = new MockHttp().on('GET', '/workspaces/info', () =>
			n++ === 0 ? jsonResponse(429, { error_code: 'rate_limited' }, { 'Retry-After': '3' }) : jsonResponse(200, { id: 'ws_1', name: 'Acme' }),
		);
		const client = makeClient(http);
		(client as unknown as { sleep: (ms: number) => Promise<void> }).sleep = async (ms) => void waits.push(ms);
		const ws = await client.getWorkspaceInfo();
		expect(ws.name).toBe('Acme');
		expect(waits).toEqual([3000]);
	});

	it('gives up after repeated 429s', async () => {
		const http = new MockHttp().on('GET', '/workspaces/info', jsonResponse(429, {}));
		await expect(makeClient(http).getWorkspaceInfo()).rejects.toMatchObject({ status: 429 });
		expect(http.calls).toHaveLength(3);
	});

	it('wraps transport failures as NetworkError', async () => {
		const http = new MockHttp().on('GET', '/user/info', () => {
			throw new Error('offline');
		});
		await expect(makeClient(http).getUserInfo()).rejects.toBeInstanceOf(NetworkError);
	});

	it('testKey uses the candidate key, not the stored one', async () => {
		const http = new MockHttp()
			.on('GET', '/user/info', jsonResponse(200, { id: 'u', name: 'n', email: 'e@example.com' }))
			.on('GET', '/workspaces/info', jsonResponse(200, { id: 'ws_9', name: 'Nine' }));
		const ws = await makeClient(http, new MemoryCredentials(null)).testKey('candidate');
		expect(ws.id).toBe('ws_9');
		expect(http.calls.every((c) => c.headers?.['X-API-Key'] === 'candidate')).toBe(true);
	});
});

describe('LuminClient uploads require a gate ticket', () => {
	it('rejects a forged ticket without sending anything', async () => {
		const http = new MockHttp();
		const forged = { approved: { kind: 'share', fileName: 'NDA.pdf', size: 10 } } as never;
		await expect(makeClient(http).uploadDocument(forged, { fileName: 'NDA.pdf', bytes: pdf() })).rejects.toBeInstanceOf(GateError);
		expect(http.fn).not.toHaveBeenCalled();
	});

	it('uploads once per ticket', async () => {
		const http = new MockHttp().on('POST', '/documents', jsonResponse(201, { id: 'doc_1', name: 'NDA.pdf', preview_url: 'https://app.luminpdf.com/viewer/doc_1', size: 10 }));
		const client = makeClient(http);
		const t = ticketFor('share', 10);
		const doc = await client.uploadDocument(t, { fileName: 'NDA.pdf', bytes: pdf() });
		expect(doc.id).toBe('doc_1');
		await expect(client.uploadDocument(t, { fileName: 'NDA.pdf', bytes: pdf() })).rejects.toBeInstanceOf(GateError);
		expect(http.calls).toHaveLength(1);
	});

	it('rejects a ticket issued for a different file', async () => {
		const http = new MockHttp();
		await expect(
			makeClient(http).uploadDocument(ticketFor('share', 99), { fileName: 'NDA.pdf', bytes: pdf(10) }),
		).rejects.toBeInstanceOf(GateError);
		expect(http.fn).not.toHaveBeenCalled();
	});

	it('posts multipart with bracket-notation fields to /documents', async () => {
		const http = new MockHttp().on('POST', '/documents', jsonResponse(201, { id: 'doc_1', preview_url: 'https://x', size: 10, name: 'NDA.pdf' }));
		await makeClient(http).uploadDocument(ticketFor('share', 10, [], true, { type: 'personal' }), { fileName: 'NDA.pdf', bytes: pdf() });
		const req = http.calls[0]!;
		expect(req.contentType).toMatch(/^multipart\/form-data; boundary=/);
		const body = bodyText(req);
		expect(body).toContain('name="method"\r\n\r\nfile-upload');
		expect(body).toContain('name="document_name"\r\n\r\nNDA.pdf');
		expect(body).toContain('name="location[type]"\r\n\r\npersonal');
		expect(body).toContain('name="document_data[file]"; filename="NDA.pdf"');
	});

	it('a sign ticket refuses different recipients', async () => {
		const http = new MockHttp();
		const t = ticketFor('sign', 10, ['signer1@example.com']);
		await expect(
			makeClient(http).sendSignatureRequest(t, {
				fileName: 'NDA.pdf',
				bytes: pdf(),
				title: 'NDA',
				signers: [{ name: 'Other', email: 'other@example.com', order: 1 }],
				expiresAt: new Date('2027-01-01'),
				signingType: 'SAME_TIME',
			}),
		).rejects.toBeInstanceOf(GateError);
		expect(http.fn).not.toHaveBeenCalled();
	});

	it('sends a signature request as multipart', async () => {
		const http = new MockHttp().on(
			'POST',
			'/signature_request/send',
			jsonResponse(201, { signature_request: { signature_request_id: 'sr_1', created_at: '1', status: 'WAITING_FOR_PROCESSING' } }),
		);
		const t = ticketFor('sign', 10, ['signer1@example.com', 'signer2@example.com']);
		const sr = await makeClient(http).sendSignatureRequest(t, {
			fileName: 'NDA.pdf',
			bytes: pdf(),
			title: 'NDA',
			signers: [
				{ name: 'One', email: 'Signer1@example.com', order: 1 },
				{ name: 'Two', email: 'signer2@example.com', order: 2 },
			],
			expiresAt: new Date(1927510980000),
			signingType: 'ORDER',
			emailHeading: 'Please sign',
		});
		expect(sr.signature_request_id).toBe('sr_1');
		const body = bodyText(http.calls[0]!);
		expect(body).toContain('name="expires_at"\r\n\r\n1927510980000');
		expect(body).toContain('name="signing_type"\r\n\r\nORDER');
		expect(body).toContain('name="signers[1][email_address]"\r\n\r\nsigner2@example.com');
		expect(body).toContain('name="signers[1][group]"\r\n\r\n2');
		expect(body).toContain('name="custom_email[title]"\r\n\r\nPlease sign');
		expect(body).toContain('name="file"; filename="NDA.pdf"');
	});
});

describe('LuminClient signature requests', () => {
	it('gets and cancels a request', async () => {
		const http = new MockHttp()
			.on('GET', '/signature_request/sr%2F1', jsonResponse(200, { signature_request: { signature_request_id: 'sr/1', status: 'NEED_TO_SIGN' } }))
			.on('PUT', '/signature_request/cancel/sr%2F1', jsonResponse(200, { signature_request_id: 'sr/1', status: 'CANCELLED' }));
		const client = makeClient(http);
		expect((await client.getSignatureRequest('sr/1')).status).toBe('NEED_TO_SIGN');
		expect((await client.cancelSignatureRequest('sr/1')).status).toBe('CANCELLED');
	});

	it('downloads a PDF returned directly', async () => {
		const http = new MockHttp().on('GET', '/signature_request/sr_1/file?type=agreement', pdfResponse());
		const buf = await makeClient(http).downloadSignedFile('sr_1');
		expect(new TextDecoder().decode(buf)).toContain('%PDF');
	});

	it('follows signed_url without sending the API key', async () => {
		const http = new MockHttp()
			.on('GET', '/signature_request/sr_1/file', jsonResponse(200, { signed_url: 'https://files.luminpdf.com/d/x.pdf?sig=1', expires_at: 1 }))
			.on('GET', 'files.luminpdf.com', pdfResponse());
		await makeClient(http).downloadSignedFile('sr_1');
		expect(http.calls[1]!.headers?.['X-API-Key']).toBeUndefined();
	});

	it('refuses non-https download links and non-PDF content', async () => {
		const http1 = new MockHttp().on('GET', '/file', jsonResponse(200, { signed_url: 'http://insecure/x.pdf' }));
		await expect(makeClient(http1).downloadSignedFile('sr_1')).rejects.toBeInstanceOf(LuminApiError);
		const http2 = new MockHttp()
			.on('GET', '/signature_request/sr_1/file', jsonResponse(200, { signed_url: 'https://files.luminpdf.com/x' }))
			.on('GET', 'files.luminpdf.com', jsonResponse(200, { not: 'pdf' }));
		await expect(makeClient(http2).downloadSignedFile('sr_1')).rejects.toMatchObject({ code: 'not_a_pdf' });
	});
});

describe('multipart', () => {
	it('flattens nested values and skips empty ones', () => {
		expect(flattenFields({ a: 1, b: { c: 'x', d: null }, e: [{ f: true }], g: undefined })).toEqual([
			['a', '1'],
			['b[c]', 'x'],
			['e[0][f]', 'true'],
		]);
	});

	it('builds a well-formed body', () => {
		const { body, contentType } = buildMultipart([['k', 'v']], [{ name: 'file', fileName: 'a"b.pdf', contentType: 'application/pdf', data: new Uint8Array([1, 2]).buffer as ArrayBuffer }], 'XX');
		expect(contentType).toBe('multipart/form-data; boundary=XX');
		const text = new TextDecoder().decode(body);
		expect(text.startsWith('--XX\r\nContent-Disposition: form-data; name="k"\r\n\r\nv\r\n')).toBe(true);
		expect(text).toContain('filename="a%22b.pdf"');
		expect(text.endsWith('--XX--\r\n')).toBe(true);
	});
});

describe('SecretStorageCredentials', () => {
	it('stores under the plugin secret ID and clears to empty', () => {
		const store = new Map<string, string>();
		const creds = new SecretStorageCredentials({
			setSecret: (id, v) => void store.set(id, v),
			getSecret: (id) => store.get(id) ?? null,
		});
		expect(creds.getApiKey()).toBeNull();
		creds.setApiKey('  abc  ');
		expect(store.get(SECRET_ID)).toBe('abc');
		expect(creds.getApiKey()).toBe('abc');
		creds.clear();
		expect(store.get(SECRET_ID)).toBe('');
		expect(creds.getApiKey()).toBeNull();
		expect(() => creds.setApiKey(' ')).toThrow();
	});
});
