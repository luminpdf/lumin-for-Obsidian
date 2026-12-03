import obsidianmd from 'eslint-plugin-obsidianmd';
import globals from 'globals';
import { globalIgnores, defineConfig } from 'eslint/config';

const NETWORK_GLOBALS = [
	{ name: 'fetch', message: 'All network requests go through src/cloud/luminClient.ts (requestUrl).' },
	{ name: 'XMLHttpRequest', message: 'All network requests go through src/cloud/luminClient.ts (requestUrl).' },
	{ name: 'WebSocket', message: 'All network requests go through src/cloud/luminClient.ts (requestUrl).' },
	{ name: 'EventSource', message: 'All network requests go through src/cloud/luminClient.ts (requestUrl).' },
];

const OBSIDIAN_HTTP = {
	name: 'obsidian',
	importNames: ['requestUrl', 'request'],
	message: 'Only src/cloud/luminClient.ts may import the HTTP client.',
};

export default defineConfig(
	globalIgnores([
		'node_modules',
		'dist',
		'coverage',
		'esbuild.config.mjs',
		'version-bump.mjs',
		'versions.json',
		'main.js',
		'package.json',
		'package-lock.json',
		'tsconfig.json',
		'vitest.config.ts',
		'test',
	]),
	{
		languageOptions: {
			globals: {
				...globals.browser,
			},
			parserOptions: {
				projectService: {
					allowDefaultProject: ['eslint.config.mts', 'manifest.json'],
				},
				tsconfigRootDir: import.meta.dirname,
				extraFileExtensions: ['.json'],
			},
		},
	},
	...obsidianmd.configs.recommended,
	// Invariant 2: one HTTP client. Nothing but LuminClient touches requestUrl or browser network APIs.
	{
		files: ['src/**/*.ts'],
		ignores: ['src/cloud/luminClient.ts'],
		rules: {
			'no-restricted-imports': ['error', { paths: [OBSIDIAN_HTTP] }],
			'no-restricted-globals': ['error', ...NETWORK_GLOBALS],
		},
	},
	// Invariant 1: the Local zone (and pure shared helpers) never import cloud or UI code.
	{
		files: ['src/local/**/*.ts', 'src/shared/**/*.ts', 'src/export/**/*.ts'],
		rules: {
			'no-restricted-imports': [
				'error',
				{
					paths: [OBSIDIAN_HTTP],
					patterns: [
						{ group: ['**/cloud', '**/cloud/**'], message: 'Local zone code must not import from src/cloud/.' },
						{ group: ['**/ui', '**/ui/**', '**/main'], message: 'Local zone code must not import UI or plugin code.' },
					],
				},
			],
			'no-restricted-globals': ['error', ...NETWORK_GLOBALS],
		},
	},
	{
		files: ['src/shared/**/*.ts'],
		rules: {
			'no-restricted-imports': [
				'error',
				{
					paths: [{ name: 'obsidian', message: 'src/shared must stay free of Obsidian imports.' }],
					patterns: [{ group: ['**/cloud', '**/cloud/**', '**/local', '**/local/**', '**/ui', '**/ui/**'], message: 'src/shared depends on nothing.' }],
				},
			],
		},
	},
);
