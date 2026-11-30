import { type App, Modal, Setting, setIcon } from 'obsidian';
import { type SignatureForm, type ValidatedForm, defaultForm, validateForm } from '../shared/signatureForm';

/**
 * Collects the signature request details. Purely local: nothing is sent from
 * here. Submitting hands the form to the UploadGate, which asks for the final
 * confirmation.
 */
export class SendSignatureModal extends Modal {
	private readonly form: SignatureForm;
	private done = false;
	private signersEl!: HTMLElement;
	private errorEl!: HTMLElement;

	constructor(
		app: App,
		private readonly fileName: string,
		private readonly uploadFirst: boolean,
		private readonly resolve: (v: ValidatedForm | null) => void,
	) {
		super(app);
		this.form = defaultForm(fileName.replace(/\.pdf$/i, ''), new Date());
	}

	static ask(app: App, fileName: string, uploadFirst: boolean): Promise<ValidatedForm | null> {
		return new Promise((resolve) => new SendSignatureModal(app, fileName, uploadFirst, resolve).open());
	}

	onOpen(): void {
		const { contentEl } = this;
		this.setTitle('Send for signature');
		contentEl.createEl('p', {
			cls: 'setting-item-description',
			text: this.uploadFirst
				? `${this.fileName} is only on this device. Sending it uploads it to your Lumin workspace first. You'll confirm before anything is sent.`
				: `${this.fileName} is in your Lumin workspace. You'll confirm before anything is sent.`,
		});

		new Setting(contentEl).setName('Title').addText((t) =>
			t.setValue(this.form.title).onChange((v) => (this.form.title = v)),
		);

		new Setting(contentEl)
			.setName('Signing order')
			.setDesc('When on, signers are emailed one group at a time, in order.')
			.addToggle((t) =>
				t.setValue(this.form.signingOrder).onChange((v) => {
					this.form.signingOrder = v;
					this.renderSigners();
				}),
			);

		new Setting(contentEl).setName('Signers').setHeading();
		this.signersEl = contentEl.createDiv();
		this.renderSigners();
		new Setting(contentEl).addButton((b) =>
			b.setButtonText('Add signer').onClick(() => {
				const next = Math.max(0, ...this.form.signers.map((s) => s.order)) + 1;
				this.form.signers.push({ name: '', email: '', order: this.form.signingOrder ? next : 1 });
				this.renderSigners();
			}),
		);

		new Setting(contentEl).setName('Due date').addText((t) => {
			t.inputEl.type = 'date';
			t.setValue(this.form.dueDate).onChange((v) => (this.form.dueDate = v));
		});

		new Setting(contentEl)
			.setName('Email heading')
			.setDesc('Optional. Shown as the heading of the email Lumin sends to signers.')
			.addText((t) => t.setValue(this.form.emailHeading).onChange((v) => (this.form.emailHeading = v)));

		this.errorEl = contentEl.createDiv({ cls: 'lumin-form-error', attr: { role: 'alert' } });

		new Setting(contentEl)
			.addButton((b) => b.setButtonText('Cancel').onClick(() => this.close()))
			.addButton((b) => b.setButtonText('Review and send').setCta().onClick(() => this.submit()));
	}

	private renderSigners(): void {
		this.signersEl.empty();
		this.form.signers.forEach((s, i) => {
			const row = this.signersEl.createDiv({ cls: 'lumin-signer-row' });
			const order = row.createEl('input', { type: 'number', attr: { min: '1', 'aria-label': `Signer ${i + 1} order` } });
			order.value = String(s.order);
			order.disabled = !this.form.signingOrder;
			order.addEventListener('input', () => (s.order = Number(order.value)));
			const name = row.createEl('input', { type: 'text', attr: { placeholder: 'Name', 'aria-label': `Signer ${i + 1} name` } });
			name.value = s.name;
			name.addEventListener('input', () => (s.name = name.value));
			const email = row.createEl('input', {
				type: 'email',
				attr: { placeholder: 'Email', 'aria-label': `Signer ${i + 1} email`, autocomplete: 'off' },
			});
			email.value = s.email;
			email.addEventListener('input', () => (s.email = email.value));
			const remove = row.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': `Remove signer ${i + 1}` } });
			setIcon(remove, 'trash-2');
			remove.disabled = this.form.signers.length === 1;
			remove.addEventListener('click', () => {
				this.form.signers.splice(i, 1);
				this.renderSigners();
			});
		});
	}

	private submit(): void {
		const result = validateForm(this.form, new Date());
		if (!result.ok) {
			this.errorEl.setText(result.errors.join(' '));
			return;
		}
		this.done = true;
		this.resolve(result.value);
		this.close();
	}

	onClose(): void {
		this.contentEl.empty();
		if (!this.done) {
			this.done = true;
			this.resolve(null);
		}
	}
}
