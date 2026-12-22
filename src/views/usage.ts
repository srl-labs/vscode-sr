// One kind of policy (routing policies, filters, QoS): what is defined in the middle, what applies it
// on the left, and on the right what it is made of, as its prefix lists.

import type { Collection, Entry, List, Member, Model, Ref, Reference, RuleSet } from '../model';
import { get, inOrder, lookup, refId, refTo } from './access';
import { BoardMaker, type Board, type Item } from './board';
import { termText } from './flow';
import { census, count, dots, label, summary } from './text';

interface Defined {
	ref: Ref;
	type: string;
	name: string;
	line: number;
	make(column: number): Item;
}

/** An entry as a sentence: `prefix-list = loopbacks → accept`. */
function sentence(entry: Entry): string {
	return `${entry.conditions.map(termText).join(', ') || 'any'} → ${entry.verb ?? (entry.actions.map(termText).join(', ') || '…')}`;
}

const memberText = ({ value, lengths, exclude }: Member): string => [exclude && 'not', value, lengths].filter(Boolean).join(' ');

/** `10.0.0.0/24 +2`. */
function members({ members: all }: List): string | undefined {
	return all.length ? `${memberText(all[0])}${all.length > 1 ? ` +${all.length - 1}` : ''}` : undefined;
}

export function usage(model: Model, id: 'policies' | 'filters' | 'qos', title: string, titles: [string, string, string]): Board | undefined {
	const board = new BoardMaker(model, id, title, titles);
	const define = <T extends { type: string; name: string; range: { line: number } }>(collection: Collection, things: Array<[string, T]>, make: (ref: Ref, thing: T, column: number) => Item): Defined[] =>
		things.map(([key, thing]) => {
			const ref = refTo(collection, key);
			return { ref, type: thing.type, name: thing.name, line: thing.range.line, make: (column) => make(ref, thing, column) };
		});

	const rules = (ref: Ref, set: RuleSet, column: number): Item => {
		const item = board.row(column, ref, set.name, set, { facts: dots(set.alias, set.entries.length ? count(set.entries.length, 'entry') : sentence(set.defaultAction)) });
		for (const entry of set.entries) {
			board.inside(item, board.row(column, refTo(ref.collection, ref.key, entry.part), entry.part, entry, { facts: sentence(entry) }));
		}
		return item;
	};
	const defined = [
		...(id === 'qos' ? [] : define(id, inOrder(model[id]), rules)),
		...define('lists', id === 'qos' ? [] : inOrder(model.lists).filter(([, list]) => list.section === id), (ref, list, column) => {
			const item = board.row(column, ref, list.name, list, { facts: members(list) });
			for (const [n, member] of list.members.entries()) {
				const range = { line: member.line, endLine: member.line };
				board.inside(item, board.item(`${item.id}/${n}`, () => ({ title: memberText(member), range })));
			}
			return item;
		}),
		...define('qos', id === 'qos' ? inOrder(model.qos) : [], (ref, policy, column) => {
			const item = board.row(column, ref, policy.name, policy, { facts: census(policy.sections) ?? summary(policy) });
			for (const inner of policy.sections.filter((s) => s.name)) {
				board.inside(item, board.row(column, refTo('qos', ref.key, inner.part), label(inner), inner, { facts: summary(inner) }));
			}
			return item;
		}),
	].toSorted((a, b) => a.line - b.line);

	const ids = new Map(defined.map((d) => [refId(d.ref), d]));
	const whole = (ref: Ref) => refId(refTo(ref.collection, ref.key));
	const isHere = (ref: Ref) => ids.has(whole(ref)) || ref.collection === id || (ref.collection === 'lists' && id !== 'qos' && (get(model.lists, ref.key)?.section ?? sectionOf(model, ref)) === id);
	const links = model.references.filter((link) => isHere(link.to));
	if (!defined.length && !links.length) {
		return undefined;
	}

	// The types that others are made of.
	const parts = new Set<string>();
	for (const { from, to } of links) {
		const [user, part] = [from && ids.get(whole(from)), ids.get(whole(to))];
		if (user && part && user.type !== part.type) {
			parts.add(part.type);
		}
	}
	const columnOf = (type: string) => (parts.has(type) ? 2 : 1);
	const rows = defined.map((d) => {
		const item = d.make(columnOf(d.type));
		board.put(board.group(columnOf(d.type), d.type, d.type), item);
		return item;
	});

	const used = new Set<string>();
	for (const link of links) {
		used.add(whole(link.to));
		let to = board.find(link.to);
		if (!to) {
			const missing = model.undefined.find((u) => refId(u.to) === refId(link.to));
			const type = missing?.type ?? id;
			const column = link.to.collection === 'lists' && defined.some((d) => columnOf(d.type) === 1) ? 2 : columnOf(type);
			to = board.ghost(column, link.to, missing?.name ?? link.to.key);
			board.put(board.group(column, type, type), to);
		}
		const inner = link.from && ids.has(whole(link.from));
		board.link(inner ? board.find(link.from) : applier(model, board, link), to);
	}

	// With the YANG model every reference is known, and so is what has none. A type of which nothing is
	// used may be used in a way that is not.
	if (model.modelled) {
		const types = new Set(defined.filter((d) => used.has(refId(d.ref))).map((d) => d.type));
		defined.forEach((d, n) => {
			if (!rows[n].status && types.has(d.type) && !used.has(refId(d.ref))) {
				rows[n].status = 'unused';
			}
		});
	}
	return board.finish();
}

/** What an undefined list would be for, by what names it. */
function sectionOf(model: Model, list: Ref): Collection | undefined {
	const from = model.references.find((link) => refId(link.to) === refId(list))?.from;
	return from?.collection === 'lists' ? get(model.lists, from.key)?.section : from?.collection === 'filters' ? 'filters' : 'policies';
}

/** The row of something that applies a policy. Rows are in a group for the object that they belong to, a router or a service. */
function applier(model: Model, board: BoardMaker, { path, via, from, state, range }: Reference): Item {
	// `service vprn "x"` is an object, and `service` is not.
	const top = !path[0].name && path.length > 1 ? 1 : 0;
	const owner = path.findLastIndex((place) => place.name);
	const here = path.slice(0, Math.max(owner, top) + 1).map(label).join('/');
	const group = board.group(0, path.slice(0, top + 1).map(label).join('/'), label(path[top]));
	if (owner <= top) {
		// Each container of the object that applies something is a row: the `bgp-ipvpn mpls` of a VPRN.
		const below = path.slice(top + 1).map((place) => place.type).join(' ');
		const title = below || via || label(path[top]);
		const item = board.item(`0:${path.map(label).join('/')}`, () => ({ ref: from && refId(from), title, status: state, range }));
		board.put(group, item);
		return item;
	}
	// `bgp › group ibgp`, and `sap lag-1:100` with its interface among the facts.
	const before = path.slice(0, owner).findLastIndex((place, n) => n > top && place.name);
	const title = path.slice((before < 0 ? top : before) + 1, owner + 1).map(label).join(' › ');
	const thing = from && !from.part ? lookup(model, from) : undefined;
	const item = board.item(`0:${here}`, () => ({ ref: from && refId(from), title, status: state, range, description: thing?.description, facts: before < 0 ? undefined : path[before].name }));
	if (from) {
		board.stands(item, from);
	}
	board.put(group, item);
	// What of it does the applying: `export`, `ingress filter`.
	const how = path.slice(owner + 1, owner + 3).map((place) => place.type).join(' ') || via;
	if (how && !item.facts?.split(' · ').includes(how)) {
		item.facts = dots(item.facts, how);
	}
	return item;
}
