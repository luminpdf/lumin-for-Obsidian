import { LuminApiError, NotConnectedError } from './errors';

export interface PollerDeps {
	/** True when an API key is stored. */
	isConnected: () => boolean;
	/** Number of pending records worth checking. */
	pendingCount: () => number;
	refreshAll: () => Promise<unknown>;
	intervalMinutes: () => number;
	/** Called once when polling stops because the key was rejected. */
	onAuthFailure: (e: unknown) => void;
	setInterval: (fn: () => void, ms: number) => number;
	clearInterval: (id: number) => void;
}

/**
 * Polls signature request status while the Lumin panel is open. The plugin
 * gets no webhooks, so this and the Refresh command are the only status
 * sources. It makes no request when not connected or when nothing is pending.
 */
export class StatusPoller {
	private timer: number | null = null;
	private openPanels = 0;
	private running = false;
	private suspended = false;

	constructor(private readonly d: PollerDeps) {}

	panelOpened(): void {
		this.openPanels++;
		this.restart();
	}

	panelClosed(): void {
		this.openPanels = Math.max(0, this.openPanels - 1);
		this.restart();
	}

	/** Call after connecting, disconnecting, sending, or changing the interval. */
	restart(): void {
		this.stop();
		if (!this.d.isConnected()) {
			this.suspended = false;
			return;
		}
		if (this.openPanels === 0 || this.suspended) return;
		this.timer = this.d.setInterval(() => void this.tick(), Math.max(1, this.d.intervalMinutes()) * 60_000);
	}

	/** Re-enable after the user reconnects. */
	resume(): void {
		this.suspended = false;
		this.restart();
	}

	stop(): void {
		if (this.timer !== null) this.d.clearInterval(this.timer);
		this.timer = null;
	}

	get active(): boolean {
		return this.timer !== null;
	}

	async tick(): Promise<void> {
		if (this.running || !this.d.isConnected() || this.d.pendingCount() === 0) return;
		this.running = true;
		try {
			await this.d.refreshAll();
		} catch (e) {
			if (e instanceof NotConnectedError || (e instanceof LuminApiError && e.isAuthError)) {
				this.suspended = true;
				this.stop();
				this.d.onAuthFailure(e);
			}
			// Other errors (network, 5xx) are retried on the next tick.
		} finally {
			this.running = false;
		}
	}
}
