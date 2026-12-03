/**
 * Plugin settings persisted to data.json. The API key is NOT here: it lives in
 * Obsidian's SecretStorage (see src/cloud/credentials.ts).
 */
import { type ActivityEntry, sanitizeActivity } from './shared/activity';
import { DEFAULT_EXPORT_OPTIONS, type ExportOptions, sanitizeExportOptions } from './shared/exportOptions';

export type ApiEnvironment = 'production' | 'sandbox';
export type UploadLocation = 'workspace' | 'personal' | 'space';

export interface CachedWorkspace {
	id: string;
	name: string;
}

export interface CachedSpace {
	id: string;
	name: string;
}

/** Where an upload is saved in Lumin. `space` is set only when `type` is `space`. */
export interface UploadDestination {
	type: UploadLocation;
	space?: CachedSpace;
}

/** Stable key for a destination: `workspace`, `personal` or `space:<id>`. */
export function destinationKey(d: UploadDestination): string {
	return d.type === 'space' ? `space:${d.space?.id ?? ''}` : d.type;
}

/** Short label used in the confirmation and in settings. */
export function destinationLabel(d: UploadDestination): string {
	if (d.type === 'personal') return 'My personal documents';
	if (d.type === 'space' && d.space) return `Space: ${d.space.name}`;
	return 'Workspace documents';
}

/** The default destination from settings. A space without a saved space falls back to the workspace. */
export function defaultDestination(s: Pick<LuminSettings, 'uploadLocation' | 'defaultSpace'>): UploadDestination {
	if (s.uploadLocation === 'space') return s.defaultSpace ? { type: 'space', space: { ...s.defaultSpace } } : { type: 'workspace' };
	return { type: s.uploadLocation };
}

export interface LuminSettings {
	environment: ApiEnvironment;
	/** Folder for tracking notes and the `.base` file. */
	trackingFolder: string;
	/** Folder for downloaded signed copies. */
	signedFolder: string;
	/** Minutes between status checks while the Lumin panel is open. */
	pollMinutes: number;
	/** Ask before "Share to workspace" uploads. Sending for signature always asks. */
	confirmShareUploads: boolean;
	/** Default place for uploads in Lumin. The upload confirmation can change it for one upload. */
	uploadLocation: UploadLocation;
	/** The default Space, when `uploadLocation` is `space`. */
	defaultSpace: CachedSpace | null;
	/** Workspace seen at the last connection test, shown in the upload confirmation. */
	workspace: CachedWorkspace | null;
	/** Last options used in Export to PDF, preselected next time. */
	exportOptions: ExportOptions;
	/** Activity log for the panel, newest first. On this device only; no signer details. */
	activity: ActivityEntry[];
}

export const DEFAULT_SETTINGS: LuminSettings = {
	environment: 'production',
	trackingFolder: 'Lumin/Tracking',
	signedFolder: 'Lumin/Signed',
	pollMinutes: 2,
	confirmShareUploads: true,
	uploadLocation: 'workspace',
	defaultSpace: null,
	workspace: null,
	exportOptions: DEFAULT_EXPORT_OPTIONS,
	activity: [],
};

export const MIN_POLL_MINUTES = 1;

/** Merges stored data over defaults and drops unknown or invalid fields. */
export function sanitizeSettings(raw: unknown): LuminSettings {
	const s: LuminSettings = { ...DEFAULT_SETTINGS, exportOptions: sanitizeExportOptions(null), activity: [] };
	if (!raw || typeof raw !== 'object') return s;
	const r = raw as Record<string, unknown>;
	if (r.environment === 'production' || r.environment === 'sandbox') s.environment = r.environment;
	if (typeof r.trackingFolder === 'string' && r.trackingFolder.trim() !== '') s.trackingFolder = r.trackingFolder.trim();
	if (typeof r.signedFolder === 'string' && r.signedFolder.trim() !== '') s.signedFolder = r.signedFolder.trim();
	if (typeof r.pollMinutes === 'number' && Number.isFinite(r.pollMinutes)) {
		s.pollMinutes = Math.max(MIN_POLL_MINUTES, Math.round(r.pollMinutes));
	}
	if (typeof r.confirmShareUploads === 'boolean') s.confirmShareUploads = r.confirmShareUploads;
	if (r.uploadLocation === 'workspace' || r.uploadLocation === 'personal' || r.uploadLocation === 'space') {
		s.uploadLocation = r.uploadLocation;
	}
	const sp = r.defaultSpace as Record<string, unknown> | null | undefined;
	if (sp && typeof sp.id === 'string' && typeof sp.name === 'string') s.defaultSpace = { id: sp.id, name: sp.name };
	if (s.uploadLocation === 'space' && !s.defaultSpace) s.uploadLocation = 'workspace';
	const w = r.workspace as Record<string, unknown> | null | undefined;
	if (w && typeof w.id === 'string' && typeof w.name === 'string') s.workspace = { id: w.id, name: w.name };
	s.exportOptions = sanitizeExportOptions(r.exportOptions);
	s.activity = sanitizeActivity(r.activity);
	return s;
}
