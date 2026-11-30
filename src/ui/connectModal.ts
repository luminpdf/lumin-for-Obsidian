import { type App, Modal, Setting } from 'obsidian';
import { describeError } from '../cloud/errors';
import type { CachedWorkspace } from '../settings';

/** Asks for an API key, verifies it, and only then stores it (via `connect`). */
export class ConnectModal extends Modal {
	private key = '';

	constructor(
		app: App,
		private readonly connect: (key: string) => Promise<CachedWorkspace>,
		private readonly onConnected: (ws: CachedWorkspace) => void,
	) {
		super(app);
	}

	onOpen(): void {
		const { contentEl } = this;
		this.setTitle('Connect Lumin account');
		contentEl.createEl('p', {
			text: 'Paste a Lumin API key. In Lumin, open Settings, then Developer settings, then API keys. Only workspace owners can create keys.',
		});
		contentEl.createEl('p', {
			cls: 'setting-item-description',
			text: 'The key is stored in Obsidian secret storage on this device, never in your vault.',
		});
		const error = contentEl.createDiv({ cls: 'lumin-form-error' });
		let submit: () => Promise<void> = async () => {};

		new Setting(contentEl).setName('API key').addText((t) => {
			t.inputEl.type = 'password';
			t.inputEl.autocomplete = 'off';
			t.inputEl.addEventListener('keydown', (e) => {
				if (e.key === 'Enter') void submit();
			});
			t.onChange((v) => (this.key = v));
		});

		new Setting(contentEl)
			.addButton((b) => b.setButtonText('Cancel').onClick(() => this.close()))
			.addButton((b) => {
				b.setButtonText('Connect').setCta();
				submit = async () => {
					if (this.key.trim() === '') {
						error.setText('Enter an API key.');
						return;
					}
					b.setDisabled(true).setButtonText('Checking...');
					error.setText('');
					try {
						const ws = await this.connect(this.key);
						this.onConnected(ws);
						this.close();
					} catch (e) {
						error.setText(describeError(e));
						b.setDisabled(false).setButtonText('Connect');
					}
				};
				b.onClick(() => void submit());
			});
	}

	onClose(): void {
		this.key = '';
		this.contentEl.empty();
	}
}
