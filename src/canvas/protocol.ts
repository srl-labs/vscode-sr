// Types shared by the extension host and the SR Canvas webview.

/** One `name value` line directly inside a block. */
export interface Leaf {
	name: string;
	value?: string;
	line: number;
}

/** A config block: a container, or a list entry with its key. */
export interface Block {
	id: number;
	kw: string;
	key?: string;
	list?: boolean;
	state?: 'up' | 'down';
	implied?: boolean; // state is the model default, not written in the config
	line: number;
	endLine: number;
	leaves?: Leaf[];
	children?: Block[];
}

/** Block `from` points at block `to` through `leaf` (or through its own key). */
export interface Ref {
	from: number;
	to: number;
	leaf: string;
	value?: string;
	line: number;
	byKey?: boolean;
}

/** A reference whose target is not in the document. */
export interface Missing {
	from: number;
	leaf: string;
	value: string;
	target: string; // what it should point at, e.g. "routing-policy policy"
	line: number;
}

/** The document as the srpls.blocks command returns it. */
export interface Blocks {
	format: 'brace' | 'flat' | 'classic';
	model: boolean; // false: read by structure alone, without YANG
	nodes: Block[];
	refs: Ref[];
	missing: Missing[];
}

export type Nos = 'sros' | 'srlinux';

/** What the canvas shows when there is nothing to draw. */
export type Notice = 'loading' | 'no-server' | 'old-server' | 'no-model' | 'empty';

export type HostMessage =
	| { type: 'config'; blocks: Blocks; file: string; nos: Nos; version?: string; platform?: string }
	| { type: 'notice'; notice: Notice; file: string; detail?: string }
	| { type: 'cursor'; line: number };

export type WebviewMessage =
	| { type: 'ready' }
	| { type: 'reveal'; line: number; endLine: number }
	| { type: 'refresh' };
