import * as fs from 'fs';
import * as vscode from 'vscode';
import type * as lsp from 'vscode-languageclient/node';
import { isOldServer, requestModel } from './srpls';
import type { FromTree, ToTree, TreeRow } from './webview/messages';
import { details, enabled, inventory, menu, search, type Details, type InventoryNode } from './views/inventory';

export type { InventoryNode };


/**
 * Icon per kind, from assets/icons/<icon>-<variant>.svg: `up`/`down` (green/red) when the
 * admin state is known, else the grey `light`/`dark` pair.
 */
const ICONS: Record<string, string> = {
	lag: 'lag', pxc: 'pxc', card: 'card', xiom: 'xiom', mda: 'mda',
	'folder-l3': 'l3', 'folder-l2': 'l2', 'folder-sdp': 'sdp', 'folder-mirror': 'mirror',
	'folder-sap': 'sap',
	'subscriber-interface': 'subif', 'group-interface': 'grpif',
	'micro-segment-locator': 'usid', block: 'usid',
};

/** Links have one icon whatever they lead to, as do the two sides of a PXC, which are linked; connectors with a breakout get their own. */
function iconFor(node: InventoryNode): string | undefined {
	if (node.link || (node.kind === 'port' && node.attrs?.id?.startsWith('pxc-'))) {
		return 'link';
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

/** Services and SRv6 locators show their admin state as a built-in tick or cross. */
const TICKED = new Set(['vprn', 'vpls', 'epipe', 'ies', 'ipipe', 'mirror-dest', 'locator']);

/** Copies an interface's IP without the prefix length: 10.1.1.0/31 → 10.1.1.0. */
export async function copyAddress(node: InventoryNode): Promise<void> {
	const ip = node.attrs?.address?.split('/')[0];
	if (ip) {
		await vscode.env.clipboard.writeText(ip);
		void vscode.window.showInformationMessage(`Copied IP address '${ip}' for interface ${node.attrs?.id}`);
	}
}

/** The title, then one `Key: value` line per known setting, admin state last. */
function tooltip({ title, state, rows }: Details): string {
	const admin = state && `Admin State: ${state === 'up' ? 'Enabled' : 'Disabled'}`;
	return [title, ...rows.map(({ label, value }) => `${label}: ${value}`), admin].filter(Boolean).join('\n');
}

/**
 * The SR Tree view: the hardware, ports, routers and services of the model that srpls has of the config, in one
 * webview with the search and the Policy Viewer button. The page is media/srTree
 * (index.html, main.css) and its script src/webview/srTree.ts, which draws the rows like VS Code's own tree.
 */
export class InventoryView implements vscode.WebviewViewProvider {
	private roots: InventoryNode[] = [];
	private loaded = false;
	private srlinux = false; // the active config is SR Linux, which the tree does not do
	private policies = false; // whether the config has a policy or a filter, for the Policy Viewer
	private text = '';
	private uri?: vscode.Uri;
	private hideDisabled = false;
	private seq = 0;
	private view?: vscode.WebviewView;
	private readonly nodes = new Map<string, InventoryNode>(); // of the rows drawn, by id

	constructor(
		private readonly clientFor: (doc: vscode.TextDocument) => lsp.LanguageClient | undefined,
		private readonly extensionUri: vscode.Uri,
	) {}

	get visible(): boolean {
		return Boolean(this.view?.visible);
	}

	resolveWebviewView(view: vscode.WebviewView): void {
		this.view = view;
		const media = vscode.Uri.joinPath(this.extensionUri, 'media', 'srTree');
		const out = vscode.Uri.joinPath(this.extensionUri, 'out', 'webview');
		view.webview.options = { enableScripts: true, localResourceRoots: [media, out, vscode.Uri.joinPath(this.extensionUri, 'assets', 'icons')] };
		view.webview.onDidReceiveMessage((message: FromTree) => this.receive(message));
		view.onDidChangeVisibility(() => view.visible && void this.refresh()); // a hidden view catches up when shown
		view.onDidDispose(() => { this.view = undefined; });
		// index.html holds {{csp}}, {{css}} and {{js}}: the webview's source, its stylesheet and its built script.
		const html = fs.readFileSync(vscode.Uri.joinPath(media, 'index.html').fsPath, 'utf8');
		view.webview.html = html
			.replaceAll('{{csp}}', view.webview.cspSource)
			.replaceAll('{{css}}', view.webview.asWebviewUri(vscode.Uri.joinPath(media, 'main.css')).toString())
			.replaceAll('{{js}}', view.webview.asWebviewUri(vscode.Uri.joinPath(out, 'srTree.js')).toString());
		void this.refresh();
	}

	/** Shows the tree of doc, or of the active editor's config, or while a webview tab is in front that of the config that it shows. */
	async refresh(doc = vscode.window.activeTextEditor?.document ?? this.document): Promise<void> {
		if (!doc) {
			return; // no config is open: keep the current tree
		}
		const seq = ++this.seq;
		const client = doc.languageId === 'sros' ? this.clientFor(doc) : undefined; // the view is SR OS only
		let roots: InventoryNode[] = [];
		let loaded = false;
		let policies = false;
		if (client) {
			try {
				const model = await requestModel(client, doc);
				roots = model ? inventory(model) : [];
				loaded = Boolean(model);
				policies = Boolean(model && (Object.keys(model.policies).length || Object.keys(model.filters).length));
			} catch (err) {
				client.error('srpls/model failed', err, false); // to the srpls output channel
				if (isOldServer(err)) {
					roots = [{ label: 'srpls needs an update' }];
				}
			}
		}
		if (seq !== this.seq) {
			return; // a newer refresh started meanwhile: its result wins
		}
		this.uri = doc.uri;
		this.roots = roots;
		this.srlinux = doc.languageId === 'srlinux';
		this.policies = policies;
		this.loaded = loaded; // the empty-tree note is for a config that was read, not for a server that is starting or failed
		this.update();
	}

	/** The config that the tree shows, if it is still open. */
	get document(): vscode.TextDocument | undefined {
		return vscode.workspace.textDocuments.find((d) => d.uri.toString() === this.uri?.toString());
	}

	/** Shows a line of the config, keeping the focus here. */
	goTo(line: number | undefined): void {
		if (line !== undefined && this.uri) {
			void vscode.window.showTextDocument(this.uri, { selection: new vscode.Range(line, 0, line, 0), preserveFocus: true });
		}
	}

	private receive(message: FromTree): void {
		const node = (id: string) => this.nodes.get(id);
		if ('search' in message) {
			this.text = message.search;
			this.update();
		} else if ('open' in message) {
			const of = node(message.open);
			this.goTo(of?.to ?? of?.line); // a link goes to what it links to
		} else if ('copyAddress' in message) {
			const of = node(message.copyAddress);
			void (of && copyAddress(of));
		} else if ('statePaths' in message) {
			const of = node(message.statePaths);
			void (of?.path !== undefined && vscode.commands.executeCommand('srSyntax.tree.statePaths', { srIn: 'tree', srLabel: of.label, srPath: of.path }));
		} else if ('hideDisabled' in message) {
			this.hideDisabled = message.hideDisabled;
			this.update();
		} else if ('overview' in message) {
			void vscode.commands.executeCommand('srSyntax.showCanvas');
		} else {
			void vscode.commands.executeCommand('srSyntax.showPolicyFlow');
		}
	}

	private update(): void {
		if (!this.view) {
			return;
		}
		this.nodes.clear();
		const rows = search(this.hideDisabled ? enabled(this.roots) : this.roots, this.text).map((node) => this.row(node, ''));
		// oxlint-disable-next-line unicorn/require-post-message-target-origin -- the webview API takes no origin
		void this.view.webview.postMessage({ rows, loaded: this.loaded, hideDisabled: this.hideDisabled, policies: this.policies, srlinux: this.srlinux, found: this.hideDisabled ? search(this.roots, this.text).length > 0 : rows.length > 0 } satisfies ToTree);
	}

	/** A node as it is drawn. Its id is its place: what it is, in what it is in. */
	private row(node: InventoryNode, parent: string): TreeRow {
		let id = `${parent}/${node.path ?? node.attrs?.title ?? node.label}`;
		while (this.nodes.has(id)) {
			id += '+';
		}
		this.nodes.set(id, node);
		const told = details(node); // folders and groups have no config behind them
		const icon = iconFor(node);
		const file = (variant: string) => this.view!.webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'assets', 'icons', `${icon}-${variant}.svg`)).toString();
		return {
			id,
			label: node.label,
			description: node.detail,
			icon: icon
				? { light: file(node.state ?? 'light'), dark: file(node.state ?? 'dark') }
				: node.kind && TICKED.has(node.kind) && node.state ? (node.state === 'up' ? 'check' : 'close') : undefined,
			tooltip: told && tooltip(told),
			line: node.line !== undefined,
			address: Boolean(node.attrs?.address),
			statePaths: node.path !== undefined,
			open: Boolean(node.open), // closed, unless a search found something in it
			context: { ...menu(node), srIn: 'tree' },
			children: (node.children ?? []).map((child) => this.row(child, id)),
		};
	}
}
