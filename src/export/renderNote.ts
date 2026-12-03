import { type App, Component, FileSystemAdapter, MarkdownRenderer, type TFile, arrayBufferToBase64 } from 'obsidian';

/**
 * Renders Markdown to standalone HTML with Obsidian's own renderer.
 * Images stored in the vault are inlined as data: URLs, so the printed page
 * needs nothing from disk or the network. Images that aren't in the vault
 * (for example https:// links) are replaced by their alt text.
 *
 * Local zone: reads the vault only, never the network.
 */

const IMAGE_TYPES: Record<string, string> = {
	png: 'image/png',
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	gif: 'image/gif',
	webp: 'image/webp',
	svg: 'image/svg+xml',
	bmp: 'image/bmp',
	avif: 'image/avif',
};

/** Obsidian UI that makes no sense on paper. */
const STRIP_SELECTORS = [
	'.copy-code-button',
	'.collapse-indicator',
	'.heading-collapse-indicator',
	'.markdown-embed-link',
	'.edit-block-button',
	'.frontmatter-container',
	'.metadata-container',
	'button',
].join(',');

const IMAGE_WAIT_MS = 3000;

export class NoteRenderer {
	constructor(private readonly app: App) {}

	/** Renders `markdown` as if it were in `sourcePath`, and returns body HTML. */
	async render(markdown: string, sourcePath: string): Promise<string> {
		const el = createDiv();
		const component = new Component();
		component.load();
		try {
			await MarkdownRenderer.render(this.app, markdown, el, sourcePath, component);
			await this.settle(el);
			el.querySelectorAll(STRIP_SELECTORS).forEach((n) => n.remove());
			await this.inlineImages(el, sourcePath);
			const xs = new XMLSerializer();
			return Array.from(el.childNodes)
				.map((n) => xs.serializeToString(n))
				.join('');
		} finally {
			component.unload();
			el.remove();
		}
	}

	/** Gives embeds a moment to render and images a moment to load. */
	private async settle(el: HTMLElement): Promise<void> {
		await new Promise((r) => window.setTimeout(r, 50));
		const pending = Array.from(el.querySelectorAll('img')).filter((img) => !img.complete);
		await Promise.race([
			Promise.all(
				pending.map(
					(img) =>
						new Promise((r) => {
							img.addEventListener('load', r, { once: true });
							img.addEventListener('error', r, { once: true });
						}),
				),
			),
			new Promise((r) => window.setTimeout(r, IMAGE_WAIT_MS)),
		]);
	}

	private async inlineImages(el: HTMLElement, sourcePath: string): Promise<void> {
		for (const img of Array.from(el.querySelectorAll('img'))) {
			const file = this.vaultImage(img, sourcePath);
			const type = file ? IMAGE_TYPES[file.extension.toLowerCase()] : undefined;
			if (file && type) {
				const data = await this.app.vault.readBinary(file);
				img.setAttribute('src', `data:${type};base64,${arrayBufferToBase64(data)}`);
				img.removeAttribute('srcset');
				continue;
			}
			const alt = img.getAttribute('alt')?.trim();
			const note = createSpan({ cls: 'lumin-missing-image', text: `[Image not included${alt ? `: ${alt}` : ''}]` });
			img.replaceWith(note);
		}
	}

	/** Finds the vault file behind an <img>, from an embed's link or the resource URL. */
	private vaultImage(img: HTMLImageElement, sourcePath: string): TFile | null {
		const embedSrc = img.closest('.internal-embed')?.getAttribute('src') ?? img.getAttribute('data-src');
		if (embedSrc) {
			const link = embedSrc.split('#')[0]!.split('|')[0]!.trim();
			const f = this.app.metadataCache.getFirstLinkpathDest(link, sourcePath);
			if (f) return f;
		}
		const src = img.getAttribute('src') ?? '';
		if (!src.startsWith('app://')) return null;
		const adapter = this.app.vault.adapter;
		if (!(adapter instanceof FileSystemAdapter)) return null;
		let abs: string;
		try {
			abs = decodeURIComponent(new URL(src).pathname);
		} catch {
			return null;
		}
		const base = adapter.getBasePath().replace(/\\/g, '/').replace(/\/+$/, '');
		const norm = abs.replace(/\\/g, '/').replace(/^\/([A-Za-z]:\/)/, '$1');
		if (!norm.startsWith(`${base}/`)) return null;
		return this.app.vault.getFileByPath(norm.slice(base.length + 1));
	}
}
