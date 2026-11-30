import type { TrackingStore } from '../local/trackingStore';
import type { VaultPort } from '../local/vaultPort';
import { basename } from '../shared/paths';
import { canShare } from '../shared/state';
import type { TrackingRecord } from '../shared/types';
import type { CachedWorkspace, LuminSettings } from '../settings';
import type { Credentials } from './credentials';
import { FileTooLargeError, NotConnectedError } from './errors';
import { type LuminClient, MAX_UPLOAD_BYTES } from './luminClient';
import type { UploadGate } from './uploadGate';

export interface CloudDeps {
	client: LuminClient;
	gate: UploadGate;
	credentials: Credentials;
	store: TrackingStore;
	vault: VaultPort;
	settings: () => LuminSettings;
	saveSettings: () => Promise<void>;
	now?: () => Date;
}

export class WorkspaceUnknownError extends Error {
	constructor() {
		super('Workspace unknown. Open the plugin settings and select "Test connection".');
		this.name = 'WorkspaceUnknownError';
	}
}

/**
 * Cloud-zone operations. Each method that moves a file out of the vault goes
 * through the UploadGate before any request is made.
 */
export class CloudService {
	constructor(protected readonly d: CloudDeps) {}

	protected now(): Date {
		return this.d.now?.() ?? new Date();
	}

	isConnected(): boolean {
		return this.d.credentials.getApiKey() !== null;
	}

	// ---- connection ----------------------------------------------------------

	/** Verifies a key against the API and saves it only if it works. */
	async connect(apiKey: string): Promise<CachedWorkspace> {
		const ws = await this.d.client.testKey(apiKey.trim());
		this.d.credentials.setApiKey(apiKey);
		const cached = { id: String(ws.id), name: ws.name || 'Lumin workspace' };
		this.d.settings().workspace = cached;
		await this.d.saveSettings();
		return cached;
	}

	async testConnection(): Promise<CachedWorkspace> {
		if (!this.isConnected()) throw new NotConnectedError();
		await this.d.client.getUserInfo();
		const ws = await this.d.client.getWorkspaceInfo();
		const cached = { id: String(ws.id), name: ws.name || 'Lumin workspace' };
		this.d.settings().workspace = cached;
		await this.d.saveSettings();
		return cached;
	}

	/** Removes the key from SecretStorage. Tracking notes stay in the vault. */
	async disconnect(): Promise<void> {
		this.d.credentials.clear();
		this.d.settings().workspace = null;
		await this.d.saveSettings();
	}

	protected requireWorkspace(): CachedWorkspace {
		if (!this.isConnected()) throw new NotConnectedError();
		const ws = this.d.settings().workspace;
		if (!ws) throw new WorkspaceUnknownError();
		return ws;
	}

	/** Reads a vault file for upload (a Local operation; nothing is sent yet). */
	protected async readForUpload(path: string): Promise<ArrayBuffer> {
		const info = this.d.vault.fileInfo(path);
		if (!info) throw new Error(`File not found: ${path}`);
		if (info.size > MAX_UPLOAD_BYTES) throw new FileTooLargeError(info.size, MAX_UPLOAD_BYTES);
		return this.d.vault.readBinary(path);
	}

	// ---- Local -> Shared -----------------------------------------------------

	/** Uploads a Local PDF to the workspace. Returns null if the user cancels. */
	async share(path: string): Promise<TrackingRecord | null> {
		if (!canShare(this.d.store.stateOf(path))) {
			throw new Error('This file is already in your Lumin workspace.');
		}
		const ws = this.requireWorkspace();
		const bytes = await this.readForUpload(path);
		const fileName = basename(path);
		const location = this.d.settings().uploadLocation;
		const ticket = await this.d.gate.approve({
			kind: 'share',
			filePath: path,
			fileName,
			size: bytes.byteLength,
			workspace: ws,
			location,
			uploadToWorkspace: true,
			recipients: [],
		});
		if (!ticket) return null;
		const doc = await this.d.client.uploadDocument(ticket, { fileName, bytes, location });
		return this.d.store.create({
			sourcePath: path,
			documentId: doc.id ? String(doc.id) : null,
			workspaceId: doc.location?.workspace_id ?? ws.id,
			signatureRequestId: null,
			status: 'shared',
			apiStatus: null,
			url: doc.preview_url ?? null,
			signedCopyPath: null,
			expiresAt: null,
			title: null,
		});
	}
}
