/**
 * Types shared by every zone. This folder must stay free of network code and
 * of imports from `src/cloud/` (enforced by eslint and test/boundaries.test.ts).
 */

/** Where a vault PDF stands. `local` means "no tracking note exists". */
export type DocState =
	| 'local'
	| 'shared'
	| 'signing'
	| 'signed'
	| 'rejected'
	| 'canceled'
	| 'expired'
	| 'failed';

/** States a tracking note can hold (a file in `local` has no note). */
export type TrackedState = Exclude<DocState, 'local'>;

/** Signature request statuses returned by the Lumin API (docs/RESEARCH.md). */
export const API_REQUEST_STATUSES = [
	'WAITING_FOR_PROCESSING',
	'NEED_TO_SIGN',
	'WAITING_FOR_OTHERS',
	'APPROVED',
	'REJECTED',
	'FAILED',
	'CANCELLED',
] as const;
export type ApiRequestStatus = (typeof API_REQUEST_STATUSES)[number];

/** In-memory view of one tracking note's properties. */
export interface TrackingRecord {
	/** Vault path of the tracking note itself. */
	notePath: string;
	/** Vault path of the original PDF. Never overwritten by the plugin. */
	sourcePath: string;
	/** True when the original PDF was deleted from the vault after sharing. */
	sourceMissing: boolean;
	documentId: string | null;
	workspaceId: string | null;
	signatureRequestId: string | null;
	status: TrackedState;
	/** Raw status string from the API, kept for auditing the mapping. */
	apiStatus: string | null;
	/** ISO timestamp of the last plugin update. */
	updatedAt: string;
	/** Link that opens the document or the signature request on Lumin. */
	url: string | null;
	/** Vault path of the downloaded signed copy, if any. */
	signedCopyPath: string | null;
	/** ISO timestamp the signature request expires at. */
	expiresAt: string | null;
	/** Title of the signature request. */
	title: string | null;
	/** Where the document was saved in Lumin, as shown to the user (for example "Space: Sales"). */
	location: string | null;
	/** The local file as it was when last sent to Lumin (upload or signature request). Null for older notes. */
	uploaded: UploadSnapshot | null;
	/** ISO timestamp of the last upload of this file to Lumin. Null for notes written before it was recorded. */
	uploadedAt: string | null;
}

/** Size, modification time and SHA-256 of the local PDF at the moment it was sent to Lumin. */
export interface UploadSnapshot {
	size: number;
	/** Epoch milliseconds. */
	mtime: number;
	sha256: string;
}

export type TrackingInit = Omit<TrackingRecord, 'notePath' | 'updatedAt' | 'sourceMissing' | 'location' | 'uploaded' | 'uploadedAt'> & {
	location?: string | null;
	uploaded?: UploadSnapshot | null;
	uploadedAt?: string | null;
};
export type TrackingPatch = Partial<Omit<TrackingRecord, 'notePath'>>;
