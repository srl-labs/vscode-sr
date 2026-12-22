// The messages between the extension host and the webviews. The host hands on the model of the config
// as srpls has it (src/model.ts), and a webview draws a view of that (src/views).

import type { Model, Range } from '../model';

/** Why there is nothing to draw. */
export type Notice = 'loading' | 'no-server' | 'old-server' | 'no-model' | 'closed' | 'empty';

export type HostMessage =
	| { type: 'model'; model: Model; uri: string } // the URI: files in two folders may have one name
	| { type: 'notice'; notice: Notice; file: string; detail?: string }
	| { type: 'cursor'; line: number }
	| { type: 'focus'; line: number }; // show what is around this line

export type WebviewMessage =
	| { type: 'ready' }
	| { type: 'refresh' }
	| { type: 'reveal'; range: Range }
	| { type: 'export'; name: string; svg: string; drawio: string }; // the flowchart shown, to save as either
