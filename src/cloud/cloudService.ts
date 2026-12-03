import { saveSignedCopy } from '../local/signedCopies';
import type { TrackingStore } from '../local/trackingStore';
import type { VaultPort } from '../local/vaultPort';
import { snapshotOf } from '../shared/changes';
import { basename } from '../shared/paths';
import { type ActivityEntry, signerDetail, statusDetail } from '../shared/activity';
import { FEATURES } from '../shared/features';
import type { ValidatedForm } from '../shared/signatureForm';
import { canCancel, canDownload, canRefresh, canSend, canShare, mapApiStatus } from '../shared/state';
import type { TrackingRecord, UploadSnapshot } from '../shared/types';
import {
	type CachedSpace,
	type CachedWorkspace,
	type LuminSettings,
	type UploadDestination,
	defaultDestination,
	destinationLabel,
} from '../settings';
import type { Credentials } from './credentials';
import { FileTooLargeError, LuminApiError, NotConnectedError } from './errors';
import { type LuminClient, MAX_UPLOAD_BYTES } from './luminClient';
import { approvedDestination } from './gateTicket';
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
	/** Records an Activity entry (optional; the plugin persists it). */
	log?: (entry: ActivityEntry) => void;
	/**
	 * When a path was last uploaded from this device (ISO), from the Activity
	 * log. Used to warn before a second copy is made (D-29).
	 */
	lastUpload?: (path: string) => string | null;
	/** Whether the signature flow is on. Defaults to `FEATURES.signing`. */
	signingEnabled?: () => boolean;
}

/** Thrown by every signature method while the signing feature is switched off. */
export class SigningDisabledError extends Error {
	constructor() {
		super('Sending for signature is turned off in this version of the plugin.');
		this.name = 'SigningDisabledError';
	}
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
/** How long a fetched list of Spaces is reused before asking Lumin again. */
const SPACES_TTL_MS = 5 * 60 * 1000;

export class CloudService {
	private spacesCache: { key: string; at: number; spaces: CachedSpace[] } | null = null;

	constructor(protected readonly d: CloudDeps) {}

	protected now(): Date {
		return this.d.now?.() ?? new Date();
	}

	private log(kind: ActivityEntry['kind'], path: string, detail?: string): void {
		this.d.log?.({ at: this.now().toISOString(), kind, path, ...(detail ? { detail } : {}) });
	}

	isConnected(): boolean {
		return this.d.credentials.getApiKey() !== null;
	}

	/** False while the signature flow is switched off (D-28). */
	signingEnabled(): boolean {
		return this.d.signingEnabled?.() ?? FEATURES.signing;
	}

	/** Called first by every method that would reach a `/signature_request` endpoint. */
	private requireSigning(): void {
		if (!this.signingEnabled()) throw new SigningDisabledError();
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
		this.spacesCache = null;
		this.d.settings().workspace = null;
		await this.d.saveSettings();
	}

	protected requireWorkspace(): CachedWorkspace {
		if (!this.isConnected()) throw new NotConnectedError();
		const ws = this.d.settings().workspace;
		if (!ws) throw new WorkspaceUnknownError();
		return ws;
	}

	// ---- destinations --------------------------------------------------------

	private spacesKey(): string {
		const s = this.d.settings();
		return `${s.environment}:${s.workspace?.id ?? ''}`;
	}

	/** Spaces fetched earlier in this session (no request). */
	knownSpaces(): CachedSpace[] {
		const c = this.spacesCache;
		return c && c.key === this.spacesKey() ? c.spaces.map((sp) => ({ ...sp })) : [];
	}

	/** Lists the workspace's Spaces, reusing a recent result unless `force` is set. */
	async listSpaces(force = false): Promise<CachedSpace[]> {
		this.requireWorkspace();
		const key = this.spacesKey();
		const c = this.spacesCache;
		if (!force && c && c.key === key && this.now().getTime() - c.at < SPACES_TTL_MS) return c.spaces.map((sp) => ({ ...sp }));
		const spaces = await this.d.client.listSpaces();
		this.spacesCache = { key, at: this.now().getTime(), spaces };
		return spaces.map((sp) => ({ ...sp }));
	}

	/**
	 * The default destination and the choices offered in the confirmation.
	 * Spaces are fetched only when the confirmation will be shown. If they can't
	 * be fetched, the choices fall back to the workspace, personal documents and
	 * the saved default Space.
	 */
	protected async destinations(willAsk: boolean): Promise<{ destination: UploadDestination; destinationChoices: UploadDestination[] }> {
		let destination = defaultDestination(this.d.settings());
		if (!willAsk) return { destination, destinationChoices: [] };
		let spaces: CachedSpace[];
		let listed = true;
		try {
			spaces = await this.listSpaces();
		} catch {
			listed = false;
			spaces = destination.space ? [destination.space] : [];
		}
		if (destination.type === 'space' && listed && !spaces.some((sp) => sp.id === destination.space?.id)) {
			destination = { type: 'workspace' }; // the saved Space is gone or no longer accessible
		}
		const destinationChoices: UploadDestination[] = [
			{ type: 'workspace' },
			{ type: 'personal' },
			...spaces.map((sp): UploadDestination => ({ type: 'space', space: sp })),
		];
		return { destination, destinationChoices };
	}

	/** Reads a vault file for upload (a Local operation; nothing is sent yet). */
	protected async readForUpload(path: string): Promise<{ bytes: ArrayBuffer; snapshot: UploadSnapshot }> {
		const info = this.d.vault.fileInfo(path);
		if (!info) throw new Error(`File not found: ${path}`);
		if (info.size > MAX_UPLOAD_BYTES) throw new FileTooLargeError(info.size, MAX_UPLOAD_BYTES);
		const bytes = await this.d.vault.readBinary(path);
		return { bytes, snapshot: await snapshotOf(bytes, { size: bytes.byteLength, mtime: info.mtime }) };
	}

	// ---- Local -> Shared -----------------------------------------------------

	/** Uploads a Local PDF to the workspace. Returns null if the user cancels. */
	async share(path: string, opts: { afterExport?: boolean } = {}): Promise<TrackingRecord | null> {
		if (!canShare(this.d.store.stateOf(path))) {
			throw new Error('This file was already uploaded to Lumin. Use Upload new version instead.');
		}
		const ws = this.requireWorkspace();
		const { bytes, snapshot } = await this.readForUpload(path);
		const fileName = basename(path);
		// Uploaded before (for example its tracking note was deleted): always ask,
		// because a second copy in Lumin can't be removed from here (D-29).
		const previousUploadAt = this.d.lastUpload?.(path) ?? null;
		const alwaysAsk = opts.afterExport === true || previousUploadAt !== null;
		const ticket = await this.d.gate.approve({
			kind: 'share',
			filePath: path,
			fileName,
			size: bytes.byteLength,
			workspace: ws,
			...(await this.destinations(alwaysAsk || this.d.settings().confirmShareUploads)),
			alwaysAsk,
			...(previousUploadAt ? { previousUploadAt } : {}),
			context: opts.afterExport ? 'export' : undefined,
			uploadToWorkspace: true,
			recipients: [],
		});
		if (!ticket) return null;
		const doc = await this.d.client.uploadDocument(ticket, { fileName, bytes });
		const location = destinationLabel(approvedDestination(ticket));
		this.log('uploaded', path, location);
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
			location,
			uploaded: snapshot,
			uploadedAt: this.now().toISOString(),
		});
	}

	// ---- signing -------------------------------------------------------------

	/**
	 * Sends a PDF for signature. A Local file is first uploaded to the workspace
	 * (Local -> Shared), then sent, all after a single confirmation that lists the
	 * upload and every recipient. Returns null if the user cancels; in that case
	 * no request is made.
	 */
	async sendForSignature(path: string, form: ValidatedForm): Promise<TrackingRecord | null> {
		this.requireSigning();
		const existing = this.d.store.forSource(path);
		const state = existing?.status ?? 'local';
		if (!canSend(state)) throw new Error('This file is already out for signature or signed.');
		const ws = this.requireWorkspace();
		const { bytes, snapshot } = await this.readForUpload(path);
		const fileName = basename(path);
		const uploadToWorkspace = state === 'local';

		const ticket = await this.d.gate.approve({
			kind: 'sign',
			filePath: path,
			fileName,
			size: bytes.byteLength,
			workspace: ws,
			...(await this.destinations(uploadToWorkspace)),
			uploadToWorkspace,
			recipients: form.signers.map((s) => ({ name: s.name, email: s.email, order: s.order })),
			title: form.title,
			expiresAt: form.expiresAt,
			signingOrder: form.signingType === 'ORDER',
		});
		if (!ticket) return null;

		let record = existing;
		if (uploadToWorkspace) {
			const doc = await this.d.client.uploadDocument(ticket, { fileName, bytes });
			const location = destinationLabel(approvedDestination(ticket));
			this.log('uploaded', path, location);
			record = await this.d.store.create({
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
				location,
				uploaded: snapshot,
				uploadedAt: this.now().toISOString(),
			});
		}
		if (!record) throw new Error('Tracking note missing.');

		// If this fails, the document stays `shared` and the user can retry.
		const sr = await this.d.client.sendSignatureRequest(ticket, {
			fileName,
			bytes,
			title: form.title,
			signers: form.signers,
			expiresAt: form.expiresAt,
			signingType: form.signingType,
			emailHeading: form.emailHeading,
		});
		this.log('sent', path, signerDetail(form.signers.length, form.signingType === 'ORDER'));
		return this.d.store.update(record.notePath, {
			signatureRequestId: sr.signature_request_id,
			status: sr.status === 'FAILED' ? 'failed' : 'signing',
			apiStatus: sr.status,
			expiresAt: form.expiresAt.toISOString(),
			title: form.title,
			url: sr.details_url ?? record.url,
			signedCopyPath: null,
			uploaded: snapshot,
			uploadedAt: this.now().toISOString(),
		});
	}

	// ---- new version -----------------------------------------------------------

	/**
	 * Uploads the current local file as a new Lumin document and points the
	 * tracking note at it. Lumin can't replace a document's content, so the old
	 * document stays in Lumin. Not allowed while out for signature (cancel first).
	 *
	 * Returns 'unchanged' (nothing sent) when the file's SHA-256 matches the copy
	 * last sent to Lumin, null if the user cancels, or the updated record.
	 */
	async uploadNewVersion(record: TrackingRecord): Promise<TrackingRecord | 'unchanged' | null> {
		if (record.sourceMissing) throw new Error('The local file was deleted.');
		if (record.status === 'signing') {
			throw new Error('This file is out for signature. Cancel the request first, then upload a new version.');
		}
		const ws = this.requireWorkspace();
		const path = record.sourcePath;
		const { bytes, snapshot } = await this.readForUpload(path);
		if (record.uploaded && record.uploaded.sha256 === snapshot.sha256) {
			// Only the modification time changed (for example after sync). Clear the flag.
			await this.d.store.update(record.notePath, { uploaded: snapshot });
			return 'unchanged';
		}
		const fileName = basename(path);
		const choices = await this.destinations(true);
		const previous = choices.destinationChoices.find((c) => destinationLabel(c) === record.location);
		const ticket = await this.d.gate.approve({
			kind: 'share',
			filePath: path,
			fileName,
			size: bytes.byteLength,
			workspace: ws,
			destination: previous ?? choices.destination,
			destinationChoices: choices.destinationChoices,
			alwaysAsk: true,
			context: 'newVersion',
			uploadToWorkspace: true,
			recipients: [],
		});
		if (!ticket) return null;
		const doc = await this.d.client.uploadDocument(ticket, { fileName, bytes });
		const location = destinationLabel(approvedDestination(ticket));
		this.log('newVersion', path, location);
		return this.d.store.update(record.notePath, {
			documentId: doc.id ? String(doc.id) : null,
			workspaceId: doc.location?.workspace_id ?? ws.id,
			signatureRequestId: null,
			status: 'shared',
			apiStatus: null,
			url: doc.preview_url ?? null,
			signedCopyPath: null,
			expiresAt: null,
			title: null,
			location,
			uploaded: snapshot,
			uploadedAt: this.now().toISOString(),
		});
	}

	async cancel(record: TrackingRecord): Promise<TrackingRecord> {
		this.requireSigning();
		if (!canCancel(record.status) || !record.signatureRequestId) {
			throw new Error('Only a request that is out for signature can be canceled.');
		}
		const res = await this.d.client.cancelSignatureRequest(record.signatureRequestId);
		this.log('canceled', record.sourcePath);
		return this.d.store.update(record.notePath, { status: 'canceled', apiStatus: res.status });
	}

	// ---- status and signed copies ---------------------------------------------

	/** Reads the request status from the API and writes it to the tracking note. */
	async refresh(record: TrackingRecord): Promise<TrackingRecord> {
		this.requireSigning();
		if (!record.signatureRequestId) throw new Error('This document has no signature request.');
		if (!this.isConnected()) throw new NotConnectedError();
		const sr = await this.d.client.getSignatureRequest(record.signatureRequestId);
		const expiresMs = parseEpoch(sr.expires_at) ?? (record.expiresAt ? Date.parse(record.expiresAt) : null);
		const status = mapApiStatus(sr.status, expiresMs, this.now().getTime());
		if (status === 'local' || status === 'shared') return record;
		const patch = {
			status,
			apiStatus: sr.status,
			url: sr.details_url || record.url,
			expiresAt: expiresMs !== null ? new Date(expiresMs).toISOString() : record.expiresAt,
		};
		const unchanged =
			patch.status === record.status &&
			patch.apiStatus === record.apiStatus &&
			patch.url === record.url &&
			patch.expiresAt === record.expiresAt;
		if (unchanged) return record;
		if (patch.status !== record.status) this.log('status', record.sourcePath, statusDetail(patch.status));
		return this.d.store.update(record.notePath, patch);
	}

	/** Records that polling should check: out for signature (or expired, which may still change). None while signing is off. */
	pendingRecords(): TrackingRecord[] {
		if (!this.signingEnabled()) return [];
		return this.d.store.all().filter((r) => canRefresh(r.status) && r.signatureRequestId);
	}

	/**
	 * Refreshes every pending record. Stops at the first auth error (rethrown) so a
	 * revoked key doesn't produce one failure per document.
	 */
	async refreshAll(): Promise<{ updated: number; failed: number }> {
		let updated = 0;
		let failed = 0;
		for (const r of this.pendingRecords()) {
			try {
				const next = await this.refresh(r);
				if (next !== r) updated++;
			} catch (e) {
				if (e instanceof NotConnectedError || (e instanceof LuminApiError && e.isAuthError)) throw e;
				failed++;
			}
		}
		return { updated, failed };
	}

	/** Downloads the signed PDF as a new vault file. The original is never touched. */
	async downloadSigned(record: TrackingRecord): Promise<TrackingRecord> {
		this.requireSigning();
		if (!canDownload(record.status) || !record.signatureRequestId) {
			throw new Error('A signed copy is available once everyone has signed.');
		}
		const bytes = await this.d.client.downloadSignedFile(record.signatureRequestId);
		const path = await saveSignedCopy(this.d.vault, this.d.settings().signedFolder, record.sourcePath, bytes);
		this.log('downloaded', record.sourcePath, path);
		return this.d.store.update(record.notePath, { signedCopyPath: path });
	}
}

/** The API returns epoch milliseconds as a number or a numeric string. */
function parseEpoch(v: string | number | undefined): number | null {
	if (v === undefined || v === null || v === '') return null;
	const n = typeof v === 'number' ? v : Number(v);
	if (Number.isFinite(n)) return n < 1e12 ? n * 1000 : n; // seconds -> ms
	const d = Date.parse(String(v));
	return Number.isNaN(d) ? null : d;
}
