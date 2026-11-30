import { type App, Notice, PluginSettingTab, Setting, normalizePath } from 'obsidian';
import { describeError } from '../cloud/errors';
import { BASE_URLS } from '../cloud/luminClient';
import type LuminPlugin from '../main';
import { MIN_POLL_MINUTES } from '../settings';

export class LuminSettingTab extends PluginSettingTab {
	constructor(
		app: App,
		private readonly plugin: LuminPlugin,
	) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		const s = this.plugin.settings;
		const cloud = this.plugin.cloud;
		const connected = cloud.isConnected();

		new Setting(containerEl).setName('Account').setHeading();

		const status = new Setting(containerEl)
			.setName('Connection')
			.setDesc(
				connected
					? `Connected${s.workspace ? ` to ${s.workspace.name}` : ''}. The API key is kept in Obsidian secret storage.`
					: 'Not connected. Nothing is sent to Lumin until you connect and choose to share or send a file.',
			);
		if (connected) {
			status
				.addButton((b) =>
					b.setButtonText('Test connection').onClick(async () => {
						b.setDisabled(true);
						try {
							const ws = await cloud.testConnection();
							new Notice(`Connected to ${ws.name}.`);
						} catch (e) {
							new Notice(describeError(e));
						} finally {
							b.setDisabled(false);
							this.display();
						}
					}),
				)
				.addButton((b) =>
					b
						.setButtonText('Disconnect')
						.setClass('mod-warning')
						.onClick(async () => {
							await this.plugin.disconnect();
							this.display();
						}),
				);
		} else {
			status.addButton((b) =>
				b
					.setButtonText('Connect')
					.setCta()
					.onClick(() => this.plugin.openConnectModal(() => this.display())),
			);
		}

		new Setting(containerEl)
			.setName('Server')
			.setDesc('Use the sandbox only with a sandbox API key, for testing.')
			.addDropdown((d) =>
				d
					.addOption('production', `Production (${new URL(BASE_URLS.production).host})`)
					.addOption('sandbox', `Sandbox (${new URL(BASE_URLS.sandbox).host})`)
					.setValue(s.environment)
					.onChange(async (v) => {
						s.environment = v === 'sandbox' ? 'sandbox' : 'production';
						s.workspace = null;
						await this.plugin.saveSettings();
						this.display();
					}),
			);

		new Setting(containerEl).setName('Uploads').setHeading();

		new Setting(containerEl)
			.setName('Save uploads to')
			.setDesc('Where shared documents are placed in Lumin.')
			.addDropdown((d) =>
				d
					.addOption('workspace', 'Workspace documents')
					.addOption('personal', 'My personal documents')
					.setValue(s.uploadLocation)
					.onChange(async (v) => {
						s.uploadLocation = v === 'personal' ? 'personal' : 'workspace';
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName('Confirm before sharing')
			.setDesc('Ask before uploading a file with "Share to workspace". Sending for signature always asks, because it emails other people.')
			.addToggle((t) =>
				t.setValue(s.confirmShareUploads).onChange(async (v) => {
					s.confirmShareUploads = v;
					await this.plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName('Status check interval')
			.setDesc('Minutes between status checks while the Lumin panel is open. Checks run only for requests out for signature.')
			.addText((t) => {
				t.inputEl.type = 'number';
				t.inputEl.min = String(MIN_POLL_MINUTES);
				t.setValue(String(s.pollMinutes)).onChange(async (v) => {
					const n = Number(v);
					if (!Number.isFinite(n)) return;
					s.pollMinutes = Math.max(MIN_POLL_MINUTES, Math.round(n));
					await this.plugin.saveSettings();
					this.plugin.restartPolling();
				});
			});

		new Setting(containerEl).setName('Files').setHeading();

		new Setting(containerEl)
			.setName('Tracking folder')
			.setDesc('A tracking note for each document in your Lumin workspace is kept here, with a Bases file listing them.')
			.addText((t) =>
				t.setValue(s.trackingFolder).onChange(async (v) => {
					const next = normalizePath(v.trim() || 'Lumin');
					if (next === s.trackingFolder) return;
					s.trackingFolder = next;
					await this.plugin.saveSettings();
					await this.plugin.reloadTracking();
				}),
			);

		new Setting(containerEl)
			.setName('Signed copies folder')
			.setDesc('Signed copies are saved here as new files. Originals are never overwritten.')
			.addText((t) =>
				t.setValue(s.signedFolder).onChange(async (v) => {
					s.signedFolder = normalizePath(v.trim() || 'Lumin/Signed');
					await this.plugin.saveSettings();
				}),
			);
	}
}
