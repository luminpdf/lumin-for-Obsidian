import { type App, Notice, PluginSettingTab, Setting, type SettingDefinitionItem, normalizePath } from 'obsidian';
import { describeError } from '../cloud/errors';
import { BASE_URLS } from '../cloud/luminClient';
import type LuminPlugin from '../main';
import { FEATURES } from '../shared/features';
import {
	DEFAULT_SETTINGS,
	type LuminSettings,
	MIN_POLL_MINUTES,
	type UploadDestination,
	defaultDestination,
	destinationKey,
	destinationLabel,
} from '../settings';

type Key = 'environment' | 'uploadLocation' | 'confirmShareUploads' | 'pollMinutes' | 'trackingFolder' | 'signedFolder';

const TEXT = {
	server: { name: 'Server', desc: 'Use the sandbox only with a sandbox API key, for testing.' },
	location: {
		name: 'Default upload location',
		desc: 'Preselected when you upload. You can pick another place, including a Space, in the upload confirmation.',
	},
	confirm: {
		name: 'Confirm before uploading',
		desc: FEATURES.signing
			? 'Ask before uploading a file. Sending for signature always asks, because it emails other people.'
			: 'Ask before uploading a file. Exports, new versions and files uploaded before always ask.',
	},
	poll: {
		name: 'Status check interval',
		desc: 'Minutes between status checks while the Lumin panel is open. Checks run only for requests out for signature.',
	},
	tracking: {
		name: 'Tracking folder',
		desc: 'A tracking note for each PDF you upload to Lumin is kept here, with a README that explains them.',
	},
	signed: { name: 'Signed copies folder', desc: 'Signed copies are saved here as new files. Originals are never overwritten.' },
};

const SERVER_OPTIONS: Record<string, string> = {
	production: `Production (${new URL(BASE_URLS.production).host})`,
	sandbox: `Sandbox (${new URL(BASE_URLS.sandbox).host})`,
};

function asText(v: unknown): string {
	return typeof v === 'string' ? v.trim() : '';
}

/**
 * Settings tab. Uses declarative definitions on Obsidian 1.13+ (searchable)
 * and falls back to `display()` on 1.11.4–1.12.
 */
export class LuminSettingTab extends PluginSettingTab {
	constructor(
		app: App,
		private readonly plugin: LuminPlugin,
	) {
		super(app, plugin);
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		return [
			{
				type: 'group',
				heading: 'Account',
				items: [
					{ name: 'Connection', aliases: ['API key', 'connect', 'disconnect'], render: (setting) => this.renderConnection(setting) },
					{ ...TEXT.server, control: { type: 'dropdown', key: 'environment', options: SERVER_OPTIONS } },
				],
			},
			{
				type: 'group',
				heading: 'Uploads',
				items: [
					{ ...TEXT.location, aliases: ['space', 'save uploads to'], render: (setting) => this.renderLocation(setting) },
					{ ...TEXT.confirm, control: { type: 'toggle', key: 'confirmShareUploads' } },
					// Status checks and signed copies belong to signing, which is off (D-28).
					...(FEATURES.signing
						? [{ ...TEXT.poll, control: { type: 'number' as const, key: 'pollMinutes', min: MIN_POLL_MINUTES, step: 1 } }]
						: []),
				],
			},
			{
				type: 'group',
				heading: 'Files',
				items: [
					{ ...TEXT.tracking, control: { type: 'folder', key: 'trackingFolder', placeholder: DEFAULT_SETTINGS.trackingFolder } },
					...(FEATURES.signing
						? [{ ...TEXT.signed, control: { type: 'folder' as const, key: 'signedFolder', placeholder: DEFAULT_SETTINGS.signedFolder } }]
						: []),
				],
			},
		];
	}

	getControlValue(key: string): unknown {
		return this.plugin.settings[key as keyof LuminSettings];
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		await this.apply(key as Key, value);
	}

	/** Validates and persists one setting, then runs its side effects. */
	private async apply(key: Key, value: unknown): Promise<void> {
		const s = this.plugin.settings;
		switch (key) {
			case 'environment':
				s.environment = value === 'sandbox' ? 'sandbox' : 'production';
				s.workspace = null; // the cached workspace belongs to the other server
				break;
			case 'uploadLocation': {
				const picked = this.locationChoices().find((d) => destinationKey(d) === value);
				if (picked?.type === 'space' && picked.space) {
					s.uploadLocation = 'space';
					s.defaultSpace = { ...picked.space };
				} else {
					s.uploadLocation = picked?.type === 'personal' ? 'personal' : 'workspace';
				}
				break;
			}
			case 'confirmShareUploads':
				s.confirmShareUploads = value === true;
				break;
			case 'pollMinutes': {
				const n = Number(value);
				if (!Number.isFinite(n)) return;
				s.pollMinutes = Math.max(MIN_POLL_MINUTES, Math.round(n));
				break;
			}
			case 'trackingFolder': {
				const next = normalizePath(asText(value) || DEFAULT_SETTINGS.trackingFolder);
				if (next === s.trackingFolder) return;
				s.trackingFolder = next;
				await this.plugin.saveSettings();
				await this.plugin.reloadTracking();
				return;
			}
			case 'signedFolder':
				s.signedFolder = normalizePath(asText(value) || DEFAULT_SETTINGS.signedFolder);
				break;
		}
		await this.plugin.saveSettings();
		if (key === 'pollMinutes' || key === 'environment') this.plugin.restartPolling();
	}

	/** Workspace, personal documents, the saved default Space and any Spaces loaded this session. */
	private locationChoices(): UploadDestination[] {
		const s = this.plugin.settings;
		const out: UploadDestination[] = [{ type: 'workspace' }, { type: 'personal' }];
		const spaces = this.plugin.cloud.knownSpaces();
		if (s.defaultSpace && !spaces.some((sp) => sp.id === s.defaultSpace?.id)) spaces.unshift(s.defaultSpace);
		for (const sp of spaces) out.push({ type: 'space', space: sp });
		return out;
	}

	/**
	 * The default location row. Spaces are loaded only when the user clicks
	 * "Load spaces" (or when an upload confirmation fetched them earlier).
	 */
	private renderLocation(setting: Setting): void {
		const draw = (): void => {
			setting.controlEl.empty();
			const current = destinationKey(defaultDestination(this.plugin.settings));
			setting.addDropdown((d) => {
				for (const c of this.locationChoices()) d.addOption(destinationKey(c), destinationLabel(c));
				d.setValue(current).onChange(async (v) => {
					await this.apply('uploadLocation', v);
				});
			});
			if (!this.plugin.cloud.isConnected()) return;
			setting.addExtraButton((b) =>
				b
					.setIcon('refresh-cw')
					.setTooltip('Load spaces')
					.onClick(async () => {
						try {
							const spaces = await this.plugin.cloud.listSpaces(true);
							new Notice(spaces.length === 0 ? 'No Spaces in this workspace.' : `Found ${spaces.length} Space${spaces.length === 1 ? '' : 's'}.`);
						} catch (e) {
							new Notice(describeError(e));
						} finally {
							draw();
						}
					}),
			);
		};
		draw();
	}

	/** The connection row redraws itself, so it works in both rendering modes. */
	private renderConnection(setting: Setting): void {
		const draw = (): void => {
			const connected = this.plugin.cloud.isConnected();
			const ws = this.plugin.settings.workspace;
			setting.controlEl.empty();
			setting.setDesc(
				connected
					? `Connected${ws ? ` to ${ws.name}` : ''}. The API key is kept in Obsidian secret storage on this device.`
					: 'Not connected. Nothing is sent to Lumin until you connect and choose to upload a file.',
			);
			if (!connected) {
				setting.addButton((b) =>
					b
						.setButtonText('Connect')
						.setCta()
						.onClick(() => this.plugin.openConnectModal(draw)),
				);
				return;
			}
			setting.addButton((b) =>
				b.setButtonText('Test connection').onClick(async () => {
					b.setDisabled(true);
					try {
						const w = await this.plugin.cloud.testConnection();
						new Notice(`Connected to ${w.name}.`);
					} catch (e) {
						new Notice(describeError(e));
					} finally {
						draw();
					}
				}),
			);
			setting.addButton((b) =>
				b
					.setButtonText('Disconnect')
					.setClass('mod-warning')
					.onClick(async () => {
						await this.plugin.disconnect();
						draw();
					}),
			);
		};
		draw();
	}

	/** Fallback for Obsidian versions before 1.13 (no declarative settings). */
	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		const s = this.plugin.settings;

		new Setting(containerEl).setName('Account').setHeading();
		this.renderConnection(new Setting(containerEl).setName('Connection'));
		new Setting(containerEl)
			.setName(TEXT.server.name)
			.setDesc(TEXT.server.desc)
			.addDropdown((d) => d.addOptions(SERVER_OPTIONS).setValue(s.environment).onChange((v) => this.apply('environment', v)));

		new Setting(containerEl).setName('Uploads').setHeading();
		this.renderLocation(new Setting(containerEl).setName(TEXT.location.name).setDesc(TEXT.location.desc));
		new Setting(containerEl)
			.setName(TEXT.confirm.name)
			.setDesc(TEXT.confirm.desc)
			.addToggle((t) => t.setValue(s.confirmShareUploads).onChange((v) => this.apply('confirmShareUploads', v)));
		if (FEATURES.signing) {
			new Setting(containerEl)
				.setName(TEXT.poll.name)
				.setDesc(TEXT.poll.desc)
				.addText((t) => {
					t.inputEl.type = 'number';
					t.inputEl.min = String(MIN_POLL_MINUTES);
					t.setValue(String(s.pollMinutes)).onChange((v) => this.apply('pollMinutes', v));
				});
		}

		new Setting(containerEl).setName('Files').setHeading();
		new Setting(containerEl)
			.setName(TEXT.tracking.name)
			.setDesc(TEXT.tracking.desc)
			.addText((t) => t.setValue(s.trackingFolder).onChange((v) => this.apply('trackingFolder', v)));
		if (FEATURES.signing) {
			new Setting(containerEl)
				.setName(TEXT.signed.name)
				.setDesc(TEXT.signed.desc)
				.addText((t) => t.setValue(s.signedFolder).onChange((v) => this.apply('signedFolder', v)));
		}
	}
}
