import type { DocState } from './types';

/**
 * Document state machine.
 *
 *   local -> shared -> signing -> signed | rejected | canceled | expired | failed
 *   local -> signing                       (send for signature uploads first, one confirmation)
 *   rejected | canceled | expired | failed -> signing   (send again)
 *
 * See docs/DECISIONS.md D-05 for the API status mapping.
 */

const TRANSITIONS: Record<DocState, readonly DocState[]> = {
	local: ['shared', 'signing'],
	shared: ['signing'],
	signing: ['signing', 'signed', 'rejected', 'canceled', 'expired', 'failed'],
	signed: [],
	rejected: ['signing'],
	canceled: ['signing'],
	expired: ['signing', 'signed', 'rejected', 'canceled', 'failed'],
	failed: ['signing'],
};

export const TERMINAL_STATES: readonly DocState[] = ['signed', 'rejected', 'canceled', 'expired', 'failed'];

export function canTransition(from: DocState, to: DocState): boolean {
	return TRANSITIONS[from].includes(to);
}

export function isTerminal(state: DocState): boolean {
	return TERMINAL_STATES.includes(state);
}

const PENDING_API = new Set(['WAITING_FOR_PROCESSING', 'NEED_TO_SIGN', 'WAITING_FOR_OTHERS']);

/**
 * Maps a signature request status from the API to a plugin state.
 * The API has no EXPIRED status, so a pending request past `expiresAtMs` is `expired`.
 * Unknown statuses are treated as pending so that polling keeps going.
 */
export function mapApiStatus(apiStatus: string, expiresAtMs: number | null, nowMs: number): DocState {
	switch (apiStatus) {
		case 'APPROVED':
			return 'signed';
		case 'REJECTED':
			return 'rejected';
		case 'CANCELLED':
			return 'canceled';
		case 'FAILED':
			return 'failed';
		default:
			if (expiresAtMs !== null && expiresAtMs <= nowMs && (PENDING_API.has(apiStatus) || apiStatus === '')) {
				return 'expired';
			}
			return 'signing';
	}
}

export const canShare = (s: DocState): boolean => s === 'local';
export const canSend = (s: DocState): boolean => canTransition(s, 'signing') && s !== 'signing';
export const canCancel = (s: DocState): boolean => s === 'signing';
export const canRefresh = (s: DocState): boolean => s === 'signing' || s === 'expired';
export const canDownload = (s: DocState): boolean => s === 'signed';

export const STATE_LABEL: Record<DocState, string> = {
	local: 'Local',
	shared: 'Shared',
	signing: 'Out for signature',
	signed: 'Signed',
	rejected: 'Rejected',
	canceled: 'Canceled',
	expired: 'Expired',
	failed: 'Failed',
};

/** Display order of groups in the Shared workspace tab. */
export const SHARED_GROUP_ORDER: readonly DocState[] = [
	'signing',
	'signed',
	'shared',
	'rejected',
	'expired',
	'canceled',
	'failed',
];
