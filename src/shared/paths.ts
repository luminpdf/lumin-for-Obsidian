/** Path helpers that don't depend on Obsidian, so they can be unit-tested. */

export function basename(path: string): string {
	const name = path.split('/').pop() ?? path;
	return name;
}

export function stem(path: string): string {
	const name = basename(path);
	const dot = name.lastIndexOf('.');
	return dot > 0 ? name.slice(0, dot) : name;
}

export function extension(path: string): string {
	const name = basename(path);
	const dot = name.lastIndexOf('.');
	return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

/**
 * Base name of the tracking note for a source file: `NDA.pdf` → `NDA (Lumin)`.
 * The suffix keeps the note from showing up as a duplicate of the PDF when both
 * sit in the same folder (the file explorer hides extensions).
 */
export function trackingNoteBase(sourcePath: string): string {
	return `${stem(sourcePath)} (Lumin)`;
}

/** Removes characters Obsidian rejects in file names. */
export function safeFileName(name: string): string {
	const cleaned = name.replace(/[\\/:*?"<>|#^[\]]/g, '-').trim();
	return cleaned === '' ? 'Untitled' : cleaned;
}

/** Joins a folder and a file name; an empty folder means the vault root. */
export function join(folder: string, name: string): string {
	const f = folder.replace(/^\/+|\/+$/g, '');
	return f === '' ? name : `${f}/${name}`;
}

/** Returns `folder/base.ext`, or `folder/base 2.ext`, `base 3.ext`... if taken. */
export function availablePath(folder: string, base: string, ext: string, exists: (p: string) => boolean): string {
	const safe = safeFileName(base);
	let candidate = join(folder, `${safe}.${ext}`);
	for (let i = 2; exists(candidate); i++) {
		candidate = join(folder, `${safe} ${i}.${ext}`);
	}
	return candidate;
}

export function formatBytes(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
