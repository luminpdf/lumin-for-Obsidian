import { type RequestUrlParam, type RequestUrlResponse, requestUrl } from 'obsidian';
import type { ApiEnvironment, CachedSpace } from '../settings';
import { FileTooLargeError, LuminApiError, NetworkError, NotConnectedError } from './errors';
import { type GateTicket, approvedDestination, consumeTicket } from './gateTicket';
import { type FilePart, buildMultipart, flattenFields } from './multipart';

/**
 * The plugin's only HTTP client. Every network request goes through `call()`,
 * which uses Obsidian's `requestUrl`. Upload methods require an UploadGate ticket.
 */

export const BASE_URLS: Record<ApiEnvironment, string> = {
	production: 'https://api.luminpdf.com/v1',
	sandbox: 'https://api-sandbox.luminpdf.com/v1',
};

/** Hard client-side cap (Lumin's paid-plan limit). The free-plan limit (20 MB) is enforced server-side. */
export const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;

export type Http = (req: RequestUrlParam) => Promise<RequestUrlResponse>;

export interface ClientConfig {
	apiKey: () => string | null;
	environment: () => ApiEnvironment;
	http?: Http;
	sleep?: (ms: number) => Promise<void>;
}

export interface UserInfo {
	id: string;
	name: string;
	email: string;
}

export interface WorkspaceInfo {
	id: string;
	name: string;
	user_role?: string;
}

/** Spaces are fetched 50 at a time; stop after this many pages. */
const MAX_SPACE_PAGES = 20;

export interface DocumentSummary {
	id: string;
	name: string;
	preview_url: string;
	size: number;
	location?: { type?: string; workspace_id?: string };
}

export interface SignerInput {
	name: string;
	email: string;
	/** 1-based signing order; used when signingType is ORDER. */
	order: number;
}

export interface SendRequestInput {
	fileName: string;
	bytes: ArrayBuffer;
	title: string;
	signers: SignerInput[];
	expiresAt: Date;
	signingType: 'SAME_TIME' | 'ORDER';
	/** Mapped to custom_email.title (docs/DECISIONS.md D-07). */
	emailHeading?: string;
}

export interface SignatureRequestInfo {
	signature_request_id: string;
	title?: string;
	status: string;
	details_url?: string;
	expires_at?: string | number;
	created_at?: string | number;
	reason?: string;
	signers?: Array<{ status?: string; group?: number; is_approved?: boolean }>;
}

interface CallOptions {
	query?: Record<string, string>;
	json?: unknown;
	multipart?: { body: ArrayBuffer; contentType: string };
	accept?: string;
	apiKeyOverride?: string;
}

const MAX_RETRIES = 2;
const RETRY_BASE_MS = 1000;

export class LuminClient {
	private readonly http: Http;
	private readonly sleep: (ms: number) => Promise<void>;

	constructor(private readonly cfg: ClientConfig) {
		this.http = cfg.http ?? ((req) => requestUrl(req));
		this.sleep = cfg.sleep ?? ((ms) => new Promise((r) => window.setTimeout(r, ms)));
	}

	isConnected(): boolean {
		return this.cfg.apiKey() !== null;
	}

	baseUrl(): string {
		return BASE_URLS[this.cfg.environment()];
	}

	// ---- account -------------------------------------------------------------

	async getUserInfo(apiKeyOverride?: string): Promise<UserInfo> {
		const res = await this.call('GET', '/user/info', { apiKeyOverride });
		const j = parseJson(res) as { user?: UserInfo } & Partial<UserInfo>;
		return j.user ?? (j as UserInfo);
	}

	async getWorkspaceInfo(apiKeyOverride?: string): Promise<WorkspaceInfo> {
		const res = await this.call('GET', '/workspaces/info', { apiKeyOverride });
		const j = parseJson(res) as { workspace?: WorkspaceInfo } & Partial<WorkspaceInfo>;
		return j.workspace ?? (j as WorkspaceInfo);
	}

	/** Checks a candidate key before it is saved. Returns the workspace it belongs to. */
	async testKey(apiKey: string): Promise<WorkspaceInfo> {
		await this.getUserInfo(apiKey);
		return this.getWorkspaceInfo(apiKey);
	}

	/** Lists the Spaces in the workspace (`GET /workspaces/spaces`), following pages. */
	async listSpaces(): Promise<CachedSpace[]> {
		const out: CachedSpace[] = [];
		for (let page = 1; page <= MAX_SPACE_PAGES; page++) {
			const res = await this.call('GET', '/workspaces/spaces', { query: { page: String(page), limit: '50' } });
			const j = parseJson(res) as { data?: Array<{ space_id?: unknown; name?: unknown }>; total_count?: unknown };
			const data = Array.isArray(j.data) ? j.data : [];
			for (const sp of data) {
				if (typeof sp.space_id === 'string' && sp.space_id !== '') {
					out.push({ id: sp.space_id, name: typeof sp.name === 'string' && sp.name !== '' ? sp.name : 'Untitled space' });
				}
			}
			const total = typeof j.total_count === 'number' ? j.total_count : out.length;
			if (data.length < 50 || out.length >= total) break;
		}
		return out;
	}

	// ---- uploads (gated) -----------------------------------------------------

	async uploadDocument(
		ticket: GateTicket,
		input: { fileName: string; bytes: ArrayBuffer },
	): Promise<DocumentSummary> {
		assertSize(input.bytes.byteLength);
		consumeTicket(ticket, 'upload', { fileName: input.fileName, size: input.bytes.byteLength });
		// The destination comes from the ticket, so it is always the one the user confirmed.
		const dest = approvedDestination(ticket);
		const fields = flattenFields({
			method: 'file-upload',
			document_name: input.fileName,
			location: { type: dest.type, space_id: dest.type === 'space' ? dest.space?.id : undefined },
		});
		const file: FilePart = {
			name: 'document_data[file]',
			fileName: input.fileName,
			contentType: 'application/pdf',
			data: input.bytes,
		};
		const res = await this.call('POST', '/documents', { multipart: buildMultipart(fields, [file]) });
		const j = parseJson(res) as { document?: DocumentSummary } & Partial<DocumentSummary>;
		return j.document ?? (j as DocumentSummary);
	}

	async sendSignatureRequest(ticket: GateTicket, input: SendRequestInput): Promise<SignatureRequestInfo> {
		assertSize(input.bytes.byteLength);
		consumeTicket(ticket, 'sign', {
			fileName: input.fileName,
			size: input.bytes.byteLength,
			recipients: input.signers.map((s) => s.email),
		});
		const ordered = input.signingType === 'ORDER';
		const fields = flattenFields({
			title: input.title,
			expires_at: input.expiresAt.getTime(),
			signing_type: input.signingType,
			signers: input.signers.map((s) => ({
				email_address: s.email,
				name: s.name,
				group: ordered ? s.order : undefined,
			})),
			custom_email: input.emailHeading ? { title: input.emailHeading, subject_name: input.title } : undefined,
		});
		const file: FilePart = { name: 'file', fileName: input.fileName, contentType: 'application/pdf', data: input.bytes };
		const res = await this.call('POST', '/signature_request/send', { multipart: buildMultipart(fields, [file]) });
		const j = parseJson(res) as { signature_request?: SignatureRequestInfo };
		if (!j.signature_request?.signature_request_id) {
			throw new LuminApiError(res.status, 'unexpected_response', 'Lumin did not return a signature request ID.');
		}
		return j.signature_request;
	}

	// ---- signature requests --------------------------------------------------

	async getSignatureRequest(id: string): Promise<SignatureRequestInfo> {
		const res = await this.call('GET', `/signature_request/${encodeURIComponent(id)}`);
		const j = parseJson(res) as { signature_request?: SignatureRequestInfo };
		if (!j.signature_request) throw new LuminApiError(res.status, 'unexpected_response', 'Missing signature_request.');
		return j.signature_request;
	}

	async cancelSignatureRequest(id: string): Promise<{ status: string }> {
		const res = await this.call('PUT', `/signature_request/cancel/${encodeURIComponent(id)}`);
		const j = parseJson(res) as { status?: string; signature_request?: { status?: string } };
		return { status: j.status ?? j.signature_request?.status ?? 'CANCELLED' };
	}

	/** Downloads the signed agreement PDF. The API key is never sent to the signed URL host. */
	async downloadSignedFile(id: string): Promise<ArrayBuffer> {
		const res = await this.call('GET', `/signature_request/${encodeURIComponent(id)}/file`, {
			query: { type: 'agreement' },
			accept: 'application/pdf, application/json',
		});
		if (isPdf(res)) return res.arrayBuffer;
		const j = parseJson(res) as { signed_url?: string };
		const url = j.signed_url;
		if (!url || !url.startsWith('https://')) {
			throw new LuminApiError(res.status, 'unexpected_response', 'Lumin did not return a secure download link.');
		}
		let file: RequestUrlResponse;
		try {
			file = await this.http({ url, method: 'GET', throw: false });
		} catch (e) {
			throw new NetworkError(e);
		}
		if (file.status >= 400) throw new LuminApiError(file.status, 'download_failed', 'Could not download the signed file.');
		if (!startsWithPdfMagic(file.arrayBuffer)) {
			throw new LuminApiError(file.status, 'not_a_pdf', 'The downloaded file is not a PDF.');
		}
		return file.arrayBuffer;
	}

	// ---- transport -----------------------------------------------------------

	private async call(method: string, path: string, opts: CallOptions = {}): Promise<RequestUrlResponse> {
		const key = opts.apiKeyOverride ?? this.cfg.apiKey();
		if (!key) throw new NotConnectedError();
		const qs = opts.query ? `?${new URLSearchParams(opts.query).toString()}` : '';
		const req: RequestUrlParam = {
			url: `${this.baseUrl()}${path}${qs}`,
			method,
			headers: { 'X-API-Key': key, Accept: opts.accept ?? 'application/json' },
			throw: false,
		};
		if (opts.multipart) {
			req.body = opts.multipart.body;
			req.contentType = opts.multipart.contentType;
		} else if (opts.json !== undefined) {
			req.body = JSON.stringify(opts.json);
			req.contentType = 'application/json';
		}

		for (let attempt = 0; ; attempt++) {
			let res: RequestUrlResponse;
			try {
				res = await this.http(req);
			} catch (e) {
				throw new NetworkError(e);
			}
			if (res.status < 400) return res;
			const err = toApiError(res);
			const retryable = res.status === 429 || res.status === 503;
			if (retryable && attempt < MAX_RETRIES) {
				const waitS = err.retryAfterSeconds;
				await this.sleep(waitS !== null ? Math.min(waitS, 30) * 1000 : RETRY_BASE_MS * 2 ** attempt);
				continue;
			}
			throw err;
		}
	}
}

function assertSize(size: number): void {
	if (size > MAX_UPLOAD_BYTES) throw new FileTooLargeError(size, MAX_UPLOAD_BYTES);
}

function header(res: RequestUrlResponse, name: string): string | undefined {
	const key = Object.keys(res.headers ?? {}).find((k) => k.toLowerCase() === name);
	return key ? res.headers[key] : undefined;
}

function isPdf(res: RequestUrlResponse): boolean {
	return (header(res, 'content-type') ?? '').includes('application/pdf');
}

function startsWithPdfMagic(buf: ArrayBuffer): boolean {
	const b = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
	return b.length === 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46; // %PDF
}

function parseJson(res: RequestUrlResponse): unknown {
	try {
		return res.json as unknown;
	} catch {
		throw new LuminApiError(res.status, 'invalid_json', 'Lumin returned an unreadable response.');
	}
}

function toApiError(res: RequestUrlResponse): LuminApiError {
	let code = `http_${res.status}`;
	let message = '';
	try {
		const j = res.json as { error_code?: unknown; error_message?: unknown } | null;
		if (j && typeof j.error_code === 'string') code = j.error_code;
		if (j && typeof j.error_message === 'string') message = j.error_message;
	} catch {
		// non-JSON error body
	}
	const ra = Number(header(res, 'retry-after'));
	return new LuminApiError(res.status, code, message, Number.isFinite(ra) && ra >= 0 ? ra : null);
}
