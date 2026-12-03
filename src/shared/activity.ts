import { basename } from './paths';
import { STATE_LABEL } from './state';
import type { DocState } from './types';

/**
 * The Activity log shown in the Lumin panel. Kept in the plugin's data.json
 * on this device, newest first, capped at MAX_ACTIVITY entries.
 *
 * Never store signer names or email addresses here (invariant 8): only counts.
 */

export const ACTIVITY_KINDS = ['exported', 'uploaded', 'newVersion', 'sent', 'status', 'canceled', 'downloaded'] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export interface ActivityEntry {
	/** ISO timestamp. */
	at: string;
	kind: ActivityKind;
	/** Vault path of the PDF the entry is about. */
	path: string;
	/** Upload location, new status, signer count, or the saved file. No personal data. */
	detail?: string;
}

export const MAX_ACTIVITY = 200;

export function addActivity(log: readonly ActivityEntry[], entry: ActivityEntry): ActivityEntry[] {
	return [entry, ...log].slice(0, MAX_ACTIVITY);
}

export function sanitizeActivity(raw: unknown): ActivityEntry[] {
	if (!Array.isArray(raw)) return [];
	const out: ActivityEntry[] = [];
	for (const e of raw) {
		if (!e || typeof e !== 'object') continue;
		const r = e as Record<string, unknown>;
		if (typeof r.at !== 'string' || Number.isNaN(Date.parse(r.at))) continue;
		if (!(ACTIVITY_KINDS as readonly unknown[]).includes(r.kind)) continue;
		if (typeof r.path !== 'string' || r.path === '') continue;
		out.push({
			at: r.at,
			kind: r.kind as ActivityKind,
			path: r.path,
			...(typeof r.detail === 'string' && r.detail !== '' ? { detail: r.detail.slice(0, 200) } : {}),
		});
	}
	return out.slice(0, MAX_ACTIVITY);
}

export function statusDetail(state: DocState): string {
	return STATE_LABEL[state];
}

export function signerDetail(count: number, ordered: boolean): string {
	return `${count} signer${count === 1 ? '' : 's'}${ordered && count > 1 ? ', in order' : ''}`;
}

export const ACTIVITY_ICON: Record<ActivityKind, string> = {
	exported: 'file-output',
	uploaded: 'upload',
	newVersion: 'file-up',
	sent: 'pen-line',
	status: 'activity',
	canceled: 'x-circle',
	downloaded: 'download',
};

/** One-line sentence for the Activity tab. */
export function describeActivity(e: ActivityEntry): string {
	const name = basename(e.path);
	switch (e.kind) {
		case 'exported':
			return `Exported ${name}`;
		case 'uploaded':
			return e.detail ? `Uploaded ${name} to ${e.detail}` : `Uploaded ${name}`;
		case 'newVersion':
			return e.detail ? `Uploaded a new version of ${name} to ${e.detail}` : `Uploaded a new version of ${name}`;
		case 'sent':
			return e.detail ? `Sent ${name} for signature (${e.detail})` : `Sent ${name} for signature`;
		case 'status':
			return e.detail ? `${name}: ${e.detail}` : `${name}: status changed`;
		case 'canceled':
			return `Canceled the signature request for ${name}`;
		case 'downloaded':
			return e.detail ? `Downloaded the signed copy of ${name} to ${e.detail}` : `Downloaded the signed copy of ${name}`;
	}
}

/** Groups entries by local calendar day, newest first: "Today", "Yesterday" or a date. */
export function groupByDay(log: readonly ActivityEntry[], now: number): Array<{ label: string; entries: ActivityEntry[] }> {
	const dayKey = (ms: number): string => {
		const d = new Date(ms);
		return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
	};
	const today = dayKey(now);
	const yesterday = dayKey(now - 24 * 3600 * 1000);
	const groups: Array<{ key: string; label: string; entries: ActivityEntry[] }> = [];
	for (const e of log) {
		const ms = Date.parse(e.at);
		const key = dayKey(ms);
		let g = groups.find((x) => x.key === key);
		if (!g) {
			const label =
				key === today
					? 'Today'
					: key === yesterday
						? 'Yesterday'
						: new Date(ms).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
			g = { key, label, entries: [] };
			groups.push(g);
		}
		g.entries.push(e);
	}
	return groups.map(({ label, entries }) => ({ label, entries }));
}

/** Keeps entries pointing at a file after it is renamed or moved. Returns null if nothing changed. */
export function renameInActivity(log: readonly ActivityEntry[], oldPath: string, newPath: string): ActivityEntry[] | null {
	let changed = false;
	const next = log.map((e) => {
		if (e.path !== oldPath) return e;
		changed = true;
		return { ...e, path: newPath };
	});
	return changed ? next : null;
}

/**
 * When `path` was last uploaded from this device (an `uploaded` or
 * `newVersion` entry), or null. The log is newest first and follows renames.
 * Best effort: the log is per device, capped and can be cleared.
 */
export function lastUploadOf(log: readonly ActivityEntry[], path: string): string | null {
	return log.find((e) => e.path === path && (e.kind === 'uploaded' || e.kind === 'newVersion'))?.at ?? null;
}
