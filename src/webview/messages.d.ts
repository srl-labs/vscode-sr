// Types shared by the extension (src/statePaths.ts) and the state paths webview (src/webview/statePaths.ts).
// A .d.ts, so both TypeScript projects can use it without either emitting it.

/** A state leaf and its YANG type, as srpls.statePaths returns them. */
export interface StatePath {
	path: string;
	type: string;
}

/** What a YANG type accepts; unions list their member types. */
export interface TypeInfo {
	name: string;
	base: string;
	range?: string;
	length?: string;
	patterns?: string[];
	enums?: string[];
	fractionDigits?: number;
	leafref?: string;
	identity?: string;
	union?: TypeInfo[];
}

/** srpls.stateLeaf: a state node's description and, for a leaf, its type. */
export interface LeafInfo {
	description?: string;
	units?: string;
	default?: string[];
	type?: TypeInfo;
}

/** Extension → webview: the paths (or why there are none), or a node's info for the modal or a tooltip. */
export type ToWebview =
	| { paths: StatePath[] }
	| { loadError: string }
	| { path: string; tip?: boolean; info?: LeafInfo | null; error?: string };

/** Webview → extension: copy text, or describe a path (for a tooltip when tip is set). */
export type FromWebview = { copy: string } | { describe: string; tip?: boolean };

// The SR Tree view: the extension (src/inventory.ts) and its webview (src/webview/srTree.ts).

/** A row of the SR Tree, as it is drawn. */
export interface TreeRow {
	id: string; // its place in the tree, the same while the config is edited
	label: string;
	description?: string;
	icon?: { light: string; dark: string } | 'check' | 'close'; // the files' webview URIs, or a codicon
	tooltip?: string;
	line: boolean; // has a line of its own to go to
	address?: boolean; // has an IP address to copy
	statePaths?: boolean; // has a config path, so state paths
	open: boolean; // starts open: what a search found something in
	context: Record<string, string | boolean>; // for its context menu, see package.json's webview/context
	children: TreeRow[];
}

/** Extension → SR Tree: the rows, and whether a config was read, the admin-disabled ones are hidden and it has a policy or a filter. */
export interface ToTree {
	rows: TreeRow[];
	loaded: boolean;
	hideDisabled: boolean;
	policies: boolean;
	found: boolean; // the search finds something with admin-disabled items in: else hiding them changes nothing
	srlinux: boolean; // the config is SR Linux: say that the tree does not do it
}

/** SR Tree → extension. The first search also says that the page is ready. */
export type FromTree =
	| { search: string }
	| { open: string } // go to a row's line
	| { copyAddress: string }
	| { statePaths: string }
	| { hideDisabled: boolean }
	| { overview: true }
	| { policyViewer: true };
