import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
const SRC = join(ROOT, 'src');

function walk(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const p = join(dir, name);
		return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : [];
	});
}

const FILES = walk(SRC);
const rel = (p: string): string => relative(ROOT, p).split('\\').join('/');

/** Import/export/require specifiers and the names imported from each. */
function imports(file: string): Array<{ spec: string; names: string }> {
	const code = readFileSync(file, 'utf8');
	const out: Array<{ spec: string; names: string }> = [];
	const re = /(?:import|export)\s+(?:type\s+)?([\s\S]*?)\s*from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|require\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"]/g;
	for (const m of code.matchAll(re)) {
		const spec = m[2] ?? m[3] ?? m[4] ?? m[5];
		if (spec) out.push({ spec, names: m[1] ?? '' });
	}
	return out;
}

function resolvesInto(file: string, spec: string, folder: string): boolean {
	if (!spec.startsWith('.')) return false;
	const target = rel(resolve(dirname(file), spec));
	return target === `src/${folder}` || target.startsWith(`src/${folder}/`);
}

const inZone = (zone: string) => FILES.filter((f) => rel(f).startsWith(`src/${zone}/`));

describe('zone boundaries', () => {
	it('finds source files in every zone', () => {
		expect(inZone('local').length).toBeGreaterThan(0);
		expect(inZone('shared').length).toBeGreaterThan(0);
		expect(inZone('export').length).toBeGreaterThan(0);
	});

	it.each(['local', 'shared', 'export'])('src/%s never imports from src/cloud or src/ui', (zone) => {
		const offenders = inZone(zone).flatMap((f) =>
			imports(f)
				.filter(({ spec }) => resolvesInto(f, spec, 'cloud') || resolvesInto(f, spec, 'ui') || /(^|\/)main$/.test(spec))
				.map(({ spec }) => `${rel(f)} -> ${spec}`),
		);
		expect(offenders).toEqual([]);
	});

	it('src/shared never imports obsidian, local, cloud or ui', () => {
		const offenders = inZone('shared').flatMap((f) =>
			imports(f)
				.filter(({ spec }) => spec === 'obsidian' || /\.\.\/(local|cloud|ui)(\/|$)/.test(spec))
				.map(({ spec }) => `${rel(f)} -> ${spec}`),
		);
		expect(offenders).toEqual([]);
	});

	it.each(['local', 'shared', 'export'])('src/%s has no network primitives', (zone) => {
		const offenders = inZone(zone).filter((f) =>
			/\b(requestUrl|request|fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\s*\(|new\s+(XMLHttpRequest|WebSocket|EventSource)\b/.test(
				readFileSync(f, 'utf8').replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, ''),
			),
		);
		expect(offenders.map(rel)).toEqual([]);
	});
});

describe('single HTTP client', () => {
	it('only src/cloud/luminClient.ts imports requestUrl/request from obsidian', () => {
		const offenders = FILES.filter((f) => rel(f) !== 'src/cloud/luminClient.ts').filter((f) =>
			imports(f).some(({ spec, names }) => spec === 'obsidian' && /\b(requestUrl|request)\b/.test(names)),
		);
		expect(offenders.map(rel)).toEqual([]);
	});

	it('no source file uses browser network APIs directly', () => {
		const offenders = FILES.filter((f) =>
			/\b(fetch|sendBeacon)\s*\(|new\s+(XMLHttpRequest|WebSocket|EventSource)\b/.test(readFileSync(f, 'utf8')),
		);
		expect(offenders.map(rel)).toEqual([]);
	});
});
