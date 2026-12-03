import { type App, Modal, Setting } from 'obsidian';

export interface ConfirmOptions {
	cancelText?: string;
	/** Style the confirm button as the main action instead of a warning. */
	cta?: boolean;
}

/** A plain yes/no dialog for non-upload actions such as canceling a request. */
export class ConfirmModal extends Modal {
	private answered = false;

	constructor(
		app: App,
		private readonly title: string,
		private readonly message: string,
		private readonly confirmText: string,
		private readonly resolve: (ok: boolean) => void,
		private readonly opts: ConfirmOptions = {},
	) {
		super(app);
	}

	static ask(app: App, title: string, message: string, confirmText: string, opts: ConfirmOptions = {}): Promise<boolean> {
		return new Promise((resolve) => new ConfirmModal(app, title, message, confirmText, resolve, opts).open());
	}

	onOpen(): void {
		this.setTitle(this.title);
		this.contentEl.createEl('p', { text: this.message });
		new Setting(this.contentEl)
			.addButton((b) => b.setButtonText(this.opts.cancelText ?? 'Back').onClick(() => this.finish(false)))
			.addButton((b) => {
				b.setButtonText(this.confirmText).onClick(() => this.finish(true));
				if (this.opts.cta) b.setCta();
				else b.setClass('mod-warning');
			});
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
