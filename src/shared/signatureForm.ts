/** The "Send for signature" form and its validation (pure, no network). */

export interface SignerForm {
	name: string;
	email: string;
	order: number;
}

export interface SignatureForm {
	title: string;
	signers: SignerForm[];
	/** Due date as `YYYY-MM-DD` from a date input. */
	dueDate: string;
	signingOrder: boolean;
	emailHeading: string;
}

export interface ValidatedForm {
	title: string;
	signers: SignerForm[];
	expiresAt: Date;
	signingType: 'SAME_TIME' | 'ORDER';
	emailHeading?: string;
}

export const MAX_TITLE = 255;
export const DEFAULT_DUE_DAYS = 14;
const EMAIL = /^[^\s@<>()[\]",;:]+@[^\s@<>()[\]",;:]+\.[^\s@<>()[\]",;:]+$/;

export function isEmail(s: string): boolean {
	return EMAIL.test(s.trim());
}

export function toDateInput(d: Date): string {
	const pad = (n: number): string => String(n).padStart(2, '0');
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function defaultForm(title: string, now: Date): SignatureForm {
	const due = new Date(now);
	due.setDate(due.getDate() + DEFAULT_DUE_DAYS);
	return {
		title: title.slice(0, MAX_TITLE),
		signers: [{ name: '', email: '', order: 1 }],
		dueDate: toDateInput(due),
		signingOrder: false,
		emailHeading: '',
	};
}

/** Returns a validated request or a list of problems to show the user. */
export function validateForm(f: SignatureForm, now: Date): { ok: true; value: ValidatedForm } | { ok: false; errors: string[] } {
	const errors: string[] = [];
	const title = f.title.trim();
	if (title === '') errors.push('Enter a title.');
	if (title.length > MAX_TITLE) errors.push(`The title must be ${MAX_TITLE} characters or fewer.`);

	const signers = f.signers
		.map((s) => ({ name: s.name.trim(), email: s.email.trim(), order: Math.max(1, Math.round(s.order) || 1) }))
		.filter((s) => s.name !== '' || s.email !== '');
	if (signers.length === 0) errors.push('Add at least one signer.');
	signers.forEach((s, i) => {
		if (s.name === '') errors.push(`Signer ${i + 1}: enter a name.`);
		if (!isEmail(s.email)) errors.push(`Signer ${i + 1}: enter a valid email address.`);
	});
	const emails = signers.map((s) => s.email.toLowerCase());
	if (new Set(emails).size !== emails.length) errors.push('Each signer needs a different email address.');

	// End of the chosen day, local time.
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(f.dueDate);
	let expiresAt: Date | null = null;
	if (!m) errors.push('Choose a due date.');
	else {
		expiresAt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59);
		if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= now.getTime()) errors.push('The due date must be in the future.');
	}

	if (errors.length > 0 || !expiresAt) return { ok: false, errors };
	const ordered = f.signingOrder;
	return {
		ok: true,
		value: {
			title,
			signers: ordered ? [...signers].sort((a, b) => a.order - b.order) : signers.map((s) => ({ ...s, order: 1 })),
			expiresAt,
			signingType: ordered ? 'ORDER' : 'SAME_TIME',
			emailHeading: f.emailHeading.trim() || undefined,
		},
	};
}
