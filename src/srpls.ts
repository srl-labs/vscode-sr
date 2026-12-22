// What the extension asks srpls beside what the language client does. The server has the open document:
// a question has its URI and config paths, and never its text.

import type * as vscode from 'vscode';
import * as lsp from 'vscode-languageclient/node';
import type { Model } from './model';
import type { LeafInfo, StatePath } from './webview/messages';

/** What a config says. `null` if the server does not have the document yet. */
export const requestModel = (client: lsp.LanguageClient, doc: vscode.TextDocument): Promise<Model | null> =>
	client.sendRequest<Model | null>('srpls/model', { textDocument: { uri: doc.uri.toString() } });

const command = <T>(client: lsp.LanguageClient, name: string, uri: vscode.Uri, argument: string | number): Promise<T> =>
	client.sendRequest<T>('workspace/executeCommand', { command: name, arguments: [uri.toString(), argument] });

/** The config path of the object that a line is in. `null` if it is in none, as in a classic config. */
export const requestPathAt = (client: lsp.LanguageClient, uri: vscode.Uri, line: number) => command<string | null>(client, 'srpls.pathAt', uri, line);

/** The state leaves of the object at a config path: /state/port[port-id=1/1/c1/1]/oper-state. */
export const requestStatePaths = (client: lsp.LanguageClient, uri: vscode.Uri, path: string) => command<StatePath[]>(client, 'srpls.statePaths', uri, path);

export const requestStateLeaf = (client: lsp.LanguageClient, uri: vscode.Uri, path: string) => command<LeafInfo | null>(client, 'srpls.stateLeaf', uri, path);

/** Whether the server is one from before the request. */
export const isOldServer = (err: unknown): boolean => err instanceof lsp.ResponseError && err.code === lsp.ErrorCodes.MethodNotFound;
