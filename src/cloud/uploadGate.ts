import type { CachedWorkspace, UploadLocation } from '../settings';
import { FileTooLargeError, GateError } from './errors';
import { type GateTicket, issueTicket } from './gateTicket';
import { MAX_UPLOAD_BYTES } from './luminClient';

/**
 * The single gate every upload passes through. It shows the user exactly what
 * will leave the device (file, size, destination workspace, recipients) and
 * issues a one-time ticket that LuminClient requires for each upload.
 *
 * Confirmation for sending for signature cannot be turned off, because it
 * emails other people. Confirmation for "Share to workspace" follows the
 * `confirmShareUploads` setting.
 */

export interface Recipient {
	name: string;
	email: string;
	order: number;
}

export interface UploadPlan {
	kind: 'share' | 'sign';
	filePath: string;
	fileName: string;
	size: number;
	workspace: CachedWorkspace;
	location: UploadLocation;
	/** True when the file is Local and will first be uploaded to the workspace. */
	uploadToWorkspace: boolean;
	recipients: Recipient[];
	title?: string;
	expiresAt?: Date;
	signingOrder?: boolean;
}

export type ConfirmFn = (plan: Readonly<UploadPlan>) => Promise<boolean>;

export class UploadGate {
	constructor(
		private readonly confirm: ConfirmFn,
		private readonly options: () => { confirmShareUploads: boolean },
	) {}

	/** Returns a ticket if the user approved (or approval is not required), else null. */
	async approve(plan: UploadPlan): Promise<GateTicket | null> {
		if (plan.size > MAX_UPLOAD_BYTES) throw new FileTooLargeError(plan.size, MAX_UPLOAD_BYTES);
		if (plan.kind === 'sign' && plan.recipients.length === 0) throw new GateError('A signature request needs at least one signer.');
		if (plan.kind === 'share' && plan.recipients.length > 0) throw new GateError('Sharing to the workspace has no recipients.');
		if (plan.kind === 'share' && !plan.uploadToWorkspace) throw new GateError('Nothing to upload.');

		const mustAsk = plan.kind === 'sign' || this.options().confirmShareUploads;
		if (mustAsk) {
			const ok = await this.confirm(Object.freeze({ ...plan, recipients: plan.recipients.map((r) => ({ ...r })) }));
			if (!ok) return null;
		}
		return issueTicket({
			kind: plan.kind,
			filePath: plan.filePath,
			fileName: plan.fileName,
			size: plan.size,
			workspaceId: plan.workspace.id,
			recipients: plan.recipients.map((r) => r.email.toLowerCase()),
			includesWorkspaceUpload: plan.uploadToWorkspace,
		});
	}
}
