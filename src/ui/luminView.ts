import { ItemView, Menu, type WorkspaceLeaf, debounce, setIcon } from 'obsidian';
import type { TrackingStore } from '../local/trackingStore';
import type { VaultFileInfo } from '../local/vaultPort';
import {
	type PanelItem,
	type ZoneFilter,
	buildPanelItems,
	countByZone,
	describeItem,
	filterItems,
	viewHint,
	zoneTooltip,
} from '../shared/panelItems';
import { ACTIVITY_ICON, type ActivityEntry, describeActivity, groupByDay, lastUploadOf } from '../shared/activity';
import { canCancel, canDownload, canRefresh, canSend } from '../shared/state';
import type { TrackingRecord } from '../shared/types';

export const VIEW_TYPE_LUMIN = 'lumin-panel';

/** Cloud actions are optional so the view works (read-only) without them. */
export interface ViewActions {
	openFile(path: string): void;
	/** Upload a Local PDF (asks to connect first if needed). */
	upload?(path: string): void;
	/** Open the uploaded document in Lumin on the web. */
	view?(record: TrackingRecord): void;
	/** Upload the edited local file as a new Lumin document. */
	newVersion?(record: TrackingRecord): void;
	send?(path: string): void;
	refresh?(record: TrackingRecord): void;
	refreshAll?(): void;
	download?(record: TrackingRecord): void;
	cancel?(record: TrackingRecord): void;
}

export interface ViewHost {
	store: TrackingStore;
	listPdfs(): VaultFileInfo[];
	isConnected(): boolean;
	/** Activity log, newest first. */
	activity(): readonly ActivityEntry[];
	clearActivity(): void;
	actions: ViewActions;
	panelOpened(): void;
	panelClosed(): void;
	/** Fires `cb` when vault files change; returns an unsubscribe function. */
	onVaultChange(cb: () => void): () => void;
}

type Tab = 'files' | 'activity';

const FILTERS: ZoneFilter[] = ['all', 'local', 'uploaded'];
const FILTER_LABEL: Record<ZoneFilter, string> = { all: 'All', local: 'Local', uploaded: 'Uploaded' };

/**
 * The Lumin panel, in two tabs:
 * - Files: every PDF in the vault, labelled Local or "Last uploaded on …",
 *   with Upload or View as the main action and the rest in a menu.
 * - Activity: what the plugin did, newest first (on this device only).
 */
export class LuminView extends ItemView {
	private tab: Tab = 'files';
	private zone: ZoneFilter = 'all';
	private query = '';
	private tabsEl!: HTMLElement;
	private filesEl!: HTMLElement;
	private activityEl!: HTMLElement;
	private toolbarEl!: HTMLElement;
	private listEl!: HTMLElement;
	private readonly cleanups: Array<() => void> = [];
	private readonly requestRender = debounce(() => this.render(), 150, true);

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
		this.tabsEl = this.contentEl.createDiv({ cls: 'lumin-tabs', attr: { role: 'tablist', 'aria-label': 'Lumin panel' } });
		this.filesEl = this.contentEl.createDiv({ cls: 'lumin-tabpanel', attr: { role: 'tabpanel', id: 'lumin-tab-files' } });
		this.activityEl = this.contentEl.createDiv({ cls: 'lumin-tabpanel', attr: { role: 'tabpanel', id: 'lumin-tab-activity' } });
		const search = this.filesEl.createEl('input', {
			type: 'search',
			cls: 'lumin-search',
			attr: { placeholder: 'Search PDFs', 'aria-label': 'Search PDFs' },
		});
		search.addEventListener('input', () => {
			this.query = search.value;
			this.renderList();
		});
		this.toolbarEl = this.filesEl.createDiv({ cls: 'lumin-toolbar' });
		this.listEl = this.filesEl.createDiv({ cls: 'lumin-list', attr: { role: 'list' } });
		this.cleanups.push(this.host.store.onChange(() => this.requestRender()));
		this.cleanups.push(this.host.onVaultChange(() => this.requestRender()));
		this.render();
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

	private items(): PanelItem[] {
		const log = this.host.activity();
		return buildPanelItems(this.host.listPdfs(), this.host.store.all(), (path) => lastUploadOf(log, path));
	}

	private render(): void {
		if (!this.listEl) return;
		this.renderTabs();
		this.filesEl.toggle(this.tab === 'files');
		this.activityEl.toggle(this.tab === 'activity');
		if (this.tab === 'files') {
			this.renderToolbar();
			this.renderList();
		} else {
			this.renderActivity();
		}
	}

	private renderTabs(): void {
		const bar = this.tabsEl;
		bar.empty();
		const tabs: Array<[Tab, string, string]> = [
			['files', 'Files', 'files'],
			['activity', 'Activity', 'history'],
		];
		for (const [id, label, icon] of tabs) {
			const b = bar.createEl('button', {
				cls: 'lumin-tab',
				attr: { role: 'tab', 'aria-selected': String(this.tab === id), 'aria-controls': `lumin-tab-${id}` },
			});
			b.toggleClass('is-active', this.tab === id);
			setIcon(b.createSpan({ cls: 'lumin-tab-icon' }), icon);
			b.createSpan({ text: label });
			b.addEventListener('click', () => {
				if (this.tab === id) return;
				this.tab = id;
				this.render();
			});
		}
	}

	private renderActivity(): void {
		const el = this.activityEl;
		el.empty();
		const log = this.host.activity();
		if (log.length === 0) {
			el.createDiv({
				cls: 'lumin-empty',
				text: this.host.actions.send
					? 'Nothing here yet. Exports, uploads, signature requests and status changes show up here.'
					: 'Nothing here yet. Exports and uploads show up here.',
			});
			return;
		}
		const head = el.createDiv({ cls: 'lumin-toolbar' });
		head.createSpan({ cls: 'lumin-activity-note', text: 'On this device only' });
		const clear = head.createEl('button', { cls: 'clickable-icon lumin-action', attr: { 'aria-label': 'Clear activity' } });
		setIcon(clear, 'trash-2');
		clear.addEventListener('click', () => this.host.clearActivity());

		const now = Date.now();
		const list = el.createDiv({ cls: 'lumin-activity' });
		for (const group of groupByDay(log, now)) {
			list.createDiv({ cls: 'lumin-activity-day', text: group.label });
			for (const e of group.entries) {
				const row = list.createDiv({
					cls: `lumin-activity-row is-${e.kind}`,
					attr: { role: 'button', tabindex: '0', 'aria-label': describeActivity(e) },
				});
				setIcon(row.createSpan({ cls: 'lumin-activity-icon' }), ACTIVITY_ICON[e.kind]);
				const body = row.createDiv({ cls: 'lumin-activity-body' });
				body.createDiv({ cls: 'lumin-activity-text', text: describeActivity(e) });
				body.createDiv({
					cls: 'lumin-activity-time',
					text: new Date(e.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }),
				});
				const open = (): void => this.host.actions.openFile(e.kind === 'downloaded' && e.detail ? e.detail : e.path);
				row.addEventListener('click', open);
				row.addEventListener('keydown', (ev) => {
					if (ev.key === 'Enter') open();
				});
			}
		}
	}

	private renderToolbar(): void {
		const bar = this.toolbarEl;
		bar.empty();
		const counts = countByZone(this.items());
		const chips = bar.createDiv({ cls: 'lumin-filters', attr: { role: 'tablist', 'aria-label': 'Filter by status' } });
		for (const f of FILTERS) {
			const b = chips.createEl('button', {
				cls: 'lumin-filter',
				text: `${FILTER_LABEL[f]} ${counts[f]}`,
				attr: { role: 'tab', 'aria-selected': String(this.zone === f) },
			});
			b.toggleClass('is-active', this.zone === f);
			b.addEventListener('click', () => {
				this.zone = f;
				this.render();
			});
		}
		const a = this.host.actions;
		if (this.host.isConnected() && a.refreshAll) {
			const r = bar.createEl('button', { cls: 'clickable-icon lumin-action', attr: { 'aria-label': 'Refresh status' } });
			setIcon(r, 'refresh-cw');
			r.addEventListener('click', () => a.refreshAll?.());
		}
	}

	private renderList(): void {
		const list = this.listEl;
		list.empty();
		const all = this.items();
		const items = filterItems(all, this.zone, this.query);
		if (!this.host.isConnected()) {
			list.createDiv({ cls: 'lumin-hint', text: 'Local files stay on this device. Upload asks you to connect your Lumin account first.' });
		}
		if (items.length === 0) {
			const empty =
				all.length === 0
					? 'No PDFs in this vault yet. Export a note with "Export to PDF (Advanced)" or add a PDF.'
					: this.query
						? 'No matching PDFs.'
						: this.zone === 'uploaded'
							? 'Nothing uploaded yet. Upload a PDF to see it here.'
							: 'Every PDF has been uploaded to Lumin.';
			list.createDiv({ cls: 'lumin-empty', text: empty });
			return;
		}
		const now = Date.now();
		for (const item of items) this.renderRow(list, item, now);
	}

	private renderRow(list: HTMLElement, item: PanelItem, now: number): void {
		const a = this.host.actions;
		const r = item.record;
		const row = list.createDiv({ cls: `lumin-row is-${item.zone}`, attr: { role: 'listitem' } });
		row.toggleClass('is-missing', item.missing);

		const main = row.createDiv({ cls: 'lumin-row-main', attr: { role: 'button', tabindex: '0', 'aria-label': `Open ${item.name}` } });
		main.createDiv({ cls: 'lumin-row-title', text: item.name });

		// The label leads the line under the name, so long names get the full width (D-29).
		const line = main.createDiv({
			cls: `lumin-row-sub lumin-zone-${item.zone} lumin-state-${item.state}`,
			attr: { title: zoneTooltip(item) },
		});
		line.toggleClass('is-changed', item.change === 'edited');
		setIcon(line.createSpan({ cls: 'lumin-zone-icon' }), item.zone === 'uploaded' ? 'upload' : 'hard-drive');
		line.createSpan({ cls: 'lumin-row-subtext', text: describeItem(item, now) });

		const open = (): void => a.openFile(item.missing && r ? r.notePath : item.path);
		main.addEventListener('click', open);
		main.addEventListener('keydown', (e) => {
			if (e.key === 'Enter') open();
		});

		const actions = row.createDiv({ cls: 'lumin-row-actions' });
		if (r && item.change === 'edited' && r.status !== 'signing' && a.newVersion) {
			const nv = actions.createEl('button', { cls: 'clickable-icon lumin-action lumin-new-version', attr: { 'aria-label': 'Upload new version' } });
			setIcon(nv, 'file-up');
			nv.addEventListener('click', (e) => {
				e.stopPropagation();
				a.newVersion?.(r);
			});
		}
		if (item.zone === 'local' && a.upload) {
			this.textButton(actions, 'upload', 'Upload', 'Upload to Lumin', () => a.upload?.(item.path), true);
		} else if (r && a.view) {
			const hint = viewHint(item, now);
			const b = this.textButton(actions, 'external-link', 'View', hint, () => a.view?.(r), false);
			b.setAttr('title', hint);
			if (!r.url) b.setAttr('disabled', 'true');
		}
		const more = actions.createEl('button', { cls: 'clickable-icon lumin-action', attr: { 'aria-label': 'More actions' } });
		setIcon(more, 'more-horizontal');
		more.addEventListener('click', (e) => {
			e.stopPropagation();
			this.menu(item).showAtMouseEvent(e);
		});
	}

	private menu(item: PanelItem): Menu {
		const a = this.host.actions;
		const r = item.record;
		const m = new Menu();
		const add = (title: string, icon: string, fn: () => void): void => {
			m.addItem((i) => i.setTitle(title).setIcon(icon).onClick(fn));
		};
		if (!item.missing) add('Open PDF', 'file', () => a.openFile(item.path));
		if (a.send && !item.missing && canSend(item.state)) add('Send for signature', 'pen-line', () => a.send?.(item.path));
		if (r) {
			if (a.newVersion && !item.missing) {
				m.addItem((i) => {
					i.setTitle(item.change === 'none' ? 'Upload new version (no changes found)' : 'Upload new version')
						.setIcon('file-up')
						.onClick(() => a.newVersion?.(r));
					if (r.status === 'signing') {
						i.setTitle(a.cancel ? 'Upload new version (cancel the request first)' : 'Upload new version (cancel the request in Lumin first)').setDisabled(true);
					}
				});
			}
			if (a.refresh && canRefresh(r.status)) add('Refresh status', 'refresh-cw', () => a.refresh?.(r));
			if (a.download && canDownload(r.status)) add('Download signed copy', 'download', () => a.download?.(r));
			if (r.signedCopyPath) add('Open signed copy', 'file-check', () => a.openFile(r.signedCopyPath!));
			if (a.cancel && canCancel(r.status)) add('Cancel signature request', 'x-circle', () => a.cancel?.(r));
			m.addSeparator();
			add('Open tracking note', 'file-text', () => a.openFile(r.notePath));
		}
		return m;
	}

	private textButton(parent: HTMLElement, icon: string, text: string, label: string, onClick: () => void, cta: boolean): HTMLButtonElement {
		const b = parent.createEl('button', { cls: 'lumin-primary', attr: { 'aria-label': label } });
		b.toggleClass('mod-cta', cta);
		setIcon(b.createSpan({ cls: 'lumin-primary-icon' }), icon);
		b.createSpan({ text });
		b.addEventListener('click', (e) => {
			e.stopPropagation();
			onClick();
		});
		return b;
	}
}
