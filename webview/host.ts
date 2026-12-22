// The extension host, as both webviews see it.

import type { WebviewMessage } from '../src/canvas/protocol';
import type { Range } from '../src/model';

declare function acquireVsCodeApi(): { postMessage(message: WebviewMessage): void };
const vscode = acquireVsCodeApi();

export const post = (message: WebviewMessage): void => vscode.postMessage(message);

/** Shows lines in the editor. */
export const show = (range: Range): void => post({ type: 'reveal', range });
