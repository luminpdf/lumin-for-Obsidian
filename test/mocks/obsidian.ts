/**
 * Minimal stand-in for the `obsidian` module so modules can be unit-tested in
 * Node. Only what the tested code touches is implemented.
 */
import { vi } from 'vitest';

export interface RequestUrlParam {
	url: string;
	method?: string;
	contentType?: string;
	body?: string | ArrayBuffer;
	headers?: Record<string, string>;
	throw?: boolean;
}

export interface RequestUrlResponse {
	status: number;
	headers: Record<string, string>;
	arrayBuffer: ArrayBuffer;
	json: unknown;
	text: string;
}

export const requestUrl = vi.fn(async (_req: RequestUrlParam | string): Promise<RequestUrlResponse> => {
	throw new Error('requestUrl called without a mock response');
});

export class Notice {
	static messages: string[] = [];
	constructor(message: string | DocumentFragment) {
		Notice.messages.push(String(message));
	}
	setMessage(message: string): this {
		Notice.messages.push(message);
		return this;
	}
	hide(): void {}
}

export class TAbstractFile {
	path = '';
}
export class TFile extends TAbstractFile {
	extension = '';
}
export class TFolder extends TAbstractFile {}

export function normalizePath(p: string): string {
	return p.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/|\/$/g, '');
}
