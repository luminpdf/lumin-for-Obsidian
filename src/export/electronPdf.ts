import { Platform } from 'obsidian';
import type { PrintOptions } from '../shared/exportHtml';

/**
 * Prints an HTML page to PDF with Chromium (Electron's `printToPDF`), in a
 * hidden window that has JavaScript turned off and can't navigate. The page
 * itself carries a CSP that blocks network loads (see exportHtml.ts).
 *
 * Desktop only. Electron isn't part of Obsidian's API, so everything here is
 * looked up at runtime and fails with a clear message if it's missing.
 */

interface PdfWebContents {
	loadFile(path: string): Promise<void>;
	printToPDF(options: PrintOptions): Promise<Uint8Array>;
	on(event: 'will-navigate', listener: (e: { preventDefault(): void }) => void): void;
	setWindowOpenHandler(handler: () => { action: 'deny' }): void;
}

interface PdfWindow {
	webContents: PdfWebContents;
	destroy(): void;
	isDestroyed(): boolean;
}

type BrowserWindowCtor = new (options: Record<string, unknown>) => PdfWindow;

interface NodeFs {
	promises: { writeFile(path: string, data: string, enc: 'utf8'): Promise<void>; unlink(path: string): Promise<void> };
}
interface NodeOs {
	tmpdir(): string;
}
interface NodePath {
	join(...parts: string[]): string;
}

type NodeRequire = (id: string) => unknown;

function nodeRequire(): NodeRequire | null {
	const r = (window as unknown as { require?: NodeRequire }).require;
	return typeof r === 'function' ? r : null;
}

function browserWindow(req: NodeRequire): BrowserWindowCtor | null {
	for (const id of ['@electron/remote', 'electron']) {
		try {
			const mod = req(id) as { remote?: { BrowserWindow?: BrowserWindowCtor }; BrowserWindow?: BrowserWindowCtor } | null;
			const ctor = id === 'electron' ? mod?.remote?.BrowserWindow : mod?.BrowserWindow;
			if (typeof ctor === 'function') return ctor;
		} catch {
			// try the next one
		}
	}
	return null;
}

export class PdfExportUnavailableError extends Error {
	constructor() {
		super('Export to PDF needs the Obsidian desktop app.');
		this.name = 'PdfExportUnavailableError';
	}
}

export function canExportPdf(): boolean {
	if (!Platform.isDesktopApp) return false;
	const req = nodeRequire();
	return req !== null && browserWindow(req) !== null;
}

let counter = 0;

/** Returns the PDF bytes for `html`. Writes a temporary file and always removes it. */
export async function printHtmlToPdf(html: string, options: PrintOptions): Promise<ArrayBuffer> {
	const req = nodeRequire();
	const BrowserWindow = req && Platform.isDesktopApp ? browserWindow(req) : null;
	if (!req || !BrowserWindow) throw new PdfExportUnavailableError();
	const fs = req('fs') as NodeFs;
	const os = req('os') as NodeOs;
	const path = req('path') as NodePath;

	const tmp = path.join(os.tmpdir(), `lumin-export-${Date.now()}-${++counter}.html`);
	await fs.promises.writeFile(tmp, html, 'utf8');
	const win = new BrowserWindow({
		show: false,
		width: 900,
		height: 1200,
		webPreferences: {
			javascript: false,
			nodeIntegration: false,
			contextIsolation: true,
			sandbox: true,
			webSecurity: true,
			images: true,
		},
	});
	try {
		win.webContents.on('will-navigate', (e) => e.preventDefault());
		win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
		await win.webContents.loadFile(tmp);
		const bytes = await win.webContents.printToPDF(options);
		return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
	} finally {
		if (!win.isDestroyed()) win.destroy();
		await fs.promises.unlink(tmp).catch(() => undefined);
	}
}
