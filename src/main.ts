import { Notice, Plugin, TAbstractFile, TFile, type WorkspaceLeaf } from 'obsidian';
import { CloudService } from './cloud/cloudService';
import { SecretStorageCredentials } from './cloud/credentials';
import { describeError } from './cloud/errors';
import { LuminClient } from './cloud/luminClient';
import { StatusPoller } from './cloud/statusPoller';
import { UploadGate } from './cloud/uploadGate';
import { canExportPdf } from './export/electronPdf';
import { PdfExporter } from './export/pdfExporter';
import { ObsidianVaultPort } from './local/obsidianVaultPort';
import { isPdfPath, listPdfs } from './local/pdfIndex';
import { TrackingStore } from './local/trackingStore';
import { type ActivityEntry, addActivity, lastUploadOf, renameInActivity } from './shared/activity';
import { FEATURES } from './shared/features';
import { STATE_LABEL, canCancel, canDownload, canRefresh, canSend, canShare } from './shared/state';
import type { TrackingRecord } from './shared/types';
import { type LuminSettings, sanitizeSettings } from './settings';
import { ConfirmModal } from './ui/confirmModal';
import { ConnectModal } from './ui/connectModal';
import { ExportPdfModal } from './ui/exportPdfModal';
import { LuminView, VIEW_TYPE_LUMIN, type ViewHost } from './ui/luminView';
import { SendSignatureModal } from './ui/sendSignatureModal';
import { LuminSettingTab } from './ui/settingsTab';
import { UploadConfirmModal } from './ui/uploadConfirmModal';

export default class LuminPlugin extends Plugin {
	settings!: LuminSettings;
	vaultPort!: ObsidianVaultPort;
	store!: TrackingStore;
	client!: LuminClient;
	cloud!: CloudService;
	poller!: StatusPoller;

	async onload(): Promise<void> {
		this.settings = sanitizeSettings(await this.loadData());
		this.vaultPort = new ObsidianVaultPort(this.app);
		this.store = new TrackingStore(this.vaultPort, () => this.settings.trackingFolder);

		const credentials = SecretStorageCredentials.fromApp(this.app);
		this.client = new LuminClient({
			apiKey: () => credentials.getApiKey(),
			environment: () => this.settings.environment,
		});
		const gate = new UploadGate(
			(plan) => UploadConfirmModal.ask(this.app, plan),
			() => ({ confirmShareUploads: this.settings.confirmShareUploads }),
		);
		this.cloud = new CloudService({
			client: this.client,
			gate,
			credentials,
			store: this.store,
			vault: this.vaultPort,
			settings: () => this.settings,
			saveSettings: () => this.saveSettings(),
			log: (e) => this.logActivity(e),
			lastUpload: (path) => lastUploadOf(this.settings.activity, path),
			signingEnabled: () => FEATURES.signing,
		});

		this.poller = new StatusPoller({
			isConnected: () => this.cloud.isConnected(),
			pendingCount: () => this.cloud.pendingRecords().length,
			refreshAll: () => this.cloud.refreshAll(),
			intervalMinutes: () => this.settings.pollMinutes,
			onAuthFailure: (e) => new Notice(describeError(e)),
			setInterval: (fn, ms) => window.setInterval(fn, ms),
			clearInterval: (id) => window.clearInterval(id),
		});

		this.registerView(VIEW_TYPE_LUMIN, (leaf) => new LuminView(leaf, this.viewHost()));
		this.addRibbonIcon('file-signature', 'Open Lumin panel', () => void this.activateView());
		this.addSettingTab(new LuminSettingTab(this.app, this));
		this.registerCommands();
		this.registerFileMenu();

		this.app.workspace.onLayoutReady(async () => {
			await this.store.load();
			this.registerEvent(
				this.app.vault.on('rename', (f, old) => {
					void this.store.handleRename(f.path, old);
					const moved = renameInActivity(this.settings.activity, old, f.path);
					if (moved) {
						this.settings.activity = moved;
						void this.saveSettings();
					}
				}),
			);
			this.registerEvent(this.app.vault.on('delete', (f) => void this.onDelete(f.path)));
			this.registerEvent(this.app.vault.on('create', (f) => void this.store.handleCreate(f.path)));
		});
	}

	onunload(): void {
		this.poller.stop();
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	async reloadTracking(): Promise<void> {
		await this.store.load();
	}

	/** A deleted tracking note makes its PDF Local again; say that the copy in Lumin stays. */
	private async onDelete(path: string): Promise<void> {
		const dropped = await this.store.handleDelete(path);
		if (dropped && !dropped.sourceMissing) {
			new Notice(`Tracking note deleted. "${dropped.sourcePath.split('/').pop() ?? dropped.sourcePath}" now shows as Local. Its copy in Lumin wasn't deleted.`);
		}
	}

	restartPolling(): void {
		this.poller.restart();
	}

	// ---- commands ------------------------------------------------------------

	private registerCommands(): void {
		this.addCommand({ id: 'open-panel', name: 'Open panel', callback: () => void this.activateView() });

		this.addCommand({
			id: 'export-to-pdf',
			name: 'Export note to PDF',
			checkCallback: (checking) => {
				const f = this.app.workspace.getActiveFile();
				if (!f || f.extension !== 'md' || !canExportPdf()) return false;
				if (!checking) this.exportPdf(f);
				return true;
			},
		});

		this.addCommand({
			id: 'connect-account',
			name: 'Connect account',
			callback: () => this.openConnectModal(),
		});

		this.addCommand({
			id: 'disconnect-account',
			name: 'Disconnect account',
			checkCallback: (checking) => {
				if (!this.cloud.isConnected()) return false;
				if (!checking) void this.disconnect();
				return true;
			},
		});

		this.addCommand({
			id: 'share-to-workspace',
			name: 'Upload PDF',
			checkCallback: (checking) => {
				const path = this.activePdfPath();
				if (!path || !canShare(this.store.stateOf(path))) return false;
				if (!checking) void this.share(path);
				return true;
			},
		});

		if (FEATURES.signing) this.registerSigningCommands();

		this.addCommand({
			id: 'open-in-lumin',
			name: 'Open document on the web',
			checkCallback: (checking) => {
				const r = this.activeRecord();
				if (!r?.url) return false;
				if (!checking) this.openInLumin(r);
				return true;
			},
		});
	}

	/** Send, cancel, refresh and download. Registered only while signing is on (D-28). */
	private registerSigningCommands(): void {
		this.addCommand({
			id: 'send-for-signature',
			name: 'Send for signature',
			checkCallback: (checking) => {
				const path = this.activePdfPath();
				if (!path || !canSend(this.store.stateOf(path))) return false;
				if (!checking) void this.send(path);
				return true;
			},
		});

		this.addCommand({
			id: 'cancel-signature-request',
			name: 'Cancel signature request',
			checkCallback: (checking) => {
				const r = this.activeRecord();
				if (!r || !canCancel(r.status)) return false;
				if (!checking) void this.cancel(r);
				return true;
			},
		});

		this.addCommand({
			id: 'refresh-status',
			name: 'Refresh status',
			checkCallback: (checking) => {
				if (!this.cloud.isConnected()) return false;
				if (!checking) {
					const r = this.activeRecord();
					void (r && canRefresh(r.status) ? this.refresh(r) : this.refreshAll());
				}
				return true;
			},
		});

		this.addCommand({
			id: 'download-signed-copy',
			name: 'Download signed copy',
			checkCallback: (checking) => {
				const r = this.activeRecord();
				if (!r || !canDownload(r.status)) return false;
				if (!checking) void this.download(r);
				return true;
			},
		});
	}

	private registerFileMenu(): void {
		this.registerEvent(
			this.app.workspace.on('file-menu', (menu, file) => {
				if (file instanceof TFile && file.extension === 'md' && canExportPdf()) {
					menu.addItem((i) =>
						i
							.setTitle('Export to PDF (Advanced)')
							.setIcon('file-output')
							.onClick(() => this.exportPdf(file)),
					);
					return;
				}
				if (!(file instanceof TFile) || file.extension.toLowerCase() !== 'pdf') return;
				const state = this.store.stateOf(file.path);
				if (canShare(state)) {
					menu.addItem((i) =>
						i
							.setTitle('Upload to Lumin')
							.setIcon('upload-cloud')
							.onClick(() => void this.share(file.path)),
					);
				}
				if (FEATURES.signing && canSend(state)) {
					menu.addItem((i) =>
						i
							.setTitle('Send for signature with Lumin')
							.setIcon('pen-line')
							.onClick(() => void this.send(file.path)),
					);
				}
			}),
		);
	}

	/** The active PDF, or the PDF tracked by the active tracking note. */
	private activePdfPath(): string | null {
		const f = this.app.workspace.getActiveFile();
		if (!f) return null;
		if (isPdfPath(f.path)) return f.path;
		const r = this.store.forNote(f.path);
		return r && !r.sourceMissing ? r.sourcePath : null;
	}

	private activeRecord(): TrackingRecord | undefined {
		const f = this.app.workspace.getActiveFile();
		return f ? this.store.resolve(f.path) : undefined;
	}

	// ---- actions -------------------------------------------------------------

	private async run<T>(fn: () => Promise<T>): Promise<T | undefined> {
		try {
			return await fn();
		} catch (e) {
			new Notice(describeError(e));
			return undefined;
		}
	}

	openConnectModal(after?: () => void): void {
		new ConnectModal(
			this.app,
			(key) => this.cloud.connect(key),
			(ws) => {
				new Notice(`Connected to ${ws.name}.`);
				this.poller.resume();
				this.refreshViews();
				after?.();
			},
		).open();
	}

	async disconnect(): Promise<void> {
		await this.cloud.disconnect();
		this.restartPolling();
		this.refreshViews();
		new Notice('Disconnected from Lumin. The API key was removed from this device.');
	}

	/** Export to PDF (Local only). Afterwards, offers to share the new PDF to Lumin. */
	exportPdf(file: TFile): void {
		new ExportPdfModal(
			this.app,
			file,
			new PdfExporter(this.app),
			this.settings.exportOptions,
			(o) => {
				this.settings.exportOptions = o;
				void this.saveSettings();
			},
			(path) => {
				this.logActivity({ at: new Date().toISOString(), kind: 'exported', path });
				void this.afterExport(path);
			},
		).open();
	}

	/** Adds an Activity entry, saves it and redraws the panel. */
	logActivity(entry: ActivityEntry): void {
		this.settings.activity = addActivity(this.settings.activity, entry);
		void this.saveSettings();
		this.refreshViews();
	}

	/** After an export: ask whether to share the new PDF, in a modal. */
	private async afterExport(path: string): Promise<void> {
		if (!this.cloud.isConnected()) {
			const connect = await ConfirmModal.ask(
				this.app,
				'Upload to Lumin?',
				`Your PDF was saved to ${path}. Connect your Lumin account to upload it, or upload it later from the Lumin panel.`,
				'Connect and upload',
				{ cancelText: 'Not now', cta: true },
			);
			if (connect) this.openConnectModal(() => void this.share(path, { afterExport: true }));
			return;
		}
		await this.share(path, { afterExport: true });
	}

	/** Upload from the panel: connect first if needed, then the usual confirmation. */
	upload(path: string): void {
		if (!this.cloud.isConnected()) {
			this.openConnectModal(() => void this.share(path));
			return;
		}
		void this.share(path);
	}

	async share(path: string, opts: { afterExport?: boolean } = {}): Promise<void> {
		const r = await this.run(() => this.cloud.share(path, opts));
		if (r) new Notice(`Uploaded to ${this.settings.workspace?.name ?? 'Lumin'}.`);
	}

	/** Upload an edited, already uploaded PDF as a new Lumin document (connects first if needed). */
	newVersion(record: TrackingRecord): void {
		const go = async (): Promise<void> => {
			const current = this.store.forNote(record.notePath) ?? record;
			const r = await this.run(() => this.cloud.uploadNewVersion(current));
			if (r === 'unchanged') new Notice('No changes found: the file matches the copy in Lumin.');
			else if (r) new Notice('Uploaded a new version to Lumin.');
		};
		if (!this.cloud.isConnected()) {
			this.openConnectModal(() => void go());
			return;
		}
		void go();
	}

	async send(path: string): Promise<void> {
		if (!this.cloud.isConnected()) {
			new Notice('Connect your Lumin account first (command: "Connect account").');
			return;
		}
		const state = this.store.stateOf(path);
		const form = await SendSignatureModal.ask(this.app, path.split('/').pop() ?? path, state === 'local');
		if (!form) return;
		const r = await this.run(() => this.cloud.sendForSignature(path, form));
		if (r) {
			new Notice(`Sent for signature to ${form.signers.length} ${form.signers.length === 1 ? 'signer' : 'signers'}.`);
			this.restartPolling();
		}
	}

	async cancel(r: TrackingRecord): Promise<void> {
		const ok = await ConfirmModal.ask(
			this.app,
			'Cancel signature request?',
			`Signers will no longer be able to sign "${r.title ?? r.sourcePath}". This can't be undone.`,
			'Cancel request',
		);
		if (!ok) return;
		const updated = await this.run(() => this.cloud.cancel(r));
		if (updated) new Notice('Signature request canceled.');
	}

	async refresh(r: TrackingRecord): Promise<void> {
		const next = await this.run(() => this.cloud.refresh(r));
		if (next) new Notice(next.status === r.status ? 'Status is unchanged.' : `Status: ${STATE_LABEL[next.status].toLowerCase()}.`);
	}

	async refreshAll(): Promise<void> {
		const pending = this.cloud.pendingRecords().length;
		if (pending === 0) {
			new Notice('No documents are out for signature.');
			return;
		}
		const res = await this.run(() => this.cloud.refreshAll());
		if (res) {
			const parts = [`Checked ${pending} ${pending === 1 ? 'request' : 'requests'}`, `${res.updated} updated`];
			if (res.failed > 0) parts.push(`${res.failed} failed`);
			new Notice(`${parts.join(', ')}.`);
		}
	}

	async download(r: TrackingRecord): Promise<void> {
		const next = await this.run(() => this.cloud.downloadSigned(r));
		if (next?.signedCopyPath) {
			new Notice(`Signed copy saved to ${next.signedCopyPath}.`);
			await this.openFile(next.signedCopyPath);
		}
	}

	openInLumin(r: TrackingRecord): void {
		if (r.url?.startsWith('https://')) window.open(r.url);
	}

	// ---- view ----------------------------------------------------------------

	private refreshViews(): void {
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_LUMIN)) {
			if (leaf.view instanceof LuminView) leaf.view.refreshView();
		}
	}

	protected viewHost(): ViewHost {
		return {
			store: this.store,
			listPdfs: () => listPdfs(this.vaultPort),
			isConnected: () => this.cloud.isConnected(),
			activity: () => this.settings.activity,
			clearActivity: () => {
				this.settings.activity = [];
				void this.saveSettings();
				this.refreshViews();
			},
			actions: {
				openFile: (path) => void this.openFile(path),
				upload: (path) => this.upload(path),
				view: (r) => this.openInLumin(r),
				newVersion: (r) => this.newVersion(r),
				// Without these the panel shows no signing action (D-28).
				...(FEATURES.signing
					? {
							send: (path: string) => void this.send(path),
							cancel: (r: TrackingRecord) => void this.cancel(r),
							refresh: (r: TrackingRecord) => void this.refresh(r),
							refreshAll: () => void this.refreshAll(),
							download: (r: TrackingRecord) => void this.download(r),
						}
					: {}),
			},
			panelOpened: () => this.poller.panelOpened(),
			panelClosed: () => this.poller.panelClosed(),
			onVaultChange: (cb) => {
				const handler = (f: TAbstractFile): void => {
					if (f instanceof TFile && f.extension.toLowerCase() === 'pdf') cb();
				};
				const refs = [
					this.app.vault.on('create', handler),
					this.app.vault.on('delete', handler),
					this.app.vault.on('rename', handler),
					this.app.vault.on('modify', handler),
				];
				return () => refs.forEach((r) => this.app.vault.offref(r));
			},
		};
	}

	async openFile(path: string): Promise<void> {
		const file = this.app.vault.getFileByPath(path);
		if (file) await this.app.workspace.getLeaf(false).openFile(file);
	}

	async activateView(): Promise<void> {
		const { workspace } = this.app;
		let leaf: WorkspaceLeaf | null = workspace.getLeavesOfType(VIEW_TYPE_LUMIN)[0] ?? null;
		if (!leaf) {
			leaf = workspace.getRightLeaf(false);
			if (!leaf) return;
			await leaf.setViewState({ type: VIEW_TYPE_LUMIN, active: true });
		}
		await workspace.revealLeaf(leaf);
	}
}
