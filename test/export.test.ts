import { describe, expect, it } from 'vitest';
import { EXPORT_CSP, buildDocument, escapeHtml, pageNumberHtml, printOptions } from '../src/shared/exportHtml';
import { PAGE_BREAK_HTML, applyPageBreaks, prepareMarkdown, splitFrontmatter } from '../src/shared/exportMarkdown';
import { DEFAULT_EXPORT_OPTIONS, type ExportOptions, effectiveMargins, sanitizeExportOptions } from '../src/shared/exportOptions';
import { sanitizeSettings } from '../src/settings';

const opts = (over: Partial<ExportOptions> = {}): ExportOptions => ({ ...DEFAULT_EXPORT_OPTIONS, ...over });
const breaks = (s: string): number => s.split(PAGE_BREAK_HTML).length - 1;

describe('prepareMarkdown', () => {
	it('turns /// on its own line into a page break, but not inside code blocks', () => {
		const md = ['Page one', '///', 'Page two', '```', '///', '```', '~~~~', '///', '~~~~', '  ///  ', 'end'].join('\n');
		const out = applyPageBreaks(md, false);
		expect(breaks(out)).toBe(2);
		expect(out).toContain('```\n///\n```');
		expect(out).toContain('~~~~\n///\n~~~~');
	});

	it('keeps lines that only start with ///', () => {
		expect(breaks(applyPageBreaks('/// landscape notes\n////\n// ///', false))).toBe(0);
	});

	it('adds a break before every H1 except the first', () => {
		const out = applyPageBreaks('# One\ntext\n# Two\n## Sub\n# Three\n```\n# not a heading\n```', true);
		expect(breaks(out)).toBe(2);
		expect(out.indexOf(PAGE_BREAK_HTML)).toBeGreaterThan(out.indexOf('text'));
	});

	it('does not break before a first H1 that follows only blank lines', () => {
		expect(breaks(applyPageBreaks('\n\n# One\ntext', true))).toBe(0);
	});

	it('removes frontmatter or shows it as YAML', () => {
		const md = '---\ntitle: NDA\nparty: Acme\n---\n# Body';
		expect(splitFrontmatter(md)).toEqual({ frontmatter: 'title: NDA\nparty: Acme', body: '# Body' });
		expect(prepareMarkdown(md, 'NDA', opts())).toBe('# Body');
		expect(prepareMarkdown(md, 'NDA', opts({ hideFrontmatter: false }))).toContain('```yaml\ntitle: NDA\nparty: Acme\n```');
	});

	it('leaves a body that only contains --- separators alone', () => {
		expect(splitFrontmatter('Intro\n---\nMore').frontmatter).toBeNull();
	});

	it('adds the file name as a title when asked', () => {
		expect(prepareMarkdown('Text', 'Service agreement', opts({ titleFromFileName: true }))).toBe('# Service agreement\n\nText');
	});
});

describe('HTML page', () => {
	it('blocks every network load with a CSP and escapes the title', () => {
		const html = buildDocument('<p>x</p>', '<NDA> & "co"', opts());
		expect(html).toContain(`content="${EXPORT_CSP}"`);
		expect(EXPORT_CSP).toMatch(/default-src 'none'/);
		expect(EXPORT_CSP).not.toMatch(/https?:/);
		expect(html).toContain('<title>&lt;NDA&gt; &amp; &quot;co&quot;</title>');
	});

	it('sets the paper size and style in CSS', () => {
		const html = buildDocument('', 't', opts({ pageSize: 'Letter', landscape: true, style: 'formal', fontSize: 14 }));
		expect(html).toContain('@page { size: Letter landscape; }');
		expect(html).toContain('font-size: 14px');
		expect(html).toContain('Georgia');
	});
});

describe('print options', () => {
	it('converts millimetres to inches and passes size and orientation', () => {
		const p = printOptions(opts({ pageNumbers: false, margins: { top: 25.4, right: 12.7, bottom: 25.4, left: 12.7 } }));
		expect(p.margins).toEqual({ top: 1, right: 0.5, bottom: 1, left: 0.5 });
		expect(p.pageSize).toBe('A4');
		expect(p.displayHeaderFooter).toBe(false);
		expect(p.printBackground).toBe(true);
	});

	it('builds page numbers from the format, escaping the rest', () => {
		expect(pageNumberHtml('<b>{{title}}</b> {{current}}/{{total}}')).toBe(
			'&lt;b&gt;<span class="title"></span>&lt;/b&gt; <span class="pageNumber"></span>/<span class="totalPages"></span>',
		);
		const p = printOptions(opts({ headerText: 'Confidential <draft>', footerText: 'Acme' }));
		expect(p.displayHeaderFooter).toBe(true);
		expect(p.headerTemplate).toContain('Confidential &lt;draft&gt;');
		expect(p.footerTemplate).toContain('Acme');
		expect(p.footerTemplate).toContain('class="pageNumber"');
	});

	it('makes room in the margin for a header or footer', () => {
		const m = effectiveMargins(opts({ headerText: 'H', pageNumbers: true, margins: { top: 5, right: 5, bottom: 5, left: 5 } }));
		expect(m.top).toBe(12);
		expect(m.bottom).toBe(12);
		expect(effectiveMargins(opts({ pageNumbers: false, margins: { top: 5, right: 5, bottom: 5, left: 5 } })).top).toBe(5);
	});

	it('escapes HTML', () => {
		expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
	});
});

describe('export options', () => {
	it('drops invalid values and keeps valid ones', () => {
		const o = sanitizeExportOptions({ pageSize: 'B5', style: 'fancy', fontSize: 99, margins: { top: -3, left: '15' }, pageNumbers: false, headerText: 7 });
		expect(o.pageSize).toBe('A4');
		expect(o.style).toBe('clean');
		expect(o.fontSize).toBe(18);
		expect(o.margins).toEqual({ top: 0, right: 18, bottom: 20, left: 15 });
		expect(o.pageNumbers).toBe(false);
		expect(o.headerText).toBe('');
	});

	it('is part of the plugin settings', () => {
		expect(sanitizeSettings({}).exportOptions).toEqual(DEFAULT_EXPORT_OPTIONS);
		expect(sanitizeSettings({ exportOptions: { pageSize: 'Legal' } }).exportOptions.pageSize).toBe('Legal');
	});
});
