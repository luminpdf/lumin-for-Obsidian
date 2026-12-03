import type { RequestUrlParam, RequestUrlResponse } from 'obsidian';
import { vi } from 'vitest';
import type { Credentials } from '../src/cloud/credentials';
import { LuminClient } from '../src/cloud/luminClient';
import { DEFAULT_SETTINGS, type LuminSettings } from '../src/settings';

export function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): RequestUrlResponse {
	const text = JSON.stringify(body);
	return {
		status,
		headers: { 'content-type': 'application/json', ...headers },
		arrayBuffer: new TextEncoder().encode(text).buffer as ArrayBuffer,
		json: body,
		text,
	} as RequestUrlResponse;
}

export function pdfResponse(bytes = '%PDF-1.7 signed'): RequestUrlResponse {
	const buf = new TextEncoder().encode(bytes).buffer as ArrayBuffer;
	return {
		status: 200,
		headers: { 'content-type': 'application/pdf' },
		arrayBuffer: buf,
		get json(): unknown {
			throw new Error('not json');
		},
		text: bytes,
	} as RequestUrlResponse;
}

/** Scripted HTTP: routes by "METHOD path-substring" and records every call. */
export class MockHttp {
	readonly calls: RequestUrlParam[] = [];
	private readonly routes: Array<{ match: (r: RequestUrlParam) => boolean; reply: () => RequestUrlResponse }> = [];

	on(method: string, urlPart: string, reply: RequestUrlResponse | (() => RequestUrlResponse)): this {
		this.routes.push({
			match: (r) => (r.method ?? 'GET') === method && r.url.includes(urlPart),
			reply: typeof reply === 'function' ? reply : () => reply,
		});
		return this;
	}

	readonly fn = vi.fn(async (req: RequestUrlParam): Promise<RequestUrlResponse> => {
		this.calls.push(req);
		const route = this.routes.find((r) => r.match(req));
		if (!route) throw new Error(`Unexpected request ${req.method} ${req.url}`);
		return route.reply();
	});
}

export class MemoryCredentials implements Credentials {
	constructor(public key: string | null = 'test-key') {}
	getApiKey(): string | null {
		return this.key;
	}
	setApiKey(key: string): void {
		this.key = key.trim();
	}
	clear(): void {
		this.key = null;
	}
}

export function makeClient(http: MockHttp, creds: Credentials = new MemoryCredentials()): LuminClient {
	return new LuminClient({
		apiKey: () => creds.getApiKey(),
		environment: () => 'sandbox',
		http: http.fn,
		sleep: async () => {},
	});
}

export function settings(overrides: Partial<LuminSettings> = {}): LuminSettings {
	return { ...DEFAULT_SETTINGS, workspace: { id: 'ws_1', name: 'Acme' }, ...overrides };
}

/** Requests that change something in Lumin (everything except GET). */
export function writeCalls(http: MockHttp): string[] {
	return http.calls.filter((c) => (c.method ?? 'GET') !== 'GET').map((c) => `${c.method} ${new URL(c.url).pathname}`);
}

export function spacesResponse(spaces: Array<{ id: string; name: string }>): RequestUrlResponse {
	return jsonResponse(200, {
		page: 1,
		limit: 50,
		total_count: spaces.length,
		data: spaces.map((s) => ({ space_id: s.id, name: s.name, role_of_user: 'member', total_members: 2 })),
	});
}

export function bodyText(req: RequestUrlParam): string {
	return typeof req.body === 'string' ? req.body : new TextDecoder().decode(req.body as ArrayBuffer);
}
