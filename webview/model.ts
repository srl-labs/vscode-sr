// The parsed config with the lookups every view needs: parents, references both ways, stable ids.

import type { Block, Blocks, Missing, Nos, Ref } from '../src/canvas/protocol';

export interface Doc {
	nos: Nos;
	config: Blocks;
	roots: Block[]; // top-level blocks, looking through SR OS `configure`
	byId: Map<number, Block>;
	parent: Map<number, Block>;
	out: Map<number, Ref[]>; // references leaving a block
	in: Map<number, Ref[]>; // references arriving at a block
	missing: Map<number, Missing[]>;
}

export const children = (b: Block | undefined, kw: string): Block[] => b?.children?.filter((c) => c.kw === kw) ?? [];
export const child = (b: Block | undefined, kw: string, key?: string): Block | undefined =>
	b?.children?.find((c) => c.kw === kw && (key === undefined || c.key === key));
export const dig = (b: Block | undefined, ...kws: string[]): Block | undefined => kws.reduce<Block | undefined>((n, kw) => child(n, kw), b);
export const leaf = (b: Block | undefined, name: string): string | undefined => b?.leaves?.find((l) => l.name === name)?.value;
export const has = (b: Block | undefined, name: string): boolean => (b?.leaves ?? []).some((l) => l.name === name);
export const join = (...parts: Array<string | undefined | false>): string => parts.filter(Boolean).join(' ');
export const dots = (...parts: Array<string | undefined | false>): string => parts.filter(Boolean).join(' · ');
export const label = (b: Block): string => (b.key ? `${b.kw} ${b.key}` : b.kw);

function push<T>(map: Map<number, T[]>, key: number, value: T): void {
	const list = map.get(key);
	if (list) {
		list.push(value);
	} else {
		map.set(key, [value]);
	}
}

export function buildDoc(config: Blocks, nos: Nos): Doc {
	// SR OS wraps the whole config in `configure { }`.
	let roots = config.nodes;
	while (roots.length === 1 && roots[0].kw === 'configure' && !roots[0].key && roots[0].children?.length) {
		roots = roots[0].children;
	}
	const doc: Doc = { nos, config, roots, byId: new Map(), parent: new Map(), out: new Map(), in: new Map(), missing: new Map() };
	const index = (b: Block, parent?: Block) => {
		doc.byId.set(b.id, b);
		if (parent) {
			doc.parent.set(b.id, parent);
		}
		for (const c of b.children ?? []) {
			index(c, b);
		}
	};
	roots.forEach((b) => index(b));

	for (const r of config.refs) {
		if (doc.byId.has(r.from) && doc.byId.has(r.to)) {
			push(doc.out, r.from, r);
			push(doc.in, r.to, r);
		}
	}
	for (const m of config.missing) {
		if (doc.byId.has(m.from)) {
			push(doc.missing, m.from, m);
		}
	}
	return doc;
}

/** The blocks from the top level down to b. */
export function pathOf(doc: Doc, b: Block): Block[] {
	const path: Block[] = [];
	for (let n: Block | undefined = b; n; n = doc.parent.get(n.id)) {
		path.unshift(n);
	}
	return path;
}

/** `kw key` of a block and everything around it: the same across re-parses, where numeric ids shift. */
export function keyOf(doc: Doc, b: Block): string {
	return pathOf(doc, b).map(label).join('/');
}

export function walk(b: Block, fn: (b: Block) => void): void {
	fn(b);
	for (const c of b.children ?? []) {
		walk(c, fn);
	}
}

/** Whether b is ancestor, or inside it. */
export function within(doc: Doc, b: Block, ancestor: Block): boolean {
	for (let n: Block | undefined = b; n; n = doc.parent.get(n.id)) {
		if (n === ancestor) {
			return true;
		}
	}
	return false;
}

/** References from b or anything in it to outside it, or the other way round. */
export function refsAcross(doc: Doc, b: Block, direction: 'out' | 'in'): Ref[] {
	const refs: Ref[] = [];
	walk(b, (n) => {
		for (const r of doc[direction].get(n.id) ?? []) {
			const other = doc.byId.get(direction === 'out' ? r.to : r.from)!;
			if (!within(doc, other, b)) {
				refs.push(r);
			}
		}
	});
	return refs;
}

/** The innermost block around a document line. */
export function blockAt(doc: Doc, line: number): Block | undefined {
	let best: Block | undefined;
	for (const b of doc.byId.values()) {
		// Flat files interleave blocks, so the tightest range wins, not the first match.
		if (b.line <= line && line <= b.endLine && (!best || b.endLine - b.line <= best.endLine - best.line)) {
			best = b;
		}
	}
	return best;
}

/** The first setting of a block that says something about it. */
const telling = (b: Block) => (b.leaves ?? []).find((l) => l.name !== 'admin-state' && l.name !== 'description');
const text = (name: string, value?: string) => (value ? `${name} ${value}` : name);

/** What a block is about, in a few words: its description, else its first setting, else what it holds. */
export function summarize(b: Block): string | undefined {
	const description = leaf(b, 'description');
	if (description) {
		return description;
	}
	const first = telling(b);
	if (first) {
		return text(first.name, first.value);
	}
	// A wrapper says nothing itself: `subinterface 0 { ipv4 { address 10.0.0.1/31 { } } }` is about the address.
	let level = b.children ?? [];
	for (let depth = 0; depth < 3 && level.length; depth++) {
		for (const c of level) {
			if (c.list && c.key) {
				return label(c);
			}
			const l = telling(c);
			if (l) {
				return text(l.name, l.value);
			}
		}
		level = level.flatMap((c) => c.children ?? []);
	}
	return undefined;
}

/** Every setting under a block as `path value`, plain containers folded into the path. */
function flatten(b: Block | undefined, limit = 6): string[] {
	const out: string[] = [];
	const visit = (n: Block, prefix: string) => {
		for (const l of n.leaves ?? []) {
			if (out.length < limit) {
				out.push(join(prefix, l.name === 'name' ? undefined : l.name, l.value));
			}
		}
		for (const c of n.children ?? []) {
			visit(c, c.list ? join(prefix, label(c)) : c.kw);
		}
	};
	if (b) {
		visit(b, '');
	}
	return out;
}

const CONDITIONS = ['from', 'match', 'to'];
const RESULTS = ['action', 'then', 'default-action'];

/** A policy or filter entry as a sentence: `prefix-list loopbacks → accept`. */
export function sentence(b: Block): string | undefined {
	const conditions = CONDITIONS.flatMap((kw) => flatten(child(b, kw)));
	const results = RESULTS.flatMap((kw) => {
		const act = child(b, kw);
		// `action-type accept` and `policy-result accept` read as just `accept`.
		return leaf(act, 'action-type') ?? leaf(act, 'policy-result') ?? flatten(act, 2);
	});
	if (!conditions.length && !results.length) {
		return summarize(b);
	}
	return `${conditions.join(', ') || 'any'} → ${results.join(', ') || '…'}`;
}
