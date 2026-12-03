import { type App, Modal, Setting } from 'obsidian';
import type { UploadPlan } from '../cloud/uploadGate';
import { formatBytes } from '../shared/paths';
import { type UploadDestination, destinationKey, destinationLabel } from '../settings';

/**
 * The UploadGate's confirmation dialog. Resolves only on an explicit click:
 * false on cancel, true to upload as shown, or the destination picked in
 * "Save to" when it differs from the default.
 */
export class UploadConfirmModal extends Modal {
	private resolved = false;
	private chosen: UploadDestination;

	constructor(
		app: App,
		private readonly plan: Readonly<UploadPlan>,
		private readonly resolve: (answer: boolean | UploadDestination) => void,
	) {
		super(app);
		this.chosen = plan.destination;
	}

	static ask(app: App, plan: Readonly<UploadPlan>): Promise<boolean | UploadDestination> {
		return new Promise((resolve) => new UploadConfirmModal(app, plan, resolve).open());
	}

	onOpen(): void {
		const p = this.plan;
		const { contentEl } = this;
		const signing = p.kind === 'sign';
		const afterExport = p.context === 'export';
		const newVersion = p.context === 'newVersion';
		this.setTitle(signing ? 'Send for signature?' : afterExport ? 'Upload to Lumin?' : newVersion ? 'Upload new version?' : 'Upload to Lumin?');
		if (afterExport) {
			contentEl.createEl('p', {
				cls: 'lumin-modal-intro',
				text: `Your PDF was saved to ${p.filePath}. Upload it to Lumin now, or later from the Lumin panel.`,
			});
		}
		if (newVersion) {
			contentEl.createEl('p', {
				cls: 'lumin-modal-intro',
				text: 'This file changed since it was sent to Lumin. Lumin can\'t replace a document, so the current file is uploaded as a new document and the panel links to it. The previous document stays in Lumin; delete it there if you no longer need it.',
			});
		}

		if (p.previousUploadAt && !newVersion) {
			const ms = Date.parse(p.previousUploadAt);
			const when = Number.isFinite(ms) ? ` on ${new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}` : '';
			contentEl.createEl('p', {
				cls: 'lumin-modal-warning',
				text: `This file was uploaded before${when}. Uploading again creates another copy in Lumin.`,
			});
		}

		const dl = contentEl.createEl('dl', { cls: 'lumin-modal-summary' });
		const item = (k: string, v: string): void => {
			dl.createEl('dt', { text: k });
			dl.createEl('dd', { text: v });
		};
		item('File', p.fileName);
		item('Size', formatBytes(p.size));
		item('Workspace', p.workspace.name);
		if (p.uploadToWorkspace && p.destinationChoices.length === 0) item('Save to', destinationLabel(p.destination));
		if (signing && p.title) item('Title', p.title);
		if (signing && p.expiresAt) item('Due', p.expiresAt.toLocaleDateString());

		const steps: string[] = [];
		if (p.uploadToWorkspace) steps.push('A copy of this file is uploaded to Lumin. The file in your vault stays as it is.');
		if (signing) {
			steps.push('A copy is sent to Lumin to create the signature request.');
			steps.push(
				p.signingOrder
					? 'Lumin emails the signers below, one group at a time in the order shown.'
					: 'Lumin emails every signer below now.',
			);
		}
		if (p.uploadToWorkspace && p.destinationChoices.length > 0) {
			const byKey = new Map<string, UploadDestination>();
			for (const d of [p.destination, ...p.destinationChoices]) if (!byKey.has(destinationKey(d))) byKey.set(destinationKey(d), d);
			new Setting(contentEl)
				.setName('Save to')
				.setDesc('Where this file is placed in Lumin. The default comes from settings.')
				.addDropdown((dd) => {
					for (const [key, d] of byKey) dd.addOption(key, destinationLabel(d));
					dd.setValue(destinationKey(this.chosen)).onChange((key) => {
						this.chosen = byKey.get(key) ?? p.destination;
					});
				});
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
			.addButton((b) => b.setButtonText(afterExport ? 'Not now' : 'Cancel').onClick(() => this.finish(false)))
			.addButton((b) =>
				b
					.setButtonText(signing ? (p.uploadToWorkspace ? 'Upload and send' : 'Send') : 'Upload')
					.setCta()
					.onClick(() =>
						this.finish(destinationKey(this.chosen) === destinationKey(p.destination) ? true : this.chosen),
					),
			);
	}

	private finish(answer: boolean | UploadDestination): void {
		if (!this.resolved) {
			this.resolved = true;
			this.resolve(answer);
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
