import { ItemView, type WorkspaceLeaf, debounce, setIcon } from 'obsidian';
import type { TrackingStore } from '../local/trackingStore';
import type { VaultFileInfo } from '../local/vaultPort';
import { basename } from '../shared/paths';
import {
	SHARED_GROUP_ORDER,
	STATE_LABEL,
	canCancel,
	canDownload,
	canRefresh,
	canSend,
	canShare,
} from '../shared/state';
import type { DocState, TrackingRecord } from '../shared/types';

export const VIEW_TYPE_LUMIN = 'lumin-panel';

/** Cloud actions are optional so the view works (read-only) without them. */
export interface ViewActions {
	openFile(path: string): void;
	share?(path: string): void;
	send?(path: string): void;
	refresh?(record: TrackingRecord): void;
	refreshAll?(): void;
	download?(record: TrackingRecord): void;
	cancel?(record: TrackingRecord): void;
	openInLumin?(record: TrackingRecord): void;
}

export interface ViewHost {
	store: TrackingStore;
	listPdfs(): VaultFileInfo[];
	isConnected(): boolean;
	actions: ViewActions;
	panelOpened(): void;
	panelClosed(): void;
	/** Fires `cb` when vault files change; returns an unsubscribe function. */
	onVaultChange(cb: () => void): () => void;
}

type Tab = 'local' | 'shared';

export class LuminView extends ItemView {
	private tab: Tab = 'local';
	private filter = '';
	private bodyEl!: HTMLElement;
	private readonly cleanups: Array<() => void> = [];
	private readonly requestRender = debounce(() => this.renderBody(), 150, true);

	constructor(
		leaf: WorkspaceLeaf,
		private readonly host: ViewHost,
	) {
		super(leaf);
	}

	getViewType(): string {
		return VIEW_TYPE_LUMIN;
	}

	getDisplayText(): string {
		return 'Lumin';
	}

	getIcon(): string {
		return 'file-signature';
	}

	async onOpen(): Promise<void> {
		this.contentEl.empty();
		this.contentEl.addClass('lumin-view');
		this.renderHeader();
		this.bodyEl = this.contentEl.createDiv({ cls: 'lumin-body' });
		this.cleanups.push(this.host.store.onChange(() => this.requestRender()));
		this.cleanups.push(this.host.onVaultChange(() => this.requestRender()));
		this.renderBody();
		this.host.panelOpened();
	}

	async onClose(): Promise<void> {
		for (const c of this.cleanups.splice(0)) c();
		this.host.panelClosed();
	}

	/** Called by the plugin when connection state changes. */
	refreshView(): void {
		this.requestRender();
	}

	private renderHeader(): void {
		const header = this.contentEl.createDiv({ cls: 'lumin-header' });
		const tabs = header.createDiv({ cls: 'lumin-tabs', attr: { role: 'tablist' } });
		const mk = (id: Tab, label: string): void => {
			const b = tabs.createEl('button', {
				text: label,
				cls: 'lumin-tab',
				attr: { role: 'tab', 'aria-selected': String(this.tab === id) },
			});
			b.toggleClass('is-active', this.tab === id);
			b.addEventListener('click', () => {
				this.tab = id;
				tabs.querySelectorAll('.lumin-tab').forEach((el) => {
					el.toggleClass('is-active', el === b);
					el.setAttr('aria-selected', String(el === b));
				});
				this.renderBody();
			});
		};
		mk('local', 'Local');
		mk('shared', 'Shared workspace');
	}

	private renderBody(): void {
		if (!this.bodyEl) return;
		this.bodyEl.empty();
		if (this.tab === 'local') this.renderLocal();
		else this.renderShared();
	}

	private renderLocal(): void {
		const el = this.bodyEl;
		const search = el.createEl('input', {
			type: 'search',
			cls: 'lumin-search',
			attr: { placeholder: 'Filter PDFs', 'aria-label': 'Filter PDFs' },
		});
		search.value = this.filter;
		search.addEventListener('input', () => {
			this.filter = search.value;
			this.renderList(list);
		});
		el.createDiv({
			cls: 'lumin-hint',
			text: 'Files here stay on this device. Nothing is uploaded until you choose share or send.',
		});
		const list = el.createDiv({ cls: 'lumin-list' });
		this.renderList(list);
	}

	private renderList(list: HTMLElement): void {
		list.empty();
		const q = this.filter.trim().toLowerCase();
		const pdfs = this.host.listPdfs().filter((f) => q === '' || f.path.toLowerCase().includes(q));
		if (pdfs.length === 0) {
			list.createDiv({ cls: 'lumin-empty', text: q ? 'No matching PDFs.' : 'No PDFs in this vault.' });
			return;
		}
		const a = this.host.actions;
		for (const f of pdfs) {
			const state = this.host.store.stateOf(f.path);
			const row = this.row(list, basename(f.path), parentFolder(f.path), state, () => a.openFile(f.path));
			if (a.share && canShare(state)) this.button(row, 'upload-cloud', 'Share to workspace', () => a.share?.(f.path));
			if (a.send && canSend(state)) this.button(row, 'pen-line', 'Send for signature', () => a.send?.(f.path));
		}
	}

	private renderShared(): void {
		const el = this.bodyEl;
		const a = this.host.actions;
		const bar = el.createDiv({ cls: 'lumin-toolbar' });
		if (!this.host.isConnected()) {
			bar.createDiv({ cls: 'lumin-hint', text: 'Not connected. Run "Connect account" to share or send documents.' });
		} else if (a.refreshAll) {
			this.button(bar, 'refresh-cw', 'Refresh status', () => a.refreshAll?.(), 'Refresh status');
		}
		const records = this.host.store.all();
		if (records.length === 0) {
			el.createDiv({ cls: 'lumin-empty', text: 'Nothing shared yet. Documents you share or send appear here.' });
			return;
		}
		const groups = new Map<DocState, TrackingRecord[]>();
		for (const r of records) groups.set(r.status, [...(groups.get(r.status) ?? []), r]);
		for (const state of SHARED_GROUP_ORDER) {
			const items = groups.get(state);
			if (!items || items.length === 0) continue;
			const section = el.createDiv({ cls: 'lumin-group' });
			section.createDiv({ cls: 'lumin-group-title', text: `${STATE_LABEL[state]} (${items.length})` });
			const list = section.createDiv({ cls: 'lumin-list' });
			items.sort((x, y) => y.updatedAt.localeCompare(x.updatedAt));
			for (const r of items) {
				const sub = [r.title, r.sourceMissing ? 'Local file deleted' : parentFolder(r.sourcePath)]
					.filter(Boolean)
					.join(' · ');
				const row = this.row(list, basename(r.sourcePath), sub, r.status, () =>
					a.openFile(r.sourceMissing ? r.notePath : r.sourcePath),
				);
				if (a.openInLumin && r.url) this.button(row, 'external-link', 'Open in Lumin', () => a.openInLumin?.(r));
				if (a.refresh && canRefresh(r.status)) this.button(row, 'refresh-cw', 'Refresh status', () => a.refresh?.(r));
				if (a.download && canDownload(r.status)) this.button(row, 'download', 'Download signed copy', () => a.download?.(r));
				if (a.send && canSend(r.status) && !r.sourceMissing) {
					this.button(row, 'pen-line', 'Send for signature', () => a.send?.(r.sourcePath));
				}
				if (a.cancel && canCancel(r.status)) this.button(row, 'x-circle', 'Cancel signature request', () => a.cancel?.(r));
				this.button(row, 'file-text', 'Open tracking note', () => a.openFile(r.notePath));
			}
		}
	}

	private row(list: HTMLElement, title: string, subtitle: string, state: DocState, onOpen: () => void): HTMLElement {
		const row = list.createDiv({ cls: 'lumin-row' });
		const main = row.createDiv({ cls: 'lumin-row-main', attr: { role: 'button', tabindex: '0' } });
		main.createDiv({ cls: 'lumin-row-title', text: title });
		if (subtitle) main.createDiv({ cls: 'lumin-row-sub', text: subtitle });
		main.addEventListener('click', onOpen);
		main.addEventListener('keydown', (e) => {
			if (e.key === 'Enter') onOpen();
		});
		row.createSpan({ cls: `lumin-badge lumin-badge-${state}`, text: STATE_LABEL[state] });
		return row.createDiv({ cls: 'lumin-row-actions' });
	}

	private button(parent: HTMLElement, icon: string, label: string, onClick: () => void, text?: string): void {
		const b = parent.createEl('button', { cls: 'clickable-icon lumin-action', attr: { 'aria-label': label } });
		setIcon(b, icon);
		if (text) b.createSpan({ text, cls: 'lumin-action-text' });
		b.addEventListener('click', (e) => {
			e.stopPropagation();
			onClick();
		});
	}
}

function parentFolder(path: string): string {
	const i = path.lastIndexOf('/');
	return i > 0 ? path.slice(0, i) : '';
}
