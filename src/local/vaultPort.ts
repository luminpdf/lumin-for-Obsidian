/**
 * The Local zone's view of the vault. Everything in `src/local/` talks to the
 * vault only through this interface, which keeps it testable and makes it
 * obvious that no code here touches the network.
 */
export interface VaultFileInfo {
	path: string;
	extension: string;
	size: number;
	mtime: number;
}

export interface VaultPort {
	/** All files in the vault (not folders). */
	listFiles(): VaultFileInfo[];
	/** Markdown files at any depth under `folder`. */
	listMarkdownIn(folder: string): string[];
	exists(path: string): boolean;
	fileInfo(path: string): VaultFileInfo | null;
	readFrontmatter(path: string): Promise<Record<string, unknown> | null>;
	updateFrontmatter(path: string, fn: (fm: Record<string, unknown>) => void): Promise<void>;
	ensureFolder(path: string): Promise<void>;
	createText(path: string, content: string): Promise<void>;
	readBinary(path: string): Promise<ArrayBuffer>;
	createBinary(path: string, data: ArrayBuffer): Promise<void>;
}
