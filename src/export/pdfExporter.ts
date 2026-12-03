import type { App, TFile } from 'obsidian';
import { buildDocument, printOptions } from '../shared/exportHtml';
import { prepareMarkdown } from '../shared/exportMarkdown';
import type { ExportOptions } from '../shared/exportOptions';
import { availablePath } from '../shared/paths';
import { printHtmlToPdf } from './electronPdf';
import { NoteRenderer } from './renderNote';

/**
 * Export to PDF (Local zone): note → HTML → PDF bytes → new file in the vault.
 * Nothing is uploaded; sharing the result is a separate, explicit action.
 */
export class PdfExporter {
	private readonly renderer: NoteRenderer;

	constructor(private readonly app: App) {
		this.renderer = new NoteRenderer(app);
	}

	async build(file: TFile, o: ExportOptions): Promise<ArrayBuffer> {
		const md = await this.app.vault.cachedRead(file);
		const body = await this.renderer.render(prepareMarkdown(md, file.basename, o), file.path);
		return printHtmlToPdf(buildDocument(body, file.basename, o), printOptions(o));
	}

	/** Saves next to the note as `<name>.pdf`, or `<name> 2.pdf`... Never overwrites. */
	async save(file: TFile, bytes: ArrayBuffer): Promise<string> {
		const parent = file.parent?.path ?? '';
		const folder = parent === '/' ? '' : parent;
		const path = availablePath(folder, file.basename, 'pdf', (p) => this.app.vault.getAbstractFileByPath(p) !== null);
		await this.app.vault.createBinary(path, bytes);
		return path;
	}
}
