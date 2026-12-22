import * as crypto from 'crypto';
import * as path from 'path';
import * as vscode from 'vscode';
import type * as lsp from 'vscode-languageclient/node';
import type { Range } from '../model';
import { isOldServer, requestModel } from '../srpls';
import { needsYang } from '../views/access';
import type { HostMessage, WebviewMessage } from './protocol';

/** What makes one webview of a config differ from another. */
export interface PanelKind {
	viewType: string;
	title: string; // `SR Overview`, shown as `SR Overview: file.cfg`
	script: string; // the bundle in out/webview: `canvas` loads canvas.js and canvas.css
	icon: string; // assets/icons/<icon>-{light,dark}.svg
	follows: boolean; // switch to whichever SR OS config becomes active, or stay with the one it was opened on
}

export const CANVAS: PanelKind = { viewType: 'srCanvas', title: 'SR Overview', script: 'canvas', icon: 'router', follows: true };
export const POLICY_FLOW: PanelKind = { viewType: 'srPolicyFlow', title: 'Policy Viewer', script: 'flow', icon: 'router', follows: false };

/**
 * A panel (a tab in the editor's group, not a split) that draws the model that srpls has of the config: the SR
 * Canvas (topology, routing, policies, filters, QoS, system) or the policy flow (one policy or filter
 * as a flowchart). It hands the model to the webview as it is. It redraws as the config changes and keeps editor and panel pointing at the same
 * place: a click in the panel shows the lines, the cursor selects what is drawn for them.
 */
export class ViewPanel implements vscode.Disposable {
	private panel?: vscode.WebviewPanel;
	private doc?: vscode.TextDocument; // the config on the canvas
	private ready = false; // the webview has loaded and listens
	private drawn?: string; // the URI of the config that is drawn, if one is and not a notice
	private seq = 0;
	private timer?: NodeJS.Timeout;
	private focusLine?: number; // sent once the config is there
	private readonly shown = vscode.window.createTextEditorDecorationType({
		isWholeLine: true,
		backgroundColor: new vscode.ThemeColor('editor.rangeHighlightBackground'),
	});

	constructor(
		private readonly kind: PanelKind,
		private readonly extensionUri: vscode.Uri,
		private readonly clientFor: (doc: vscode.TextDocument) => lsp.LanguageClient | undefined,
		private readonly activated: (doc: vscode.TextDocument) => void, // the tab came to the front
	) {}

	/** Opens the panel as a tab next to the editor's, or brings it forward; focus: the line to show what is around. */
	show(doc: vscode.TextDocument, focus?: number): void {
		this.doc = doc;
		this.focusLine = focus;
		if (this.panel) {
			this.panel.reveal(undefined, true);
			void this.refresh();
			return;
		}
		const root = vscode.Uri.joinPath(this.extensionUri, 'out', 'webview');
		const icon = (theme: string) => vscode.Uri.joinPath(this.extensionUri, 'assets', 'icons', `${this.kind.icon}-${theme}.svg`);
		this.panel = vscode.window.createWebviewPanel(this.kind.viewType, this.kind.title, { viewColumn: vscode.ViewColumn.Active }, {
			enableScripts: true,
			retainContextWhenHidden: true,
			localResourceRoots: [root],
		});
		this.panel.iconPath = { light: icon('light'), dark: icon('dark') };
		this.panel.webview.onDidReceiveMessage((message: WebviewMessage) => this.receive(message));
		this.panel.onDidChangeViewState(({ webviewPanel }) => {
			if (webviewPanel.active && this.doc) {
				this.activated(this.doc);
			}
		});
		this.panel.onDidDispose(() => {
			this.panel = undefined;
			this.ready = false;
			clearTimeout(this.timer);
			this.clearShown();
		});
		this.panel.webview.html = this.html(this.panel.webview, root);
	}

	/** The config on the canvas. One that was closed and opened again is another document with the same URI. */
	get document(): vscode.TextDocument | undefined {
		if (this.doc?.isClosed) {
			const uri = this.doc.uri.toString();
			this.doc = vscode.workspace.textDocuments.find((doc) => doc.uri.toString() === uri) ?? this.doc;
		}
		return this.doc;
	}

	/** Shows a line of the config, as a click on the canvas does. */
	goTo(line: number | undefined): void {
		if (line !== undefined) {
			void this.reveal({ line, endLine: line });
		}
	}

	/** The canvas follows the SR OS config being edited. Other editors leave it as it is. */
	follow(editor: vscode.TextEditor | undefined): void {
		if (this.panel && this.kind.follows && editor && editor.document.languageId === 'sros' && editor.document !== this.doc) {
			this.doc = editor.document;
			void this.refresh();
		}
	}

	/** Redraws shortly after the config changed, or the server learned more about it (a YANG model loaded). */
	changed(uri: string): void {
		if (this.panel && uri === this.doc?.uri.toString()) {
			clearTimeout(this.timer);
			this.timer = setTimeout(() => void this.refresh(), 250);
		}
	}

	/** The cursor moved in the editor: select what is drawn for that line. */
	cursor(event: vscode.TextEditorSelectionChangeEvent): void {
		// Only where the user went. Selections the canvas sets itself would echo back.
		const byUser = event.kind === vscode.TextEditorSelectionChangeKind.Mouse || event.kind === vscode.TextEditorSelectionChangeKind.Keyboard;
		if (this.panel && byUser && event.textEditor.document === this.document) {
			this.clearShown();
			this.post({ type: 'cursor', line: event.selections[0].active.line });
		}
	}

	async refresh(): Promise<void> {
		const doc = this.document;
		if (!this.panel || !this.ready || !doc) {
			return;
		}
		const seq = ++this.seq;
		const file = path.basename(doc.fileName);
		this.panel.title = `${this.kind.title}: ${file}`;

		if (doc.isClosed) {
			this.closed(doc, file);
			return;
		}
		const client = this.clientFor(doc);
		if (!client) {
			this.post({ type: 'notice', notice: 'no-server', file });
			return;
		}
		try {
			const model = await requestModel(client, doc);
			if (seq !== this.seq) {
				return; // a newer refresh started meanwhile: its result wins
			}
			if (!model && doc.isClosed) {
				this.closed(doc, file);
			} else if (!model) {
				this.post({ type: 'notice', notice: 'loading', file }); // not read yet: changed() follows once it is
			} else if (needsYang(model)) {
				this.post({ type: 'notice', notice: 'no-model', file });
			} else {
				this.drawn = doc.uri.toString();
				this.post({ type: 'model', model, uri: this.drawn });
				if (this.focusLine !== undefined) {
					this.post({ type: 'focus', line: this.focusLine });
					this.focusLine = undefined;
				}
			}
		} catch (err) {
			if (seq !== this.seq) {
				return;
			}
			this.post({ type: 'notice', notice: isOldServer(err) ? 'old-server' : 'no-server', file, detail: err instanceof Error ? err.message : String(err) });
		}
	}

	dispose(): void {
		clearTimeout(this.timer);
		this.panel?.dispose();
		this.shown.dispose();
	}

	/** The server only has open documents: a drawing stays as it is, and without one there is a note. */
	private closed(doc: vscode.TextDocument, file: string): void {
		if (this.drawn !== doc.uri.toString()) {
			this.post({ type: 'notice', notice: 'closed', file });
		}
	}

	private post(message: HostMessage): void {
		if (message.type === 'notice') {
			this.drawn = undefined;
		}
		void this.panel?.webview.postMessage(message);
	}

	/** Saves the flowchart next to the config, as SVG or draw.io: the extension that is picked says which. */
	private async save({ name, svg, drawio }: { name: string; svg: string; drawio: string }): Promise<void> {
		const file = name.replaceAll(/[^\w.-]+/g, '-').replaceAll(/^-|-$/g, '');
		const uri = await vscode.window.showSaveDialog({
			defaultUri: this.doc && vscode.Uri.joinPath(this.doc.uri, '..', `${file}.svg`),
			filters: { SVG: ['svg'], 'draw.io': ['drawio'] },
			saveLabel: 'Export',
		});
		if (uri) {
			await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(uri.path.endsWith('.drawio') ? drawio : svg));
		}
	}

	private receive(message: WebviewMessage): void {
		switch (message.type) {
			case 'ready':
				this.ready = true;
				this.drawn = undefined;
				void this.refresh();
				break;
			case 'refresh':
				void this.refresh();
				break;
			case 'reveal':
				void this.reveal(message.range);
				break;
			case 'export':
				void this.save(message);
				break;
		}
	}

	/** Shows the lines of what was clicked on the canvas, in the editor that has the config (not on top of the canvas). */
	private async reveal({ line, endLine }: Range): Promise<void> {
		let doc = this.document;
		if (doc?.isClosed) {
			try {
				doc = this.doc = await vscode.workspace.openTextDocument(doc.uri);
			} catch (err) {
				void vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
				return;
			}
		}
		if (!doc || line >= doc.lineCount) {
			return;
		}
		const open = vscode.window.visibleTextEditors.find((e) => e.document === doc);
		// Where the config already shows, else the panel's own group: the editor's tab comes forward, no split.
		const column = open?.viewColumn ?? this.panel?.viewColumn ?? vscode.ViewColumn.Active;
		const start = new vscode.Position(line, 0);
		const editor = await vscode.window.showTextDocument(doc, { viewColumn: column, preserveFocus: true, selection: new vscode.Range(start, start) });
		const range = new vscode.Range(start, new vscode.Position(Math.min(endLine, doc.lineCount - 1), 0));
		editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
		this.clearShown();
		editor.setDecorations(this.shown, [range]);
	}

	private clearShown(): void {
		for (const editor of vscode.window.visibleTextEditors) {
			editor.setDecorations(this.shown, []);
		}
	}

	private html(webview: vscode.Webview, root: vscode.Uri): string {
		const nonce = crypto.randomBytes(16).toString('hex');
		const asset = (name: string) => webview.asWebviewUri(vscode.Uri.joinPath(root, name)).toString();
		return `<!DOCTYPE html>
<html lang="en">
<head>
	<meta charset="UTF-8">
	<meta name="viewport" content="width=device-width, initial-scale=1.0">
	<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src ${webview.cspSource} data:; font-src ${webview.cspSource};">
	<link rel="stylesheet" href="${asset(`${this.kind.script}.css`)}">
	<title>${this.kind.title}</title>
</head>
<body>
	<div id="root"></div>
	<script nonce="${nonce}" src="${asset(`${this.kind.script}.js`)}"></script>
</body>
</html>`;
	}
}
