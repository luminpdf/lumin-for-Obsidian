import type { TrackingRecord, UploadSnapshot } from './types';

/**
 * "Edited since upload": whether the local PDF looks different from the copy
 * last sent to Lumin. Uses size and modification time only, so it's cheap
 * enough to run for every row of the panel. A later modification time with the
 * same size may be a false alarm (for example after sync touched the file);
 * Upload new version checks the SHA-256 before sending anything.
 */

/** Modification times within this many ms count as the same (file systems round). */
const MTIME_SLACK_MS = 2000;

export function changedSinceUpload(record: TrackingRecord | null, file: { size: number; mtime: number } | null): boolean {
	const snap = record?.uploaded;
	if (!snap || !file || record.sourceMissing) return false;
	return file.size !== snap.size || file.mtime > snap.mtime + MTIME_SLACK_MS;
}

/**
 * `none` (same as the upload, or never uploaded), `edited` (looks different),
 * or `unknown`: uploaded before the plugin recorded a snapshot, so it can't tell.
 */
export type ChangeState = 'none' | 'edited' | 'unknown';

export function changeSinceUpload(record: TrackingRecord | null, file: { size: number; mtime: number } | null): ChangeState {
	if (!record || !file || record.sourceMissing) return 'none';
	if (!record.uploaded) return 'unknown';
	return changedSinceUpload(record, file) ? 'edited' : 'none';
}

/** Lowercase hex SHA-256 of the bytes (Web Crypto; no network). */
export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', bytes);
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function snapshotOf(bytes: ArrayBuffer, file: { size: number; mtime: number }): Promise<UploadSnapshot> {
	return { size: file.size, mtime: file.mtime, sha256: await sha256Hex(bytes) };
}
