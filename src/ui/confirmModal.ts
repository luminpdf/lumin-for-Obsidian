import { type App, Modal, Setting } from 'obsidian';

/** A plain yes/no dialog for non-upload actions such as canceling a request. */
export class ConfirmModal extends Modal {
	private answered = false;

	constructor(
		app: App,
		private readonly title: string,
		private readonly message: string,
		private readonly confirmText: string,
		private readonly resolve: (ok: boolean) => void,
	) {
		super(app);
	}

	static ask(app: App, title: string, message: string, confirmText: string): Promise<boolean> {
		return new Promise((resolve) => new ConfirmModal(app, title, message, confirmText, resolve).open());
	}

	onOpen(): void {
		this.setTitle(this.title);
		this.contentEl.createEl('p', { text: this.message });
		new Setting(this.contentEl)
			.addButton((b) => b.setButtonText('Back').onClick(() => this.finish(false)))
			.addButton((b) =>
				b
					.setButtonText(this.confirmText)
					.setClass('mod-warning')
					.onClick(() => this.finish(true)),
			);
	}

	private finish(ok: boolean): void {
		if (!this.answered) {
			this.answered = true;
			this.resolve(ok);
		}
		this.close();
	}

	onClose(): void {
		this.contentEl.empty();
		if (!this.answered) {
			this.answered = true;
			this.resolve(false);
		}
	}
}
