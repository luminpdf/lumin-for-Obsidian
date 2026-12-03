import { type CachedWorkspace, type UploadDestination, destinationKey } from '../settings';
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
	/** Default destination for the upload (from settings). */
	destination: UploadDestination;
	/** Destinations the user may pick in the confirmation. Empty means only `destination`. */
	destinationChoices: UploadDestination[];
	/** True when the file is Local and will first be uploaded to the workspace. */
	uploadToWorkspace: boolean;
	recipients: Recipient[];
	title?: string;
	expiresAt?: Date;
	signingOrder?: boolean;
	/** Ask even when "Confirm before sharing" is off (the user hasn't chosen to upload yet). */
	alwaysAsk?: boolean;
	/**
	 * When this file was last uploaded from this device, if it was (ISO). The
	 * confirmation warns that uploading again creates another copy (D-29).
	 */
	previousUploadAt?: string;
	/** Where the upload was started, so the confirmation can word itself. */
	context?: 'export' | 'newVersion';
}

/**
 * Shows the confirmation. Resolves false to cancel, true to approve as shown,
 * or a destination from `plan.destinationChoices` to approve with that destination.
 */
export type ConfirmFn = (plan: Readonly<UploadPlan>) => Promise<boolean | UploadDestination>;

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

		let destination = plan.destination;
		const mustAsk = plan.kind === 'sign' || plan.alwaysAsk === true || this.options().confirmShareUploads;
		if (mustAsk) {
			const answer = await this.confirm(
				Object.freeze({
					...plan,
					recipients: plan.recipients.map((r) => ({ ...r })),
					destinationChoices: plan.destinationChoices.map((d) => ({ ...d })),
				}),
			);
			if (answer === false) return null;
			if (answer !== true) {
				if (!plan.uploadToWorkspace) throw new GateError('Nothing is uploaded, so there is no destination to choose.');
				const key = destinationKey(answer);
				const allowed = [plan.destination, ...plan.destinationChoices].find((d) => destinationKey(d) === key);
				if (!allowed) throw new GateError('The chosen destination was not offered.');
				destination = allowed;
			}
		}
		return issueTicket({
			kind: plan.kind,
			filePath: plan.filePath,
			fileName: plan.fileName,
			size: plan.size,
			workspaceId: plan.workspace.id,
			recipients: plan.recipients.map((r) => r.email.toLowerCase()),
			includesWorkspaceUpload: plan.uploadToWorkspace,
			destination: plan.uploadToWorkspace ? destination : null,
		});
	}
}
