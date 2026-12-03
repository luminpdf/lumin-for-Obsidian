/**
 * Options for "Export to PDF". Pure data and validation, no Obsidian imports.
 * The export modal edits these and they are saved as the next export's defaults.
 */

export const PAGE_SIZES = ['A4', 'Letter', 'Legal', 'A5', 'A3'] as const;
export type PageSize = (typeof PAGE_SIZES)[number];

export const EXPORT_STYLES = ['clean', 'formal', 'compact'] as const;
export type ExportStyle = (typeof EXPORT_STYLES)[number];

export const STYLE_LABELS: Record<ExportStyle, string> = {
	clean: 'Clean (sans-serif)',
	formal: 'Formal (serif, for contracts)',
	compact: 'Compact (smaller, tighter)',
};

export interface Margins {
	top: number;
	right: number;
	bottom: number;
	left: number;
}

export interface ExportOptions {
	pageSize: PageSize;
	landscape: boolean;
	/** Page margins in millimetres. */
	margins: Margins;
	style: ExportStyle;
	/** Body font size in px. */
	fontSize: number;
	/** Text at the top of every page. Empty hides the header. */
	headerText: string;
	/** Text at the bottom of every page. Empty shows only the page number, if on. */
	footerText: string;
	pageNumbers: boolean;
	/** `{{current}}`, `{{total}}` and `{{title}}` are replaced. */
	pageNumberFormat: string;
	/** Leave out the YAML frontmatter. When off, it is shown as a code block. */
	hideFrontmatter: boolean;
	/** Start the PDF with the note's file name as a heading. */
	titleFromFileName: boolean;
	/** Start a new page before every level-1 heading except the first. */
	breakBeforeH1: boolean;
	/** Add PDF bookmarks built from the headings. */
	outline: boolean;
}

export const MIN_FONT_SIZE = 9;
export const MAX_FONT_SIZE = 18;
export const MAX_MARGIN_MM = 50;
/** Header and footer are drawn inside the margin, so it needs at least this much room. */
export const MIN_BAND_MARGIN_MM = 12;

export const DEFAULT_EXPORT_OPTIONS: ExportOptions = {
	pageSize: 'A4',
	landscape: false,
	margins: { top: 20, right: 18, bottom: 20, left: 18 },
	style: 'clean',
	fontSize: 12,
	headerText: '',
	footerText: '',
	pageNumbers: true,
	pageNumberFormat: 'Page {{current}} of {{total}}',
	hideFrontmatter: true,
	titleFromFileName: false,
	breakBeforeH1: false,
	outline: true,
};

function clamp(n: unknown, min: number, max: number, fallback: number): number {
	const v = typeof n === 'number' ? n : typeof n === 'string' && n.trim() !== '' ? Number(n) : NaN;
	return Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v * 10) / 10)) : fallback;
}

function text(v: unknown, fallback: string, max = 200): string {
	return typeof v === 'string' ? v.slice(0, max) : fallback;
}

function bool(v: unknown, fallback: boolean): boolean {
	return typeof v === 'boolean' ? v : fallback;
}

/** Merges stored data over the defaults and drops anything invalid. */
export function sanitizeExportOptions(raw: unknown): ExportOptions {
	const d = DEFAULT_EXPORT_OPTIONS;
	const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
	const m = r.margins && typeof r.margins === 'object' ? (r.margins as Record<string, unknown>) : {};
	return {
		pageSize: (PAGE_SIZES as readonly unknown[]).includes(r.pageSize) ? (r.pageSize as PageSize) : d.pageSize,
		landscape: bool(r.landscape, d.landscape),
		margins: {
			top: clamp(m.top, 0, MAX_MARGIN_MM, d.margins.top),
			right: clamp(m.right, 0, MAX_MARGIN_MM, d.margins.right),
			bottom: clamp(m.bottom, 0, MAX_MARGIN_MM, d.margins.bottom),
			left: clamp(m.left, 0, MAX_MARGIN_MM, d.margins.left),
		},
		style: (EXPORT_STYLES as readonly unknown[]).includes(r.style) ? (r.style as ExportStyle) : d.style,
		fontSize: clamp(r.fontSize, MIN_FONT_SIZE, MAX_FONT_SIZE, d.fontSize),
		headerText: text(r.headerText, d.headerText),
		footerText: text(r.footerText, d.footerText),
		pageNumbers: bool(r.pageNumbers, d.pageNumbers),
		pageNumberFormat: text(r.pageNumberFormat, d.pageNumberFormat, 100) || d.pageNumberFormat,
		hideFrontmatter: bool(r.hideFrontmatter, d.hideFrontmatter),
		titleFromFileName: bool(r.titleFromFileName, d.titleFromFileName),
		breakBeforeH1: bool(r.breakBeforeH1, d.breakBeforeH1),
		outline: bool(r.outline, d.outline),
	};
}

export function hasHeader(o: ExportOptions): boolean {
	return o.headerText.trim() !== '';
}

export function hasFooter(o: ExportOptions): boolean {
	return o.footerText.trim() !== '' || o.pageNumbers;
}

/** Margins actually used: a header or footer needs room in its margin. */
export function effectiveMargins(o: ExportOptions): Margins {
	return {
		...o.margins,
		top: hasHeader(o) ? Math.max(o.margins.top, MIN_BAND_MARGIN_MM) : o.margins.top,
		bottom: hasFooter(o) ? Math.max(o.margins.bottom, MIN_BAND_MARGIN_MM) : o.margins.bottom,
	};
}
