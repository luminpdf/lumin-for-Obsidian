import { PAGE_BREAK_CLASS } from './exportMarkdown';
import { type ExportOptions, type ExportStyle, effectiveMargins, hasFooter, hasHeader } from './exportOptions';

/**
 * Builds the standalone HTML page that is printed to PDF, and the print
 * options for Chromium's `printToPDF`. Pure string work, no Obsidian.
 *
 * The page carries a Content-Security-Policy that blocks every network load
 * (images must be inlined as data: URLs), so exporting never sends anything.
 */

export const EXPORT_CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:";

const MM_PER_INCH = 25.4;

export function escapeHtml(s: string): string {
	return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

interface StyleSpec {
	font: string;
	headingFont: string;
	lineHeight: number;
	paragraphGap: string;
	text: string;
	accent: string;
	justify: boolean;
	headingScale: number;
}

const STYLES: Record<ExportStyle, StyleSpec> = {
	clean: {
		font: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Helvetica, Arial, sans-serif",
		headingFont: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Helvetica, Arial, sans-serif",
		lineHeight: 1.55,
		paragraphGap: '0.7em',
		text: '#1f2328',
		accent: '#2f5bd3',
		justify: false,
		headingScale: 1,
	},
	formal: {
		font: "Georgia, 'Times New Roman', Times, serif",
		headingFont: "Georgia, 'Times New Roman', Times, serif",
		lineHeight: 1.6,
		paragraphGap: '0.8em',
		text: '#111111',
		accent: '#111111',
		justify: true,
		headingScale: 0.9,
	},
	compact: {
		font: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Helvetica, Arial, sans-serif",
		headingFont: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Helvetica, Arial, sans-serif",
		lineHeight: 1.35,
		paragraphGap: '0.4em',
		text: '#1f2328',
		accent: '#2f5bd3',
		justify: false,
		headingScale: 0.85,
	},
};

export function buildCss(o: ExportOptions): string {
	const s = STYLES[o.style];
	const h = (em: number): string => `${(em * s.headingScale).toFixed(2)}em`;
	return `
@page { size: ${o.pageSize} ${o.landscape ? 'landscape' : 'portrait'}; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font-family: ${s.font}; font-size: ${o.fontSize}px; line-height: ${s.lineHeight}; color: ${s.text}; background: #fff; overflow-wrap: break-word; }
p, ul, ol, blockquote, table, pre, .callout { margin: 0 0 ${s.paragraphGap}; }
p { text-align: ${s.justify ? 'justify' : 'left'}; orphans: 3; widows: 3; }
h1, h2, h3, h4, h5, h6 { font-family: ${s.headingFont}; line-height: 1.25; margin: 1.2em 0 0.5em; break-after: avoid; page-break-after: avoid; }
h1 { font-size: ${h(1.8)}; } h2 { font-size: ${h(1.45)}; } h3 { font-size: ${h(1.2)}; } h4, h5, h6 { font-size: ${h(1.05)}; }
body > :first-child, .lumin-export > :first-child { margin-top: 0; }
a { color: ${s.accent}; text-decoration: underline; }
img, svg { max-width: 100%; height: auto; break-inside: avoid; }
hr { border: 0; border-top: 1px solid #d0d7de; margin: 1.2em 0; }
blockquote { border-left: 3px solid #d0d7de; padding: 0.1em 0 0.1em 1em; color: #57606a; }
code { font-family: Menlo, Consolas, 'Courier New', monospace; font-size: 0.88em; background: #f3f4f6; padding: 0.1em 0.3em; border-radius: 3px; }
pre { background: #f6f8fa; padding: 0.8em 1em; border-radius: 4px; white-space: pre-wrap; break-inside: avoid; }
pre code { background: none; padding: 0; }
table { border-collapse: collapse; width: 100%; break-inside: auto; }
tr { break-inside: avoid; }
th, td { border: 1px solid #d0d7de; padding: 0.35em 0.6em; text-align: left; vertical-align: top; }
th { background: #f3f4f6; }
ul.contains-task-list, ul:has(> li > input[type=checkbox]) { list-style: none; padding-left: 1.2em; }
.callout { border-left: 3px solid ${s.accent}; background: #f6f8fa; padding: 0.6em 0.9em; break-inside: avoid; }
.callout-title { font-weight: 600; margin-bottom: 0.3em; }
.callout-icon, .callout-fold { display: none; }
.lumin-missing-image { font-style: italic; color: #57606a; }
.${PAGE_BREAK_CLASS} { break-after: page; page-break-after: always; height: 0; margin: 0; }
`;
}

/** Wraps rendered note HTML in a complete page that loads nothing from the network. */
export function buildDocument(bodyHtml: string, title: string, o: ExportOptions): string {
	return `<!doctype html>
<html><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${EXPORT_CSP}">
<title>${escapeHtml(title)}</title>
<style>${buildCss(o)}</style>
</head><body><div class="lumin-export">${bodyHtml}</div></body></html>`;
}

/** Turns `{{current}}`, `{{total}}` and `{{title}}` into Chromium's header/footer placeholders. */
export function pageNumberHtml(format: string): string {
	return format
		.split(/(\{\{(?:current|total|title)\}\})/)
		.map((part) => {
			if (part === '{{current}}') return '<span class="pageNumber"></span>';
			if (part === '{{total}}') return '<span class="totalPages"></span>';
			if (part === '{{title}}') return '<span class="title"></span>';
			return escapeHtml(part);
		})
		.join('');
}

function band(content: string, marginLeftMm: number, marginRightMm: number): string {
	return `<div style="width:100%;box-sizing:border-box;padding:0 ${marginRightMm}mm 0 ${marginLeftMm}mm;font-family:-apple-system,Helvetica,Arial,sans-serif;font-size:8px;color:#57606a;display:flex;justify-content:space-between;align-items:center;">${content}</div>`;
}

export interface PrintOptions {
	pageSize: string;
	landscape: boolean;
	printBackground: boolean;
	/** Inches, as Electron expects. */
	margins: { top: number; bottom: number; left: number; right: number };
	displayHeaderFooter: boolean;
	headerTemplate: string;
	footerTemplate: string;
	preferCSSPageSize: boolean;
	generateDocumentOutline: boolean;
}

export function printOptions(o: ExportOptions): PrintOptions {
	const m = effectiveMargins(o);
	const header = hasHeader(o) ? band(`<span>${escapeHtml(o.headerText.trim())}</span>`, m.left, m.right) : '<span></span>';
	const footerLeft = o.footerText.trim() ? `<span>${escapeHtml(o.footerText.trim())}</span>` : '<span></span>';
	const footerRight = o.pageNumbers ? `<span>${pageNumberHtml(o.pageNumberFormat)}</span>` : '<span></span>';
	const footer = hasFooter(o) ? band(`${footerLeft}${footerRight}`, m.left, m.right) : '<span></span>';
	return {
		pageSize: o.pageSize,
		landscape: o.landscape,
		printBackground: true,
		margins: {
			top: m.top / MM_PER_INCH,
			bottom: m.bottom / MM_PER_INCH,
			left: m.left / MM_PER_INCH,
			right: m.right / MM_PER_INCH,
		},
		displayHeaderFooter: hasHeader(o) || hasFooter(o),
		headerTemplate: header,
		footerTemplate: footer,
		preferCSSPageSize: false,
		generateDocumentOutline: o.outline,
	};
}
