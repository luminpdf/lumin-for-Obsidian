import { Plugin, TAbstractFile, TFile, type WorkspaceLeaf } from 'obsidian';
import { ObsidianVaultPort } from './local/obsidianVaultPort';
import { listPdfs } from './local/pdfIndex';
import { TrackingStore } from './local/trackingStore';
import { type LuminSettings, sanitizeSettings } from './settings';
import { LuminSettingTab } from './ui/settingsTab';
import { LuminView, VIEW_TYPE_LUMIN, type ViewHost } from './ui/luminView';

export default class LuminPlugin extends Plugin {
	settings!: LuminSettings;
	vaultPort!: ObsidianVaultPort;
	store!: TrackingStore;

	async onload(): Promise<void> {
		this.settings = sanitizeSettings(await this.loadData());
		this.vaultPort = new ObsidianVaultPort(this.app);
		this.store = new TrackingStore(this.vaultPort, () => this.settings.trackingFolder);

		this.registerView(VIEW_TYPE_LUMIN, (leaf) => new LuminView(leaf, this.viewHost()));
		this.addRibbonIcon('file-signature', 'Open Lumin panel', () => void this.activateView());
		this.addSettingTab(new LuminSettingTab(this.app, this));

		this.addCommand({
			id: 'open-panel',
			name: 'Open panel',
			callback: () => void this.activateView(),
		});

		this.app.workspace.onLayoutReady(async () => {
			await this.store.load();
			this.registerEvent(this.app.vault.on('rename', (f, old) => void this.store.handleRename(f.path, old)));
			this.registerEvent(this.app.vault.on('delete', (f) => void this.store.handleDelete(f.path)));
			this.registerEvent(this.app.vault.on('create', (f) => void this.store.handleCreate(f.path)));
		});
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	/** Reload tracking notes after the tracking folder setting changes. */
	async reloadTracking(): Promise<void> {
		await this.store.load();
	}

	protected viewHost(): ViewHost {
		return {
			store: this.store,
			listPdfs: () => listPdfs(this.vaultPort),
			isConnected: () => false,
			actions: {
				openFile: (path) => void this.openFile(path),
			},
			panelOpened: () => {},
			panelClosed: () => {},
			onVaultChange: (cb) => {
				const handler = (f: TAbstractFile): void => {
					if (f instanceof TFile && f.extension === 'pdf') cb();
				};
				const refs = [
					this.app.vault.on('create', handler),
					this.app.vault.on('delete', handler),
					this.app.vault.on('rename', handler),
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
