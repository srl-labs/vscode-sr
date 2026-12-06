// A lens is one tab of the canvas: three columns that read left to right as
// "who uses it → the thing → what it uses", with links between rows of neighbouring columns.
// This file has the pieces every lens shares, and the lenses that come straight out of the
// references between blocks: policies, filters, QoS, routing.

import type { Block, Ref } from '../src/canvas/protocol';
import { children, dig, keyOf, label, leaf, pathOf, refsAcross, sentence, summarize, walk, within, type Doc } from './model';

export type Icon = 'port' | 'lag' | 'l2' | 'l3' | 'router' | 'mgmt' | 'sdp';

export interface Item {
	id: string;
	title: string;
	block?: Block; // what it shows in the inspector and the editor
	meta?: string; // right-aligned facts
	state?: 'off' | 'undefined' | 'unused';
	children?: Item[];
}

export interface Group {
	id: string;
	title: string;
	meta?: string; // said once for the whole group, e.g. the type of an MDA
	icon?: Icon;
	items: Item[];
}

export interface Column {
	title: string;
	groups: Group[];
}

/** From an item to an item in a later column. */
export interface Link {
	from: string;
	to: string;
}

export interface Lens {
	id: string;
	title: string;
	count?: number; // shown on the tab
	glance: Array<[string, string]>; // what is in it, for the overview: `Services`, `VPRN 12 · VPLS 15`
	columns: Column[];
	links: Link[];
	sheet?: Block[]; // a lens without columns shows these blocks in full instead
	itemOf: Map<number, string>; // block → the item that stands for it
}

export const off = (...blocks: Array<Block | undefined>): 'off' | undefined => (blocks.some((b) => b?.state === 'down') ? 'off' : undefined);

export class LensBuilder {
	readonly columns: Column[];
	readonly links: Link[] = [];
	readonly itemOf = new Map<number, string>();
	private readonly groups = new Map<string, Group>();
	private readonly items = new Map<string, Item>();
	private readonly linked = new Set<string>();

	constructor(readonly doc: Doc, titles: string[]) {
		this.columns = titles.map((title) => ({ title, groups: [] }));
	}

	group(column: number, id: string, title: string, icon?: Icon, meta?: string): Group {
		let g = this.groups.get(id);
		if (!g) {
			g = { id, title, icon, meta, items: [] };
			this.groups.set(id, g);
			this.columns[column].groups.push(g);
		}
		return g;
	}

	/** Makes an item, or returns the one with that id. Its block, and any extra ones, resolve to it from now on. */
	item(id: string, fields: Omit<Item, 'id'>, ...also: Array<Block | undefined>): Item {
		let item = this.items.get(id);
		if (!item) {
			item = { id, ...fields };
			this.items.set(id, item);
		}
		for (const b of [fields.block, ...also]) {
			if (b && !this.itemOf.has(b.id)) {
				this.itemOf.set(b.id, id);
			}
		}
		return item;
	}

	get(id: string): Item | undefined {
		return this.items.get(id);
	}

	/** The item standing for a block: its own, else that of the nearest block around it. */
	find(b: Block | undefined): string | undefined {
		for (let n = b; n; n = this.doc.parent.get(n.id)) {
			const id = this.itemOf.get(n.id);
			if (id) {
				return id;
			}
		}
		return undefined;
	}

	link(from: string | undefined, to: string | undefined): void {
		if (from && to && from !== to && !this.linked.has(`${from}>${to}`)) {
			this.linked.add(`${from}>${to}`);
			this.links.push({ from, to });
		}
	}

	/** `glance` says which columns list things worth counting; by default all of them. */
	lens(id: string, title: string, count?: number, glance?: Array<[string, string]>): Lens {
		for (const column of this.columns) {
			column.groups = column.groups.filter((g) => g.items.length);
		}
		glance ??= this.columns.filter((c) => c.groups.length).map((c): [string, string] => [c.title, tally(c)]);
		return { id, title, count, glance, columns: this.columns, links: this.links, itemOf: this.itemOf };
	}
}

/** `VPRN 12 · VPLS 15`: what a column holds. */
export function tally(column: Column): string {
	return column.groups.map((g) => `${g.title} ${g.items.length}`).join(' · ');
}

/** `3 entries`, or for a list of values the first of them: `10.0.0.0/24 +2`. */
function contents(entries: Block[]): string | undefined {
	if (!entries.length) {
		return undefined;
	}
	const [first] = entries;
	if (entries.every((e) => /^\d+$/.test(e.key ?? ''))) {
		return `${entries.length} ${entries.length === 1 ? first.kw : first.kw.replace(/y$/, 'ie') + 's'}`;
	}
	return `${first.key}${entries.length > 1 ? ` +${entries.length - 1}` : ''}`;
}

// Blocks inside a policy section that apply policies rather than define them: `acl interface ethernet-1/1.0`.
const APPLIERS = new Set(['interface', 'subinterface']);

/**
 * A lens over one kind of policy (routing policies, filters, QoS), built from references alone:
 * the middle column lists what the sections define, the left one whatever in the rest of the config
 * points at those, and the right one the definitions that others are made of (prefix lists, communities).
 */
export function usageLens(doc: Doc, id: string, title: string, sectionKws: string[], titles: [string, string, string]): Lens | undefined {
	const sections = doc.roots.filter((b) => sectionKws.includes(b.kw));
	if (!sections.length) {
		return undefined;
	}
	const L = new LensBuilder(doc, titles);

	// What a section defines: its list entries, directly or under plain containers (`filter match-list ip-prefix-list "x"`).
	interface Def { kind: string; block: Block }
	const defs: Def[] = [];
	const collect = (b: Block, path: string[], depth: number) => {
		for (const c of b.children ?? []) {
			if (c.list) {
				defs.push({ kind: [...path, c.kw].join(' '), block: c });
			} else if (depth < 3) {
				collect(c, [...path, c.kw], depth + 1);
			}
		}
	};
	sections.forEach((s) => collect(s, [], 0));
	const defOf = new Map<number, Def>();
	for (const d of defs) {
		walk(d.block, (n) => defOf.set(n.id, d));
	}
	const applies = (kind: string) => APPLIERS.has(kind.split(' ').pop()!);

	// A kind that other kinds are built from goes right: policies use prefix lists, never the reverse.
	const parts = new Set<string>();
	for (const d of defs) {
		if (applies(d.kind)) {
			continue;
		}
		walk(d.block, (n) => {
			for (const r of doc.out.get(n.id) ?? []) {
				const target = defOf.get(r.to);
				if (target && target.kind !== d.kind) {
					parts.add(target.kind);
				}
			}
		});
	}
	const columnOf = (kind: string) => (applies(kind) ? 0 : parts.has(kind) ? 2 : 1);

	const used = new Set<Block>();
	for (const d of defs) {
		const column = columnOf(d.kind);
		const entries = (d.block.children ?? []).filter((c) => c.list);
		const item = L.item(`${column}:${keyOf(doc, d.block)}`, {
			title: d.block.key ?? d.block.kw, block: d.block, state: off(d.block),
			meta: leaf(d.block, 'description') ?? contents(entries) ?? summarize(d.block),
		});
		item.children = entries.map((e) => L.item(`${column}:${keyOf(doc, e)}`, { title: label(e), block: e, meta: sentence(e), state: off(e) }));
		L.group(column, `${column}:${d.kind}`, d.kind).items.push(item);
	}

	/** The row for something outside the sections that points into them: `router Base › bgp › group ibgp`. */
	const applier = (from: Block, via: string | undefined): string => {
		const path = pathOf(doc, from);
		const owner = path.findLast((b) => b.list) ?? path[0];
		// Rows group under the object they belong to: a router, a service, an interface.
		const top = path[0].list || path.length === 1 ? path[0] : path[1];
		const below = (b: Block) => path.slice(path.indexOf(top) + 1, path.indexOf(b) + 1);
		// With nothing keyed between the object and the leaf, each container that points is a row of its own:
		// a VPRN's `bgp-ipvpn mpls vrf-import` and `vrf-export`.
		if (owner === top) {
			const row = `0:${keyOf(doc, from)}`;
			const item = L.item(row, { title: below(from).map((b) => b.kw).join(' ') || via || label(top), block: from, state: off(from) });
			if (!L.group(0, `0:${keyOf(doc, top)}`, label(top)).items.includes(item)) {
				L.group(0, `0:${keyOf(doc, top)}`, label(top)).items.push(item);
			}
			return row;
		}
		// `bgp › group ibgp`, but `sap lag-1:100` rather than `interface to-ce1 › sap lag-1:100`:
		// the row is named from the last keyed block before it on, and that block goes to the side.
		const chain = below(owner);
		const before = chain.slice(0, -1).findLastIndex((b) => b.list);
		const row = `0:${keyOf(doc, owner)}`;
		const item = L.item(row, { title: chain.slice(before + 1).map(label).join(' › '), block: owner, state: off(owner), meta: before >= 0 ? chain[before].key : undefined });
		if (!L.group(0, `0:${keyOf(doc, top)}`, label(top)).items.includes(item)) {
			L.group(0, `0:${keyOf(doc, top)}`, label(top)).items.push(item);
		}
		// What of the owner does the pointing: `export`, `ingress filter`.
		const how = path.slice(path.indexOf(owner) + 1).map((b) => b.kw).slice(0, 2).join(' ') || via;
		if (how && !item.meta?.split(' · ').includes(how)) {
			item.meta = item.meta ? `${item.meta} · ${how}` : how;
		}
		return row;
	};

	for (const d of defs) {
		for (const r of refsAcross(doc, d.block, 'in')) {
			const from = doc.byId.get(r.from)!;
			used.add(d.block);
			L.link(defOf.has(from.id) ? L.find(from) : applier(from, r.byKey ? undefined : r.leaf), L.find(doc.byId.get(r.to)));
		}
	}

	// What is pointed at but not defined shows where it should have been.
	for (const [from, list] of doc.missing) {
		for (const m of list) {
			const [section, ...rest] = m.target.split(' ');
			if (!sectionKws.includes(section)) {
				continue;
			}
			const kind = rest.join(' ') || section;
			const column = columnOf(kind) || 1;
			const ghost = L.item(`x:${m.target}:${m.value}`, { title: m.value, state: 'undefined' });
			const group = L.group(column, `${column}:${kind}`, kind);
			if (!group.items.includes(ghost)) {
				group.items.push(ghost);
			}
			const source = doc.byId.get(from)!;
			L.link(defOf.has(from) ? L.find(source) : applier(source, m.leaf), ghost.id);
		}
	}

	// With a model, references are complete enough to say what nothing uses.
	if (doc.config.model) {
		const usedKinds = new Set(defs.filter((d) => used.has(d.block)).map((d) => d.kind));
		for (const d of defs) {
			const item = L.get(`${columnOf(d.kind)}:${keyOf(doc, d.block)}`);
			if (item && !item.state && usedKinds.has(d.kind) && !used.has(d.block) && !applies(d.kind)) {
				item.state = 'unused';
			}
		}
	}
	// The overview counts what is defined, not where it is applied.
	const lens = L.lens(id, title, defs.filter((d) => !applies(d.kind)).length);
	lens.glance = lens.columns.slice(1).filter((c) => c.groups.length).map((c) => [c.title, tally(c)]);
	return lens;
}

/** `2 groups · 5 neighbors`: the lists a block holds. */
function census(b: Block): string | undefined {
	const counts = new Map<string, number>();
	for (const c of b.children ?? []) {
		if (c.list) {
			counts.set(c.kw, (counts.get(c.kw) ?? 0) + 1);
		}
	}
	return [...counts].slice(0, 3).map(([kw, n]) => `${n} ${n === 1 ? kw : kw.replace(/y$/, 'ie') + 's'}`).join(' · ') || undefined;
}

/** Children of a routing instance that are not protocols: they show on the Topology tab. */
const NOT_PROTOCOLS = new Set(['interface', 'vxlan-interface', 'sap', 'spoke-sdp', 'mesh-sdp', 'protocols', 'bridge-table']);

/**
 * Routing: the interfaces of each routing instance, the protocols configured in it, and what those
 * use from elsewhere (policies, keychains, BFD templates). An interface links to every protocol it runs.
 */
export function routingLens(doc: Doc, facts: (iface: Block) => string | undefined): Lens | undefined {
	const instances = doc.nos === 'sros'
		? [...doc.roots.filter((b) => b.kw === 'router'), ...children(doc.roots.find((b) => b.kw === 'service'), 'vprn')]
		: doc.roots.filter((b) => b.kw === 'network-instance' && leaf(b, 'type') !== 'mac-vrf');
	if (!instances.length) {
		return undefined;
	}
	const L = new LensBuilder(doc, ['Interfaces', 'Protocols', 'Uses']);
	let count = 0;

	/** A protocol block and what is in it, two levels deep; the inspector has the rest. */
	const protocol = (b: Block, depth: number): ReturnType<LensBuilder['item']> => {
		const inner = (b.children ?? []).filter((c) => c.list || c.children?.length || c.leaves?.length);
		const item = L.item(`1:${keyOf(doc, b)}`, { title: label(b), block: b, state: off(b), meta: (depth === 0 && census(b)) || sentence(b) || summarize(b) });
		if (depth < 2) {
			item.children = inner.map((c) => protocol(c, depth + 1));
		}
		return item;
	};

	for (const instance of instances) {
		const name = label(instance);
		const ifaces = L.group(0, `0:${name}`, name);
		for (const iface of children(instance, 'interface')) {
			ifaces.items.push(L.item(`0:${keyOf(doc, iface)}`, { title: iface.key ?? '', block: iface, meta: facts(iface), state: off(iface) }));
		}
		const protocols = L.group(1, `1:${name}`, name);
		const blocks = [...(dig(instance, 'protocols')?.children ?? []), ...(instance.children ?? []).filter((c) => !NOT_PROTOCOLS.has(c.kw))];
		for (const p of blocks) {
			protocols.items.push(protocol(p, 0));
			count++;

			const seen = new Set<Ref>();
			walk(p, (n) => {
				for (const r of doc.out.get(n.id) ?? []) {
					const to = doc.byId.get(r.to)!;
					if (seen.has(r) || within(doc, to, p)) {
						continue;
					}
					seen.add(r);
					const target = pathOf(doc, to);
					if (within(doc, to, instance) || target[0].kw === 'interface') {
						// One of the instance's interfaces (SR Linux binds them by name to /interface): it runs this protocol.
						const iface = children(instance, 'interface').find((i) => within(doc, to, i) || (doc.out.get(i.id) ?? []).some((x) => x.to === to.id));
						if (iface) {
							L.link(L.find(iface), L.find(n));
						}
						continue;
					}
					// Something defined elsewhere: a policy, a keychain, a BFD template.
					const owner = target.findLast((b) => b.list) ?? target[0];
					const kind = target.slice(0, target.indexOf(owner)).map((b) => b.kw).concat(owner.kw).slice(-2).join(' ');
					const uses = L.group(2, `2:${kind}`, kind);
					const item = L.item(`2:${keyOf(doc, owner)}`, { title: owner.key ?? owner.kw, block: owner, meta: leaf(owner, 'description'), state: off(owner) });
					if (!uses.items.includes(item)) {
						uses.items.push(item);
					}
					L.link(L.find(n), item.id);
				}
			});
		}
	}
	if (!count) {
		return undefined;
	}
	const kinds = [...new Set(L.columns[1].groups.flatMap((g) => g.items.map((i) => i.block!.kw)))];
	return L.lens('routing', 'Routing', count, [['Instances', String(instances.length)], ['Protocols', kinds.join(' · ')]]);
}

/** `router Base › bgp`: where a block sits, without the block itself. */
export function context(doc: Doc, b: Block): string {
	return pathOf(doc, b).slice(0, -1).map(label).join(' › ');
}
