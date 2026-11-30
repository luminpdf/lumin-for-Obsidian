/**
 * Plugin settings persisted to data.json. The API key is NOT here: it lives in
 * Obsidian's SecretStorage (see src/cloud/credentials.ts).
 */
export type ApiEnvironment = 'production' | 'sandbox';
export type UploadLocation = 'workspace' | 'personal';

export interface CachedWorkspace {
	id: string;
	name: string;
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
	/** Where uploaded documents are saved in Lumin. */
	uploadLocation: UploadLocation;
	/** Workspace seen at the last connection test, shown in the upload confirmation. */
	workspace: CachedWorkspace | null;
}

export const DEFAULT_SETTINGS: LuminSettings = {
	environment: 'production',
	trackingFolder: 'Lumin',
	signedFolder: 'Lumin/Signed',
	pollMinutes: 2,
	confirmShareUploads: true,
	uploadLocation: 'workspace',
	workspace: null,
};

export const MIN_POLL_MINUTES = 1;

/** Merges stored data over defaults and drops unknown or invalid fields. */
export function sanitizeSettings(raw: unknown): LuminSettings {
	const s: LuminSettings = { ...DEFAULT_SETTINGS };
	if (!raw || typeof raw !== 'object') return s;
	const r = raw as Record<string, unknown>;
	if (r.environment === 'production' || r.environment === 'sandbox') s.environment = r.environment;
	if (typeof r.trackingFolder === 'string' && r.trackingFolder.trim() !== '') s.trackingFolder = r.trackingFolder.trim();
	if (typeof r.signedFolder === 'string' && r.signedFolder.trim() !== '') s.signedFolder = r.signedFolder.trim();
	if (typeof r.pollMinutes === 'number' && Number.isFinite(r.pollMinutes)) {
		s.pollMinutes = Math.max(MIN_POLL_MINUTES, Math.round(r.pollMinutes));
	}
	if (typeof r.confirmShareUploads === 'boolean') s.confirmShareUploads = r.confirmShareUploads;
	if (r.uploadLocation === 'workspace' || r.uploadLocation === 'personal') s.uploadLocation = r.uploadLocation;
	const w = r.workspace as Record<string, unknown> | null | undefined;
	if (w && typeof w.id === 'string' && typeof w.name === 'string') s.workspace = { id: w.id, name: w.name };
	return s;
}
