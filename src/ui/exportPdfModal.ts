import { type App, Modal, Setting, type TFile, loadPdfJs } from 'obsidian';
import { describeError } from '../cloud/errors';
import type { PdfExporter } from '../export/pdfExporter';
import {
	DEFAULT_EXPORT_OPTIONS,
	type ExportOptions,
	type ExportStyle,
	MAX_FONT_SIZE,
	MIN_FONT_SIZE,
	PAGE_SIZES,
	type PageSize,
	STYLE_LABELS,
	sanitizeExportOptions,
} from '../shared/exportOptions';

/**
 * Export to PDF: options on the left, a live preview of the real PDF pages on
 * the right. The preview is the same PDF that gets saved, rendered with the
 * pdf.js that ships with Obsidian.
 */

const MARGIN_PRESETS: Record<string, ExportOptions['margins']> = {
	normal: { top: 20, right: 18, bottom: 20, left: 18 },
	narrow: { top: 12, right: 12, bottom: 12, left: 12 },
	wide: { top: 30, right: 25, bottom: 30, left: 25 },
};
const MARGIN_LABELS: Record<string, string> = { normal: 'Normal', narrow: 'Narrow', wide: 'Wide', custom: 'Custom' };

const PREVIEW_DELAY_MS = 400;
const PREVIEW_WIDTH_PX = 460;

interface PdfJsPage {
	getViewport(o: { scale: number }): { width: number; height: number };
	render(o: { canvasContext: CanvasRenderingContext2D; viewport: unknown; transform?: number[] }): { promise: Promise<void> };
}
interface PdfJsDoc {
	numPages: number;
	getPage(n: number): Promise<PdfJsPage>;
	destroy(): Promise<void>;
}
interface PdfJs {
	getDocument(src: { data: Uint8Array }): { promise: Promise<PdfJsDoc> };
}

function marginKey(m: ExportOptions['margins']): string {
	for (const [k, v] of Object.entries(MARGIN_PRESETS)) {
		if (v.top === m.top && v.right === m.right && v.bottom === m.bottom && v.left === m.left) return k;
	}
	return 'custom';
}

export class ExportPdfModal extends Modal {
	private opts: ExportOptions;
	private previewEl!: HTMLElement;
	private statusEl!: HTMLElement;
	private exportBtn: HTMLButtonElement | null = null;
	private timer: number | null = null;
	private token = 0;
	private built: { key: string; bytes: ArrayBuffer } | null = null;
	private busy = false;

	constructor(
		app: App,
		private readonly file: TFile,
		private readonly exporter: PdfExporter,
		initial: ExportOptions,
		private readonly remember: (o: ExportOptions) => void,
		private readonly onSaved: (path: string) => void,
	) {
		super(app);
		this.opts = sanitizeExportOptions(initial);
	}

	onOpen(): void {
		this.modalEl.addClass('lumin-export-modal');
		this.setTitle(`Export "${this.file.basename}" to PDF`);
		const { contentEl } = this;
		const layout = contentEl.createDiv({ cls: 'lumin-export-layout' });
		const controls = layout.createDiv({ cls: 'lumin-export-controls' });
		const right = layout.createDiv({ cls: 'lumin-export-preview-pane' });
		this.statusEl = right.createDiv({ cls: 'lumin-export-status' });
		this.previewEl = right.createDiv({ cls: 'lumin-export-preview' });

		this.renderControls(controls);

		new Setting(contentEl)
			.setClass('lumin-export-actions')
			.addButton((b) => b.setButtonText('Cancel').onClick(() => this.close()))
			.addButton((b) => {
				this.exportBtn = b.buttonEl;
				b.setButtonText('Export').setCta().onClick(() => void this.export());
			});

		this.schedulePreview(0);
	}

	onClose(): void {
		this.token++;
		if (this.timer !== null) window.clearTimeout(this.timer);
		this.contentEl.empty();
	}

	private change(patch: Partial<ExportOptions>): void {
		this.opts = sanitizeExportOptions({ ...this.opts, ...patch });
		this.remember(this.opts);
		this.schedulePreview(PREVIEW_DELAY_MS);
	}

	private renderControls(el: HTMLElement): void {
		const o = this.opts;
		new Setting(el).setName('Page').setHeading();
		new Setting(el).setName('Paper size').addDropdown((d) => {
			for (const s of PAGE_SIZES) d.addOption(s, s);
			d.setValue(o.pageSize).onChange((v) => this.change({ pageSize: v as PageSize }));
		});
		new Setting(el).setName('Orientation').addDropdown((d) =>
			d
				.addOptions({ portrait: 'Portrait', landscape: 'Landscape' })
				.setValue(o.landscape ? 'landscape' : 'portrait')
				.onChange((v) => this.change({ landscape: v === 'landscape' })),
		);
		new Setting(el).setName('Margins').addDropdown((d) => {
			const current = marginKey(o.margins);
			for (const [k, label] of Object.entries(MARGIN_LABELS)) if (k !== 'custom' || current === 'custom') d.addOption(k, label);
			d.setValue(current).onChange((v) => {
				const m = MARGIN_PRESETS[v];
				if (m) this.change({ margins: { ...m } });
			});
		});

		new Setting(el).setName('Text').setHeading();
		new Setting(el).setName('Style').addDropdown((d) =>
			d
				.addOptions(STYLE_LABELS)
				.setValue(o.style)
				.onChange((v) => this.change({ style: v as ExportStyle })),
		);
		new Setting(el).setName('Font size').addSlider((s) =>
			s
				.setLimits(MIN_FONT_SIZE, MAX_FONT_SIZE, 1)
				.setValue(o.fontSize)
				.onChange((v) => this.change({ fontSize: v })),
		);
		new Setting(el)
			.setName('Title from file name')
			.setDesc('Start with the note name as a heading.')
			.addToggle((t) => t.setValue(o.titleFromFileName).onChange((v) => this.change({ titleFromFileName: v })));
		new Setting(el)
			.setName('Hide properties')
			.setDesc('Leave out the frontmatter. When off, it is printed as a code block.')
			.addToggle((t) => t.setValue(o.hideFrontmatter).onChange((v) => this.change({ hideFrontmatter: v })));
		new Setting(el)
			.setName('New page before each H1')
			.setDesc('Type /// on its own line for a manual page break.')
			.addToggle((t) => t.setValue(o.breakBeforeH1).onChange((v) => this.change({ breakBeforeH1: v })));
		new Setting(el)
			.setName('Bookmarks')
			.setDesc('Add a PDF outline from the headings.')
			.addToggle((t) => t.setValue(o.outline).onChange((v) => this.change({ outline: v })));

		new Setting(el).setName('Header and footer').setHeading();
		new Setting(el).setName('Header').addText((t) =>
			t
				.setPlaceholder('None')
				.setValue(o.headerText)
				.onChange((v) => this.change({ headerText: v })),
		);
		new Setting(el).setName('Footer').addText((t) =>
			t
				.setPlaceholder('None')
				.setValue(o.footerText)
				.onChange((v) => this.change({ footerText: v })),
		);
		const fmt = new Setting(el)
			.setName('Page numbers')
			.setDesc('Use {{current}}, {{total}} and {{title}}.')
			.addText((t) =>
				t
					.setPlaceholder(DEFAULT_EXPORT_OPTIONS.pageNumberFormat)
					.setValue(o.pageNumberFormat)
					.onChange((v) => this.change({ pageNumberFormat: v })),
			)
			.addToggle((t) => t.setValue(o.pageNumbers).onChange((v) => this.change({ pageNumbers: v })));
		fmt.controlEl.addClass('lumin-export-pagenum');
	}

	private schedulePreview(delay: number): void {
		if (this.timer !== null) window.clearTimeout(this.timer);
		this.timer = window.setTimeout(() => {
			this.timer = null;
			void this.preview();
		}, delay);
	}

	private async bytesFor(o: ExportOptions): Promise<ArrayBuffer> {
		const key = JSON.stringify(o);
		if (this.built?.key === key) return this.built.bytes;
		const bytes = await this.exporter.build(this.file, o);
		this.built = { key, bytes };
		return bytes;
	}

	private async preview(): Promise<void> {
		const token = ++this.token;
		const o = this.opts;
		this.statusEl.setText('Rendering preview…');
		this.previewEl.addClass('is-stale');
		try {
			const bytes = await this.bytesFor(o);
			if (token !== this.token) return;
			const pdfjs = (await loadPdfJs()) as PdfJs;
			const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)) }).promise;
			try {
				const canvases: HTMLCanvasElement[] = [];
				const ratio = window.devicePixelRatio || 1;
				for (let n = 1; n <= doc.numPages; n++) {
					const page = await doc.getPage(n);
					if (token !== this.token) return;
					const base = page.getViewport({ scale: 1 });
					const viewport = page.getViewport({ scale: PREVIEW_WIDTH_PX / base.width });
					const canvas = createEl('canvas', { cls: 'lumin-export-page' });
					canvas.width = Math.floor(viewport.width * ratio);
					canvas.height = Math.floor(viewport.height * ratio);
					canvas.style.setProperty('--lumin-page-w', `${Math.floor(viewport.width)}px`);
					const ctx = canvas.getContext('2d');
					if (!ctx) continue;
					await page.render({ canvasContext: ctx, viewport, transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0] }).promise;
					canvases.push(canvas);
				}
				if (token !== this.token) return;
				this.previewEl.empty();
				for (const c of canvases) this.previewEl.appendChild(c);
				this.statusEl.setText(`${doc.numPages} page${doc.numPages === 1 ? '' : 's'} · ${o.pageSize} ${o.landscape ? 'landscape' : 'portrait'}`);
			} finally {
				await doc.destroy();
			}
		} catch (e) {
			if (token !== this.token) return;
			this.statusEl.setText(`Preview failed: ${describeError(e)}`);
		} finally {
			if (token === this.token) this.previewEl.removeClass('is-stale');
		}
	}

	private async export(): Promise<void> {
		if (this.busy) return;
		this.busy = true;
		this.exportBtn?.setAttr('disabled', 'true');
		try {
			const bytes = await this.bytesFor(this.opts);
			const path = await this.exporter.save(this.file, bytes);
			this.close();
			this.onSaved(path);
		} catch (e) {
			this.statusEl.setText(`Export failed: ${describeError(e)}`);
		} finally {
			this.busy = false;
			this.exportBtn?.removeAttribute('disabled');
		}
	}
}
