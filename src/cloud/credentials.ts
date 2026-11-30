import type { App } from 'obsidian';

/**
 * The API key lives only in Obsidian's SecretStorage under a plugin-owned ID.
 * It is never written to data.json, frontmatter or logs.
 * SecretStorage has no delete method, so "clear" overwrites with an empty
 * string, which is treated as "no key" (docs/DECISIONS.md D-03).
 */
export const SECRET_ID = 'lumin-api-key';

export interface Credentials {
	getApiKey(): string | null;
	setApiKey(key: string): void;
	clear(): void;
}

export interface SecretStore {
	setSecret(id: string, secret: string): void;
	getSecret(id: string): string | null;
}

export class SecretStorageCredentials implements Credentials {
	constructor(private readonly secrets: SecretStore) {}

	static fromApp(app: App): SecretStorageCredentials {
		return new SecretStorageCredentials(app.secretStorage);
	}

	getApiKey(): string | null {
		const v = this.secrets.getSecret(SECRET_ID);
		return v && v.trim() !== '' ? v.trim() : null;
	}

	setApiKey(key: string): void {
		const k = key.trim();
		if (k === '') throw new Error('API key is empty.');
		this.secrets.setSecret(SECRET_ID, k);
	}

	clear(): void {
		this.secrets.setSecret(SECRET_ID, '');
	}
}
