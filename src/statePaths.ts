import * as fs from 'fs';
import * as vscode from 'vscode';
import type * as lsp from 'vscode-languageclient/node';
import { requestStateLeaf, requestStatePaths } from './srpls';
import type { FromWebview, ToWebview } from './webview/messages';

const errorText = (err: unknown) => err instanceof Error ? err.message : String(err);

/**
 * Shows the state paths of the config object at a path as a searchable tree, with each leaf's type;
 * each row has a button that copies its full path. The rows down to the object start open.
 * Clicking a type shows what it accepts, from srpls.stateLeaf.
 * The panel opens at once and shows a spinner until the paths are there: the server may have to read the state YANG first.
 * The page is media/statePaths (index.html, main.css) and its script src/webview/statePaths.ts.
 */
export function showStatePaths(
	title: string,
	path: string,
	doc: vscode.TextDocument,
	client: lsp.LanguageClient,
	extensionUri: vscode.Uri,
): void {
	const media = vscode.Uri.joinPath(extensionUri, 'media', 'statePaths');
	const script = vscode.Uri.joinPath(extensionUri, 'out', 'webview', 'statePaths.js');
	const panel = vscode.window.createWebviewPanel('srStatePaths', `State: ${title}`, vscode.ViewColumn.Active, {
		enableScripts: true,
		localResourceRoots: [media, vscode.Uri.joinPath(extensionUri, 'out', 'webview')],
		enableFindWidget: true,
		retainContextWhenHidden: true, // else switching tabs reloads the page and the paths are gone
	});
	panel.iconPath = vscode.Uri.joinPath(extensionUri, 'assets', 'icons', `file-${doc.languageId}.svg`);
	// oxlint-disable-next-line unicorn/require-post-message-target-origin -- the webview API takes no origin
	const post = (message: ToWebview) => panel.webview.postMessage(message);
	panel.webview.onDidReceiveMessage(async (msg: FromWebview) => {
		if ('copy' in msg) {
			await vscode.env.clipboard.writeText(msg.copy);
			void vscode.window.showInformationMessage(`Copied ${msg.copy}`);
			return;
		}
		try {
			void post({ path: msg.describe, tip: msg.tip, info: await requestStateLeaf(client, doc.uri, msg.describe) });
		} catch (err) {
			void post({ path: msg.describe, tip: msg.tip, error: errorText(err) });
		}
	});
	// index.html holds {{csp}}, {{css}} and {{js}}: the webview's source, its stylesheet and its built script.
	const html = fs.readFileSync(vscode.Uri.joinPath(media, 'index.html').fsPath, 'utf8');
	panel.webview.html = html
		.replaceAll('{{csp}}', panel.webview.cspSource)
		.replaceAll('{{css}}', panel.webview.asWebviewUri(vscode.Uri.joinPath(media, 'main.css')).toString())
		.replaceAll('{{js}}', panel.webview.asWebviewUri(script).toString());
	requestStatePaths(client, doc.uri, path).then(
		(paths) => post({ paths }),
		(err: unknown) => post({ loadError: errorText(err) }),
	);
}
