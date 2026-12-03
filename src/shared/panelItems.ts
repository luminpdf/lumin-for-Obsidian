import { changeSinceUpload, type ChangeState } from './changes';
import { basename } from './paths';
import { STATE_LABEL } from './state';
import type { DocState, TrackingRecord } from './types';

/**
 * The Lumin panel's Files list: every PDF in the vault, marked Local (never
 * uploaded) or Uploaded (a copy was uploaded to Lumin at some point), plus
 * uploaded documents whose local file was deleted. Pure, so it can be
 * unit-tested.
 *
 * The labels describe what the plugin did, not the state of Lumin: the API
 * can't read a document back, so "Last uploaded on 2 Dec" is all the plugin
 * knows (D-29).
 */

export type Zone = 'local' | 'uploaded';
export type ZoneFilter = 'all' | Zone;

export interface PdfFile {
	path: string;
	size: number;
	mtime: number;
}

export interface PanelItem {
	/** Vault path of the PDF (may no longer exist when `missing`). */
	path: string;
	name: string;
	folder: string;
	zone: Zone;
	state: DocState;
	size: number | null;
	mtime: number | null;
	record: TrackingRecord | null;
	/** Uploaded document whose local PDF was deleted. */
	missing: boolean;
	/** Whether the local PDF differs from the copy last sent to Lumin. */
	change: ChangeState;
	/** When the file was last uploaded (epoch ms), or null when not recorded. */
	uploadedAt: number | null;
}

export const ZONE_LABEL: Record<Zone, string> = { local: 'Local', uploaded: 'Uploaded' };

/**
 * Fallback for notes written before `lumin_uploaded_at` existed: the time of
 * the last upload of a path, if known (from this device's Activity log).
 */
export type UploadDateLookup = (path: string) => string | null;

function folderOf(path: string): string {
	const i = path.lastIndexOf('/');
	return i > 0 ? path.slice(0, i) : '';
}

function parseMs(iso: string | null | undefined): number | null {
	if (!iso) return null;
	const ms = Date.parse(iso);
	return Number.isFinite(ms) ? ms : null;
}

/** Most recent activity first: the later of the file's mtime and the Lumin update. */
function activity(i: PanelItem): number {
	const updated = parseMs(i.record?.updatedAt) ?? 0;
	return Math.max(i.mtime ?? 0, updated);
}

export function buildPanelItems(
	pdfs: readonly PdfFile[],
	records: readonly TrackingRecord[],
	lookupUpload: UploadDateLookup = () => null,
): PanelItem[] {
	const bySource = new Map(records.map((r) => [r.sourcePath, r]));
	const uploadedAt = (r: TrackingRecord): number | null => parseMs(r.uploadedAt) ?? parseMs(lookupUpload(r.sourcePath));
	const items: PanelItem[] = pdfs.map((f) => {
		const r = bySource.get(f.path) ?? null;
		return {
			path: f.path,
			name: basename(f.path),
			folder: folderOf(f.path),
			zone: r ? 'uploaded' : 'local',
			state: r?.status ?? 'local',
			size: f.size,
			mtime: f.mtime,
			record: r,
			missing: false,
			change: changeSinceUpload(r, f),
			uploadedAt: r ? uploadedAt(r) : null,
		};
	});
	const present = new Set(pdfs.map((f) => f.path));
	for (const r of records) {
		if (present.has(r.sourcePath)) continue;
		items.push({
			path: r.sourcePath,
			name: basename(r.sourcePath),
			folder: folderOf(r.sourcePath),
			zone: 'uploaded',
			state: r.status,
			size: null,
			mtime: null,
			record: r,
			missing: true,
			change: 'none',
			uploadedAt: uploadedAt(r),
		});
	}
	return items.sort((a, b) => activity(b) - activity(a) || a.name.localeCompare(b.name));
}

export function filterItems(items: readonly PanelItem[], zone: ZoneFilter, query: string): PanelItem[] {
	const q = query.trim().toLowerCase();
	return items.filter(
		(i) =>
			(zone === 'all' || i.zone === zone) &&
			(q === '' || i.path.toLowerCase().includes(q) || (i.record?.title ?? '').toLowerCase().includes(q)),
	);
}

export function countByZone(items: readonly PanelItem[]): Record<ZoneFilter, number> {
	const uploaded = items.filter((i) => i.zone === 'uploaded').length;
	return { all: items.length, uploaded, local: items.length - uploaded };
}

/** "2 Dec", or "2 Dec 2025" when not this year. */
export function shortDate(ms: number, now: number): string {
	const d = new Date(ms);
	const sameYear = d.getFullYear() === new Date(now).getFullYear();
	return d.toLocaleDateString(undefined, sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "2 Dec 2026", always with the year (for tooltips). */
export function longDate(ms: number): string {
	return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** The label at the start of a row's line: "Local", "Last uploaded on 2 Dec" or "Uploaded". */
export function zoneLabel(i: PanelItem, now: number): string {
	if (i.zone === 'local') return ZONE_LABEL.local;
	return i.uploadedAt !== null ? `Last uploaded on ${shortDate(i.uploadedAt, now)}` : ZONE_LABEL.uploaded;
}

/**
 * The one line under a file's name on the Files tab, starting with its label.
 * Local: the label and the folder. Uploaded: the label, any status left from
 * signing, and "Edited since upload". Kept short; history is on the Activity tab.
 */
export function describeItem(i: PanelItem, now: number): string {
	const parts = [zoneLabel(i, now)];
	const r = i.record;
	if (!r) {
		parts.push(i.folder || 'Vault root');
		return parts.join(' · ');
	}
	if (r.status !== 'shared') parts.push(STATE_LABEL[r.status]);
	if (r.status === 'signing' && r.expiresAt) {
		const due = Date.parse(r.expiresAt);
		if (Number.isFinite(due)) parts.push(`Due ${shortDate(due, now)}`);
	}
	if (i.missing) parts.push('Local file deleted');
	else if (i.change === 'edited') parts.push('Edited since upload');
	return parts.join(' · ');
}

/** Tooltip for a row's label: what "Local" or "Uploaded" means for this file. */
export function zoneTooltip(i: PanelItem): string {
	if (i.zone === 'local') return 'Only in this vault. Nothing was uploaded.';
	const where = i.record?.location ? ` (${i.record.location})` : '';
	const when = i.uploadedAt !== null ? `Last uploaded to Lumin on ${longDate(i.uploadedAt)}${where}.` : `Uploaded to Lumin${where}.`;
	const parts = [when, "The copy in Lumin is separate: changes here or in Lumin don't sync, and earlier uploads stay in Lumin."];
	if (i.missing) parts.push('The file was deleted from this vault.');
	else if (i.change === 'edited') parts.push('This file was edited since, so Lumin has the earlier version.');
	else if (i.change === 'unknown') parts.push("Uploaded before the plugin tracked edits, so it can't tell whether this file changed.");
	return parts.join(' ');
}

/** Tooltip and accessible name for the View button: which copy it opens. */
export function viewHint(i: PanelItem, now: number): string {
	if (!i.record?.url) return 'No Lumin link for this document';
	const copy = i.uploadedAt !== null ? `the copy uploaded on ${shortDate(i.uploadedAt, now)}` : 'the uploaded copy';
	const base = `Open ${copy} in Lumin`;
	return i.change === 'edited' ? `${base}. This file was edited since, so Lumin has the earlier version.` : base;
}
