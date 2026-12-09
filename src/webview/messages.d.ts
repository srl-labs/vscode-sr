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
