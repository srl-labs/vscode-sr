import * as vscode from 'vscode';
import * as lsp from 'vscode-languageclient/node';
import { showStatePaths } from './statePaths';
import type { LeafInfo, StatePath } from './webview/messages';

export interface InventoryNode {
	label: string;
	line: number; // -1 for group headings and hardware implied by port ids
	detail?: string;
	kind?: string; // object keyword: card, port, sap, ...
	state?: 'up' | 'down'; // admin state, when known
	attrs?: Record<string, string>; // id plus selected config leaves
	children?: InventoryNode[];
}

const ATTR_LABELS: Array<[string, string]> = [
	['name', 'Name'], ['card-type', 'Type'], ['mda-type', 'Type'], ['xiom-type', 'Type'],
	['description', 'Description'], ['address', 'Address'], ['far-end', 'Far End'], ['delivery-type', 'Delivery Type'], ['customer', 'Customer'],
	['breakout', 'Breakout'], ['mode', 'Mode'], ['encap-type', 'Encapsulation'], ['mtu', 'MTU'],
	['flavour', 'Type'], ['ip-prefix', 'Prefix'], ['block', 'Block'], ['algorithm', 'Algorithm'],
];

/** c4-25g → "c4-25g (4 × 25G)" */
function pretty(key: string, value: string): string {
	const m = key === 'breakout' ? /^c(\d+)-(\d+)g$/i.exec(value) : null;
	return m ? `${value} (${m[1]} × ${m[2]}G)` : value;
}

/**
 * Icon per kind, from assets/icons/<icon>-<variant>.svg: `up`/`down` (green/red) when the
 * admin state is known, else the grey `light`/`dark` pair.
 */
const ICONS: Record<string, string> = {
	lag: 'lag', card: 'card', xiom: 'xiom', mda: 'mda',
	'folder-l3': 'l3', 'folder-l2': 'l2', 'folder-sdp': 'sdp',
	'spoke-sdp': 'spoke', 'mesh-sdp': 'mesh', 'folder-sap': 'sap',
	'subscriber-interface': 'subif', 'group-interface': 'grpif',
};

/** A SAP takes the icon of what it sits on (lag-1:100 → LAG, 1/1/c1/1:10 → port); connectors with a breakout get their own. */
function iconFor(node: InventoryNode): string | undefined {
	if (node.kind === 'sap') {
		return node.attrs?.id?.startsWith('lag-') ? 'lag' : 'port';
	}
	if (node.kind === 'port') {
		return node.attrs?.breakout ? 'breakout' : 'port';
	}
	if (node.kind === 'interface') {
		return node.attrs?.id === 'system' ? 'sysif' : 'router';
	}
	if (node.kind === 'router') {
		return ({ base: 'cog', management: 'mgmt' } as Record<string, string>)[node.attrs?.id?.toLowerCase() ?? ''];
	}
	return node.kind && ICONS[node.kind];
}

/** Services show their admin state as a built-in tick or cross. */
const SERVICES = new Set(['vprn', 'vpls', 'epipe', 'ies', 'ipipe', 'mirror-dest']);

/** Copies an interface's IP without the prefix length: 10.1.1.0/31 → 10.1.1.0. */
export async function copyAddress(node: InventoryNode): Promise<void> {
	const ip = node.attrs?.address?.split('/')[0];
	if (ip) {
		await vscode.env.clipboard.writeText(ip);
		void vscode.window.showInformationMessage(`Copied IP address '${ip}' for interface ${node.attrs?.id}`);
	}
}

/** "MDA 2", then one `Key: value` row per known setting, admin state last. */
function tooltip(node: InventoryNode): vscode.MarkdownString {
	const title = node.attrs?.title ?? node.label;
	const md = new vscode.MarkdownString();
	md.supportHtml = true; // hovers only allow `<span style="color:#hex;">`
	md.appendMarkdown('**');
	md.appendText(title);
	md.appendMarkdown('**\n\n');
	for (const [key, label] of ATTR_LABELS) {
		const value = node.attrs?.[key];
		if (value) {
			md.appendMarkdown(`${label}: `);
			md.appendText(pretty(key, value));
			md.appendMarkdown('  \n');
		}
	}
	if (node.state) {
		md.appendMarkdown(node.state === 'up'
			? 'Admin State: <span style="color:#3fb950;">Enabled</span>'
			: 'Admin State: <span style="color:#f85149;">Disabled</span>');
	}
	return md;
}

/** Explorer tree of hardware, ports, routers and services, built by the srpls.inventory command. */
export class InventoryProvider implements vscode.TreeDataProvider<InventoryNode> {
	private roots: InventoryNode[] = [];
	private uri?: vscode.Uri;
	private text = ''; // the text roots were built from: node lines point into it
	private hideDisabled = false;
	private seq = 0;
	private readonly changed = new vscode.EventEmitter<void>();
	readonly onDidChangeTreeData = this.changed.event;

	constructor(
		private readonly clientFor: (doc: vscode.TextDocument) => lsp.LanguageClient | undefined,
		private readonly extensionUri: vscode.Uri,
	) {}

	async refresh(): Promise<void> {
		const doc = vscode.window.activeTextEditor?.document;
		if (!doc) {
			return; // focus moved off editors (e.g. into this view): keep the current tree
		}
		const seq = ++this.seq;
		const text = doc.getText();
		const client = doc.languageId === 'sros' ? this.clientFor(doc) : undefined; // the view is SR OS only
		let roots: InventoryNode[] = [];
		if (client) {
			try {
				roots = (await client.sendRequest('workspace/executeCommand', {
					command: 'srpls.inventory',
					arguments: [doc.uri.toString(), text, doc.languageId],
				}) as InventoryNode[] | null) ?? [];
			} catch (err) {
				client.error('srpls.inventory failed', err, false); // to the srpls output channel
			}
		}
		if (seq !== this.seq) {
			return; // a newer refresh started meanwhile: its result wins
		}
		this.uri = doc.uri;
		this.text = text;
		this.roots = roots;
		this.changed.fire();
	}

	/** Opens every state leaf of the node's config object, e.g. /state/port[port-id=1/1/c1/1]/oper-state. */
	statePaths(node: InventoryNode): void {
		const doc = vscode.workspace.textDocuments.find((d) => d.uri.toString() === this.uri?.toString());
		const client = doc && this.clientFor(doc);
		if (!client) {
			return;
		}
		const request = (command: string, ...args: unknown[]) =>
			client.sendRequest('workspace/executeCommand', { command, arguments: [doc.uri.toString(), ...args] });
		showStatePaths(
			node.label,
			request('srpls.statePaths', this.text, node.line) as Thenable<StatePath[]>, // the text the tree's lines are from
			(path) => request('srpls.stateLeaf', path) as Thenable<LeafInfo | null>,
			this.extensionUri,
		);
	}

	dispose(): void {
		this.changed.dispose();
	}

	setHideDisabled(hide: boolean): void {
		this.hideDisabled = hide;
		void vscode.commands.executeCommand('setContext', 'srInventory.hideDisabled', hide);
		this.changed.fire();
	}

	getChildren(node?: InventoryNode): InventoryNode[] {
		const nodes = node ? node.children ?? [] : this.roots;
		// Folders and groups (not in the config: line -1) go too once everything in them is hidden.
		return this.hideDisabled ? nodes.filter((n) => n.state !== 'down' && (n.line >= 0 || this.getChildren(n).length)) : nodes;
	}

	getTreeItem(node: InventoryNode): vscode.TreeItem {
		const S = vscode.TreeItemCollapsibleState;
		const open = node.line < 0 || node.kind === 'card' || node.kind === 'xiom' || node.kind === 'mda';
		const state = !this.getChildren(node).length ? S.None : open ? S.Expanded : S.Collapsed;
		const item = new vscode.TreeItem(node.label, state);
		item.description = node.detail;
		const icon = iconFor(node);
		if (icon) {
			const file = (variant: string) => vscode.Uri.joinPath(this.extensionUri, 'assets', 'icons', `${icon}-${variant}.svg`);
			item.iconPath = node.state ? file(node.state) : { light: file('light'), dark: file('dark') };
		} else if (node.kind && SERVICES.has(node.kind) && node.state) {
			item.iconPath = node.state === 'up'
				? new vscode.ThemeIcon('check', new vscode.ThemeColor('charts.green'))
				: new vscode.ThemeIcon('close', new vscode.ThemeColor('charts.red'));
		}
		// Inline buttons: state paths for anything in the config, copy for addresses.
		item.contextValue = [node.line >= 0 && 'object', node.attrs?.address && 'hasAddress'].filter(Boolean).join(' ');
		if (node.attrs) { // folders and groups have no config behind them
			item.tooltip = tooltip(node);
		}
		if (node.line >= 0) {
			item.command = {
				command: 'vscode.open',
				title: 'Go to',
				arguments: [this.uri, { selection: new vscode.Range(node.line, 0, node.line, 0) }],
			};
		}
		return item;
	}
}
