/**
 * Hand-built multipart/form-data, because `requestUrl` takes a string or an
 * ArrayBuffer body and has no FormData support.
 *
 * Nested values use bracket notation (`signers[0][email_address]`,
 * `location[type]`). See docs/DECISIONS.md D-09; this is the single place to
 * change if the API expects another convention.
 */

export type FieldValue = string | number | boolean;

export interface FilePart {
	name: string;
	fileName: string;
	contentType: string;
	data: ArrayBuffer;
}

export interface MultipartBody {
	body: ArrayBuffer;
	contentType: string;
}

type Nested = FieldValue | null | undefined | Nested[] | { [key: string]: Nested };

/** Flattens nested objects/arrays into bracket-notation field pairs, skipping null/undefined. */
export function flattenFields(value: { [key: string]: Nested }, prefix = ''): Array<[string, string]> {
	const out: Array<[string, string]> = [];
	const visit = (v: Nested, key: string): void => {
		if (v === null || v === undefined) return;
		if (Array.isArray(v)) {
			v.forEach((item, i) => visit(item, `${key}[${i}]`));
		} else if (typeof v === 'object') {
			for (const [k, child] of Object.entries(v)) visit(child, key ? `${key}[${k}]` : k);
		} else {
			out.push([key, String(v)]);
		}
	};
	visit(value, prefix);
	return out;
}

function escapeQuoted(s: string): string {
	return s.replace(/\r|\n/g, ' ').replace(/"/g, '%22');
}

export function randomBoundary(): string {
	const bytes = new Uint8Array(12);
	crypto.getRandomValues(bytes);
	return `----LuminObsidian${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export function buildMultipart(
	fields: Array<[string, string]>,
	files: FilePart[],
	boundary: string = randomBoundary(),
): MultipartBody {
	const enc = new TextEncoder();
	const chunks: Uint8Array[] = [];
	for (const [name, value] of fields) {
		chunks.push(
			enc.encode(`--${boundary}\r\nContent-Disposition: form-data; name="${escapeQuoted(name)}"\r\n\r\n${value}\r\n`),
		);
	}
	for (const f of files) {
		chunks.push(
			enc.encode(
				`--${boundary}\r\nContent-Disposition: form-data; name="${escapeQuoted(f.name)}"; filename="${escapeQuoted(f.fileName)}"\r\nContent-Type: ${f.contentType}\r\n\r\n`,
			),
		);
		chunks.push(new Uint8Array(f.data));
		chunks.push(enc.encode('\r\n'));
	}
	chunks.push(enc.encode(`--${boundary}--\r\n`));
	const total = chunks.reduce((n, c) => n + c.byteLength, 0);
	const out = new Uint8Array(total);
	let offset = 0;
	for (const c of chunks) {
		out.set(c, offset);
		offset += c.byteLength;
	}
	return { body: out.buffer, contentType: `multipart/form-data; boundary=${boundary}` };
}
