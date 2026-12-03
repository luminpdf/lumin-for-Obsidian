/** Errors raised by the cloud zone, with user-facing messages. */

export class NotConnectedError extends Error {
	constructor() {
		super('Not connected to Lumin.');
		this.name = 'NotConnectedError';
	}
}

export class NetworkError extends Error {
	constructor(readonly underlying: unknown) {
		super('Could not reach Lumin.');
		this.name = 'NetworkError';
	}
}

export class FileTooLargeError extends Error {
	constructor(
		readonly size: number,
		readonly limit: number,
	) {
		super('File is too large to upload.');
		this.name = 'FileTooLargeError';
	}
}

/** Raised when an upload is attempted without a valid, unused UploadGate ticket. */
export class GateError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'GateError';
	}
}

export class LuminApiError extends Error {
	constructor(
		readonly status: number,
		readonly code: string,
		readonly apiMessage: string,
		readonly retryAfterSeconds: number | null = null,
	) {
		super(`Lumin API error ${status} ${code}`);
		this.name = 'LuminApiError';
	}

	get isAuthError(): boolean {
		return this.status === 401;
	}
}

const MB = 1024 * 1024;

/** One-line message suitable for a Notice. Never includes the API key. */
export function describeError(e: unknown): string {
	if (e instanceof NotConnectedError) return 'Connect your Lumin account first (command: "Connect account").';
	if (e instanceof NetworkError) return 'Could not reach Lumin. Check your internet connection and try again.';
	if (e instanceof FileTooLargeError) {
		return `This file is ${(e.size / MB).toFixed(1)} MB, over the ${Math.round(e.limit / MB)} MB upload limit.`;
	}
	if (e instanceof GateError) return 'Upload blocked: it was not confirmed.';
	if (e instanceof LuminApiError) {
		if (e.status === 401) {
			return 'Lumin rejected your API key. It may have been revoked or expired. Run "Connect account" to enter a new key.';
		}
		if (e.status === 413 || /too.?large|size/i.test(e.code)) {
			return 'Lumin says the file is too large for your plan (20 MB on free plans, 200 MB on paid plans).';
		}
		if (e.status === 429) return 'Lumin is limiting requests right now. Try again in a minute.';
		if (e.status === 403) return `Your Lumin plan or role doesn't allow this: ${e.apiMessage || e.code}`;
		if (e.status === 404) return 'Lumin could not find this document or request. It may have been deleted.';
		if (e.status >= 500) return 'Lumin is having trouble right now. Try again later.';
		return `Lumin: ${e.apiMessage || e.code}`;
	}
	return e instanceof Error ? e.message : 'Something went wrong.';
}
