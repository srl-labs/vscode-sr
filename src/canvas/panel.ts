import * as crypto from 'crypto';
import * as path from 'path';
import * as vscode from 'vscode';
import * as lsp from 'vscode-languageclient/node';
import type { Blocks, HostMessage, Nos, WebviewMessage } from './protocol';

const LANGUAGES = new Set<string>(['sros', 'srlinux']);

/**
 * SR Canvas: a panel beside the editor that lays the config out by what it means: topology,
 * routing, policies, filters, QoS, system. It follows the SR config being edited, redraws as it
 * changes, and keeps editor and canvas pointing at the same place: a click on the canvas shows
 * the lines, the cursor selects what is drawn for them.
 */
export class CanvasPanel implements vscode.Disposable {
	private panel?: vscode.WebviewPanel;
	private doc?: vscode.TextDocument; // the config on the canvas
	private ready = false; // the webview has loaded and listens
	private seq = 0;
	private timer?: NodeJS.Timeout;
	private readonly shown = vscode.window.createTextEditorDecorationType({
		isWholeLine: true,
		backgroundColor: new vscode.ThemeColor('editor.rangeHighlightBackground'),
	});

	constructor(
		private readonly extensionUri: vscode.Uri,
		private readonly clientFor: (doc: vscode.TextDocument) => lsp.LanguageClient | undefined,
		/** What the server detected for a document, for the canvas header. */
		private readonly detected: (uri: string) => { version?: string; platform?: string } | undefined,
	) {}

	/** Opens the canvas beside the editor, or brings it forward. */
	show(doc: vscode.TextDocument): void {
		this.doc = doc;
		if (this.panel) {
			this.panel.reveal(undefined, true);
			void this.refresh();
			return;
		}
		const root = vscode.Uri.joinPath(this.extensionUri, 'out', 'webview');
		const icon = (theme: string) => vscode.Uri.joinPath(this.extensionUri, 'assets', 'icons', `router-${theme}.svg`);
		this.panel = vscode.window.createWebviewPanel('srCanvas', 'SR Canvas', { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, {
			enableScripts: true,
			retainContextWhenHidden: true,
			localResourceRoots: [root],
		});
		this.panel.iconPath = { light: icon('light'), dark: icon('dark') };
		this.panel.webview.onDidReceiveMessage((message: WebviewMessage) => this.receive(message));
		this.panel.onDidDispose(() => {
			this.panel = undefined;
			this.ready = false;
			clearTimeout(this.timer);
			this.clearShown();
		});
		this.panel.webview.html = this.html(this.panel.webview, root);
	}

	/** The canvas follows the SR config being edited. Other editors leave it as it is. */
	follow(editor: vscode.TextEditor | undefined): void {
		if (this.panel && editor && LANGUAGES.has(editor.document.languageId) && editor.document !== this.doc) {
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
		if (this.panel && byUser && event.textEditor.document === this.doc) {
			this.clearShown();
			this.post({ type: 'cursor', line: event.selections[0].active.line });
		}
	}

	async refresh(): Promise<void> {
		const doc = this.doc;
		if (!this.panel || !this.ready || !doc) {
			return;
		}
		const seq = ++this.seq;
		const file = path.basename(doc.fileName);
		this.panel.title = `SR Canvas: ${file}`;

		const client = this.clientFor(doc);
		if (!client) {
			this.post({ type: 'notice', notice: 'no-server', file });
			return;
		}
		try {
			const blocks = await client.sendRequest('workspace/executeCommand', {
				command: 'srpls.blocks',
				arguments: [doc.uri.toString(), doc.getText(), doc.languageId],
			}) as Blocks | null;
			if (seq !== this.seq) {
				return; // a newer refresh started meanwhile: its result wins
			}
			if (blocks) {
				const { version, platform } = this.detected(doc.uri.toString()) ?? {};
				this.post({ type: 'config', blocks, file, nos: doc.languageId as Nos, version: version || undefined, platform: platform || undefined });
			} else {
				this.post({ type: 'notice', notice: 'empty', file });
			}
		} catch (err) {
			if (seq !== this.seq) {
				return;
			}
			const detail = err instanceof Error ? err.message : String(err);
			// An srpls from before the command existed answers "unknown command: srpls.blocks".
			this.post({ type: 'notice', notice: detail.includes('unknown command') ? 'old-server' : 'no-server', file, detail });
		}
	}

	dispose(): void {
		clearTimeout(this.timer);
		this.panel?.dispose();
		this.shown.dispose();
	}

	private post(message: HostMessage): void {
		void this.panel?.webview.postMessage(message);
	}

	private receive(message: WebviewMessage): void {
		switch (message.type) {
			case 'ready':
				this.ready = true;
				void this.refresh();
				break;
			case 'refresh':
				void this.refresh();
				break;
			case 'reveal':
				void this.reveal(message.line, message.endLine);
				break;
		}
	}

	/** Shows the lines of what was clicked on the canvas, in the editor that has the config (not on top of the canvas). */
	private async reveal(line: number, endLine: number): Promise<void> {
		const doc = this.doc;
		if (!doc || line >= doc.lineCount) {
			return;
		}
		const open = vscode.window.visibleTextEditors.find((e) => e.document === doc);
		const column = open?.viewColumn ?? (this.panel?.viewColumn === vscode.ViewColumn.One ? vscode.ViewColumn.Two : vscode.ViewColumn.One);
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
	<link rel="stylesheet" href="${asset('canvas.css')}">
	<title>SR Canvas</title>
</head>
<body>
	<div id="root"></div>
	<script nonce="${nonce}" src="${asset('canvas.js')}"></script>
</body>
</html>`;
	}
}
