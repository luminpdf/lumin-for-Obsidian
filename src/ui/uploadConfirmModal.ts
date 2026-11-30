import { type App, Modal, Setting } from 'obsidian';
import type { UploadPlan } from '../cloud/uploadGate';
import { formatBytes } from '../shared/paths';

/** The UploadGate's confirmation dialog. Resolves true only on an explicit click. */
export class UploadConfirmModal extends Modal {
	private resolved = false;

	constructor(
		app: App,
		private readonly plan: Readonly<UploadPlan>,
		private readonly resolve: (ok: boolean) => void,
	) {
		super(app);
	}

	static ask(app: App, plan: Readonly<UploadPlan>): Promise<boolean> {
		return new Promise((resolve) => new UploadConfirmModal(app, plan, resolve).open());
	}

	onOpen(): void {
		const p = this.plan;
		const { contentEl } = this;
		const signing = p.kind === 'sign';
		this.setTitle(signing ? 'Send for signature?' : 'Upload to Lumin?');

		const dl = contentEl.createEl('dl', { cls: 'lumin-modal-summary' });
		const item = (k: string, v: string): void => {
			dl.createEl('dt', { text: k });
			dl.createEl('dd', { text: v });
		};
		item('File', p.fileName);
		item('Size', formatBytes(p.size));
		item('Workspace', `${p.workspace.name} (${p.location === 'personal' ? 'personal documents' : 'workspace documents'})`);
		if (signing && p.title) item('Title', p.title);
		if (signing && p.expiresAt) item('Due', p.expiresAt.toLocaleDateString());

		const steps: string[] = [];
		if (p.uploadToWorkspace) steps.push('This file leaves your device and is uploaded to your Lumin workspace.');
		if (signing) {
			steps.push('A copy is sent to Lumin to create the signature request.');
			steps.push(
				p.signingOrder
					? 'Lumin emails the signers below, one group at a time in the order shown.'
					: 'Lumin emails every signer below now.',
			);
		}
		const ul = contentEl.createEl('ul');
		for (const s of steps) ul.createEl('li', { text: s });

		if (signing) {
			contentEl.createDiv({ text: `Recipients (${p.recipients.length})`, cls: 'setting-item-name' });
			const list = contentEl.createEl('ol', { cls: 'lumin-recipients' });
			for (const r of [...p.recipients].sort((a, b) => a.order - b.order)) {
				list.createEl('li', { text: `${r.name} <${r.email}>${p.signingOrder ? ` (order ${r.order})` : ''}` });
			}
		}

		new Setting(contentEl)
			.addButton((b) => b.setButtonText('Cancel').onClick(() => this.finish(false)))
			.addButton((b) =>
				b
					.setButtonText(signing ? (p.uploadToWorkspace ? 'Upload and send' : 'Send') : 'Upload')
					.setCta()
					.onClick(() => this.finish(true)),
			);
	}

	private finish(ok: boolean): void {
		if (!this.resolved) {
			this.resolved = true;
			this.resolve(ok);
		}
		this.close();
	}

	onClose(): void {
		this.contentEl.empty();
		if (!this.resolved) {
			this.resolved = true;
			this.resolve(false);
		}
	}
}
