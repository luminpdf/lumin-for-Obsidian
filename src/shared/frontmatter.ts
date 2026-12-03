import type { TrackedState, TrackingRecord, UploadSnapshot } from './types';

/** Property names written to tracking notes. Prefixed so they don't clash with the user's own. */
export const FM = {
	source: 'lumin_source',
	sourceMissing: 'lumin_source_missing',
	documentId: 'lumin_document_id',
	workspaceId: 'lumin_workspace_id',
	signatureRequestId: 'lumin_signature_request_id',
	status: 'lumin_status',
	apiStatus: 'lumin_api_status',
	updatedAt: 'lumin_updated',
	url: 'lumin_url',
	signedCopy: 'lumin_signed_copy',
	expiresAt: 'lumin_expires',
	title: 'lumin_title',
	location: 'lumin_location',
	uploadedSize: 'lumin_uploaded_size',
	uploadedModified: 'lumin_uploaded_modified',
	uploadedSha256: 'lumin_uploaded_sha256',
	uploadedAt: 'lumin_uploaded_at',
} as const;

export const TRACKING_TAG = 'lumin';

const TRACKED_STATES: readonly TrackedState[] = [
	'shared',
	'signing',
	'signed',
	'rejected',
	'canceled',
	'expired',
	'failed',
];

/** `[[path/to/file.pdf]]` so the property is a clickable link in Obsidian and Bases. */
export function toWikiLink(path: string): string {
	return `[[${path}]]`;
}

/** Accepts `[[path]]`, `[[path|alias]]` or a bare path; returns the path. */
export function fromWikiLink(value: unknown): string | null {
	if (typeof value !== 'string' || value.trim() === '') return null;
	const m = /^\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/.exec(value.trim());
	return (m?.[1] ?? value).trim();
}

function str(v: unknown): string | null {
	if (typeof v === 'string' && v !== '') return v;
	if (typeof v === 'number') return String(v);
	return null;
}

/** Writes a record's fields onto a frontmatter object (mutates `fm`). */
export function writeRecord(fm: Record<string, unknown>, r: Omit<TrackingRecord, 'notePath'>): void {
	fm[FM.source] = toWikiLink(r.sourcePath);
	fm[FM.sourceMissing] = r.sourceMissing;
	fm[FM.documentId] = r.documentId ?? '';
	fm[FM.workspaceId] = r.workspaceId ?? '';
	fm[FM.signatureRequestId] = r.signatureRequestId ?? '';
	fm[FM.status] = r.status;
	fm[FM.apiStatus] = r.apiStatus ?? '';
	fm[FM.updatedAt] = r.updatedAt;
	fm[FM.url] = r.url ?? '';
	fm[FM.signedCopy] = r.signedCopyPath ? toWikiLink(r.signedCopyPath) : '';
	fm[FM.expiresAt] = r.expiresAt ?? '';
	fm[FM.title] = r.title ?? '';
	fm[FM.location] = r.location ?? '';
	if (r.uploaded) {
		fm[FM.uploadedSize] = r.uploaded.size;
		fm[FM.uploadedModified] = new Date(r.uploaded.mtime).toISOString();
		fm[FM.uploadedSha256] = r.uploaded.sha256;
	}
	if (r.uploadedAt) fm[FM.uploadedAt] = r.uploadedAt;
	const tags = Array.isArray(fm.tags) ? (fm.tags as unknown[]) : [];
	if (!tags.includes(TRACKING_TAG)) fm.tags = [...tags, TRACKING_TAG];
}

/** Reads a record from frontmatter, or null if this note is not a tracking note. */
export function readRecord(notePath: string, fm: Record<string, unknown> | null | undefined): TrackingRecord | null {
	if (!fm) return null;
	const sourcePath = fromWikiLink(fm[FM.source]);
	const status = fm[FM.status];
	if (!sourcePath || typeof status !== 'string' || !TRACKED_STATES.includes(status as TrackedState)) {
		return null;
	}
	return {
		notePath,
		sourcePath,
		sourceMissing: fm[FM.sourceMissing] === true,
		documentId: str(fm[FM.documentId]),
		workspaceId: str(fm[FM.workspaceId]),
		signatureRequestId: str(fm[FM.signatureRequestId]),
		status: status as TrackedState,
		apiStatus: str(fm[FM.apiStatus]),
		updatedAt: str(fm[FM.updatedAt]) ?? '',
		url: str(fm[FM.url]),
		signedCopyPath: fromWikiLink(fm[FM.signedCopy]),
		expiresAt: str(fm[FM.expiresAt]),
		title: str(fm[FM.title]),
		location: str(fm[FM.location]),
		uploaded: readSnapshot(fm),
		uploadedAt: readDate(fm[FM.uploadedAt]),
	};
}

/** An ISO date string, or null when missing or unparseable. */
function readDate(v: unknown): string | null {
	if (typeof v !== 'string' || Number.isNaN(Date.parse(v))) return null;
	return v;
}

function readSnapshot(fm: Record<string, unknown>): UploadSnapshot | null {
	const size = fm[FM.uploadedSize];
	const modified = fm[FM.uploadedModified];
	const sha256 = fm[FM.uploadedSha256];
	const mtime = typeof modified === 'string' ? Date.parse(modified) : typeof modified === 'number' ? modified : NaN;
	if (typeof size !== 'number' || !Number.isFinite(size) || !Number.isFinite(mtime) || typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) {
		return null;
	}
	return { size, mtime, sha256 };
}
