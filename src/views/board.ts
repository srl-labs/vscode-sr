// A board: rows in three columns that read as "what uses it, the thing, what it uses", with links
// between the rows of columns next to each other.

import type { Model, Range, Ref } from '../model';
import { nearest, refId } from './access';

/** `undefined`: referred to, and not in the config. `unused`: in the config, and nothing refers to it. */
export type Status = 'up' | 'down' | 'undefined' | 'unused';

/** A row. Its id stays the same while the document is edited. */
export interface Item {
	id: string;
	ref?: string; // the refId of the thing that it is a row of
	title: string;
	description?: string;
	facts?: string; // what a search finds it by, beside its title
	status?: Status;
	range?: Range;
	children?: Item[];
}

export type GroupKind = 'pxc' | 'port' | 'lag' | 'mda' | 'router' | 'l2' | 'l3' | 'tunnel';

export interface Group {
	id: string;
	title: string;
	owner?: string;
	facts?: string;
	kind?: GroupKind;
	items: Item[];
}

export interface Column {
	title: string;
	groups: Group[];
}

export interface Board {
	id: string;
	title: string;
	columns: Column[];
	links: Array<{ from: string; to: string }>;
	/** The row that stands for something, or else for what that is in. */
	rowOf(ref: Ref | undefined): string | undefined;
}

interface Thing {
	description?: string;
	state?: 'up' | 'down';
	range: Range;
}

/** The status of a row: down when its thing or one that it hangs off is, up when its thing is. */
export function status(...things: Array<{ state?: 'up' | 'down' } | undefined>): Status | undefined {
	return things.some((thing) => thing?.state === 'down') ? 'down' : things[0]?.state;
}

/** A board that is being made. Making a row or a group again gives the one that is there. */
export class BoardMaker {
	private readonly groups = new Map<string, { column: number; group: Group }>();
	private readonly items = new Map<string, Item>();
	private readonly links = new Map<string, { from: string; to: string }>();
	private readonly of = new Map<string, string>();

	constructor(
		private readonly model: Model,
		private readonly id: string,
		private readonly title: string,
		private readonly titles: [string, string, string],
	) {}

	group(column: number, id: string, title: string, more: Partial<Group> = {}): Group {
		const key = `${column}:${id}`;
		const found = this.groups.get(key);
		if (found) {
			return found.group;
		}
		const group: Group = { id: key, title, items: [], ...more };
		this.groups.set(key, { column, group });
		return group;
	}

	/** The row of a thing in a column. */
	row(column: number, ref: Ref, title: string, thing: Thing | undefined, more: Partial<Item> = {}): Item {
		const item = this.item(`${column}:${refId(ref)}`, () => ({ ref: refId(ref), title, description: thing?.description, status: thing?.state, range: thing?.range, ...more }));
		this.stands(item, ref);
		return item;
	}

	/** A row for what is referred to and is not in the config. */
	ghost(column: number, ref: Ref, title: string): Item {
		return this.row(column, ref, title, undefined, { status: 'undefined' });
	}

	item(id: string, make: () => Omit<Item, 'id'>): Item {
		let item = this.items.get(id);
		if (!item) {
			item = { id, ...make() };
			this.items.set(id, item);
		}
		return item;
	}

	/** Has a row stand for something else too. */
	stands(item: Item, ref: Ref): void {
		if (!this.of.has(refId(ref))) {
			this.of.set(refId(ref), item.id);
		}
	}

	put(group: { items: Item[] }, item: Item): void {
		if (!group.items.includes(item)) {
			group.items.push(item);
		}
	}

	inside(item: Item, child: Item): void {
		this.put({ items: item.children ??= [] }, child);
	}

	find(ref: Ref | undefined): Item | undefined {
		return this.items.get(nearest(this.model, ref, (id) => this.of.get(id)) ?? '');
	}

	link(from: Item | undefined, to: Item | undefined): void {
		if (from && to && from !== to) {
			this.links.set(`${from.id} > ${to.id}`, { from: from.id, to: to.id });
		}
	}

	/** The finished board, if there is anything on it. */
	finish(): Board | undefined {
		const all = [...this.groups.values()].filter(({ group }) => group.items.length);
		const columns = this.titles.map((title, n) => ({ title, groups: all.filter((g) => g.column === n).map((g) => g.group) }));
		const rowOf = (ref: Ref | undefined) => nearest(this.model, ref, (id) => this.of.get(id));
		return all.length ? { id: this.id, title: this.title, columns, links: [...this.links.values()], rowOf } : undefined;
	}
}
