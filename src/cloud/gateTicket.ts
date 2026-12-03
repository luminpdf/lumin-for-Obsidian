import { type UploadDestination, destinationKey } from '../settings';
import { GateError } from './errors';

/**
 * Proof that the user approved a specific upload in the UploadGate.
 *
 * LuminClient's upload methods require a ticket and check that it was issued
 * here, has not been used up, and matches the file (and recipients) actually
 * being sent. Only src/cloud/uploadGate.ts may call `issueTicket`
 * (enforced by test/uploadGate.test.ts).
 */
export interface ApprovedUpload {
	kind: 'share' | 'sign';
	filePath: string;
	fileName: string;
	size: number;
	workspaceId: string;
	/** Lowercased signer emails (sign only). */
	recipients: readonly string[];
	/** Whether a POST /documents upload is part of the approval. */
	includesWorkspaceUpload: boolean;
	/** Where the upload goes, as shown in the confirmation. Null when nothing is uploaded. */
	destination: UploadDestination | null;
}

class Ticket {
	constructor(readonly approved: Readonly<ApprovedUpload>) {}
}

/** Opaque: the class is not exported, so tickets can't be constructed elsewhere. */
export type GateTicket = Ticket;

type Use = 'upload' | 'sign';

const remaining = new WeakMap<Ticket, Record<Use, number>>();

export function issueTicket(approved: ApprovedUpload): GateTicket {
	const destination = approved.destination
		? Object.freeze({ type: approved.destination.type, space: approved.destination.space ? Object.freeze({ ...approved.destination.space }) : undefined })
		: null;
	const t = new Ticket(Object.freeze({ ...approved, destination, recipients: Object.freeze([...approved.recipients]) }));
	Object.freeze(t);
	remaining.set(t, {
		upload: approved.includesWorkspaceUpload ? 1 : 0,
		sign: approved.kind === 'sign' ? 1 : 0,
	});
	return t;
}

export interface ActualUpload {
	fileName: string;
	size: number;
	recipients?: readonly string[];
}

/** Validates and uses up one allowance of `ticket`. Throws GateError otherwise. */
export function consumeTicket(ticket: GateTicket, use: Use, actual: ActualUpload): void {
	const left = remaining.get(ticket);
	if (!left) throw new GateError('Upload attempted without a confirmation ticket.');
	if (left[use] < 1) throw new GateError(`Confirmation does not cover this ${use}, or was already used.`);
	const a = ticket.approved;
	if (actual.fileName !== a.fileName || actual.size !== a.size) {
		throw new GateError('The file being uploaded is not the one that was confirmed.');
	}
	if (use === 'sign') {
		const sent = [...(actual.recipients ?? [])].map((e) => e.toLowerCase()).sort();
		const approved = [...a.recipients].sort();
		if (sent.length !== approved.length || sent.some((e, i) => e !== approved[i])) {
			throw new GateError('Recipients differ from the ones that were confirmed.');
		}
	}
	left[use] -= 1;
}

/** The destination the user confirmed for the upload covered by `ticket`. */
export function approvedDestination(ticket: GateTicket): UploadDestination {
	const d = ticket.approved.destination;
	if (!d || (d.type === 'space' && !d.space)) throw new GateError('Confirmation does not name where to save the upload.');
	return d;
}

export function sameDestination(a: UploadDestination, b: UploadDestination): boolean {
	return destinationKey(a) === destinationKey(b);
}
