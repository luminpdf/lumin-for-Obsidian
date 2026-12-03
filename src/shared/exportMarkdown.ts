import type { ExportOptions } from './exportOptions';

/**
 * Prepares a note's Markdown for PDF export. Pure string work, no Obsidian.
 *
 * - `///` alone on a line (outside code blocks) becomes a page break.
 * - Optional page break before every level-1 heading except the first.
 * - Frontmatter is removed, or kept as a YAML code block.
 * - Optional title from the file name.
 */

export const PAGE_BREAK_CLASS = 'lumin-page-break';
export const PAGE_BREAK_HTML = `<div class="${PAGE_BREAK_CLASS}"></div>`;

const FRONTMATTER = /^---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const H1 = /^ {0,3}#[ \t]+\S/;

export function splitFrontmatter(md: string): { frontmatter: string | null; body: string } {
	const m = FRONTMATTER.exec(md);
	if (!m) return { frontmatter: null, body: md };
	return { frontmatter: m[1] ?? '', body: md.slice(m[0].length) };
}

/** Applies page breaks outside fenced code blocks. */
export function applyPageBreaks(body: string, breakBeforeH1: boolean): string {
	const out: string[] = [];
	let fence: string | null = null;
	let seenH1 = false;
	let seenContent = false;
	for (const line of body.split(/\r?\n/)) {
		const f = FENCE.exec(line);
		if (fence) {
			out.push(line);
			if (f && f[1]![0] === fence[0] && f[1]!.length >= fence.length && line.trim() === f[1]) fence = null;
			continue;
		}
		if (f) {
			fence = f[1]!;
			seenContent = true;
			out.push(line);
			continue;
		}
		if (line.trim() === '///') {
			out.push('', PAGE_BREAK_HTML, '');
			continue;
		}
		if (H1.test(line)) {
			if (breakBeforeH1 && seenH1 && seenContent) out.push('', PAGE_BREAK_HTML, '');
			seenH1 = true;
		}
		if (line.trim() !== '') seenContent = true;
		out.push(line);
	}
	return out.join('\n');
}

export function prepareMarkdown(md: string, fileStem: string, o: ExportOptions): string {
	const { frontmatter, body } = splitFrontmatter(md);
	const parts: string[] = [];
	if (o.titleFromFileName) parts.push(`# ${fileStem.replace(/^#+\s*/, '')}`, '');
	if (frontmatter !== null && !o.hideFrontmatter && frontmatter.trim() !== '') {
		const fence = frontmatter.includes('```') ? '~~~~' : '```';
		parts.push(`${fence}yaml`, frontmatter, fence, '');
	}
	parts.push(applyPageBreaks(body, o.breakBeforeH1));
	return parts.join('\n');
}
