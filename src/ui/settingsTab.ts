import { type App, PluginSettingTab, Setting, normalizePath } from 'obsidian';
import type LuminPlugin from '../main';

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

		new Setting(containerEl).setName('Files').setHeading();

		new Setting(containerEl)
			.setName('Tracking folder')
			.setDesc('Tracking notes for documents in your Lumin workspace are kept here.')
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
			.setDesc('Downloaded signed copies are saved here as new files. Originals are never overwritten.')
			.addText((t) =>
				t.setValue(s.signedFolder).onChange(async (v) => {
					s.signedFolder = normalizePath(v.trim() || 'Lumin/Signed');
					await this.plugin.saveSettings();
				}),
			);
	}
}
