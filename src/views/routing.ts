// Routing: the interfaces of each router, the protocols in it, and what those use from elsewhere, as
// policies and keychains. An interface is linked to every protocol that runs on it.

import type { Collection, Model, Protocol, Section } from '../model';
import { get, inOrder, lookup, ownerOf, refTo } from './access';
import { BoardMaker, status, type Board, type Item } from './board';
import { census, label, summary, told } from './text';

/** The collections of what is in a protocol. */
const IN_PROTOCOLS = new Set<Collection>(['protocols', 'bgpGroups', 'bgpNeighbors', 'locators', 'usidBlocks']);

/** The routers and the services that route, as the config calls them. */
function instances(model: Model): Array<[key: string, title: string]> {
	const routers = inOrder(model.routers);
	const services = inOrder(model.services);
	return [...routers.map(([key]): [string, string] => [key, `router ${key}`]), ...services.filter(([, s]) => s.type === 'vprn').map(([key, s]): [string, string] => [key, `vprn ${s.name}`])];
}

export function routing(model: Model): Board | undefined {
	const board = new BoardMaker(model, 'routing', 'Routing', ['Interfaces', 'Protocols', 'Uses']);

	const section = (key: string, inner: Section, depth: number): Item => {
		const item = board.row(1, refTo('protocols', key, inner.part), label(inner), inner, { facts: summary(inner) });
		if (depth < 2) {
			inner.sections.forEach((s) => board.inside(item, section(key, s, depth + 1)));
		}
		return item;
	};

	/** The groups with their neighbors, and the neighbors in none. */
	const bgp = (item: Item, owner: string) => {
		const neighbors = inOrder(model.bgpNeighbors).filter(([, n]) => ownerOf(n) === owner);
		for (const [key, group] of inOrder(model.bgpGroups).filter(([, g]) => ownerOf(g) === owner)) {
			board.inside(item, board.row(1, refTo('bgpGroups', key), `group ${group.name}`, group, { facts: told('peer-as', group.peerAs) }));
		}
		for (const [key, neighbor] of neighbors) {
			const title = `neighbor ${neighbor.address}`;
			const group = get(model.bgpGroups, neighbor.group) && board.find(refTo('bgpGroups', neighbor.group!));
			board.inside(group ?? item, board.row(1, refTo('bgpNeighbors', key), title, neighbor, { facts: told('peer-as', neighbor.peerAs) }));
		}
	};

	/** What is in a protocol, by name. */
	const inside = (owner: string, protocol: Protocol) => [
		...protocol.sections,
		...(protocol.type === 'bgp' ? Object.values(model.bgpGroups).filter((g) => ownerOf(g) === owner).map(({ name }) => ({ type: 'group', name })) : []),
		...(protocol.type === 'bgp' ? Object.values(model.bgpNeighbors).filter((n) => ownerOf(n) === owner).map((n) => ({ type: 'neighbor', name: n.address })) : []),
	];

	const protocols = inOrder(model.protocols);
	let found = false;
	for (const [owner, title] of instances(model)) {
		for (const [key, inner] of inOrder(model.interfaces)) {
			if (ownerOf(inner) === owner && inner.type === 'interface') {
				const row = board.row(0, refTo('interfaces', key), inner.name, inner, { status: status(inner), facts: inner.addresses[0] });
				board.put(board.group(0, owner, title), row);
			}
		}
		for (const [key, protocol] of protocols.filter(([, p]) => ownerOf(p) === owner)) {
			const name = label({ type: protocol.type, name: protocol.instance });
			const item = board.row(1, refTo('protocols', key), name, protocol, { facts: census(inside(owner, protocol)) ?? summary(protocol) });
			if (protocol.type === 'bgp') {
				bgp(item, owner);
			}
			protocol.sections.forEach((s) => board.inside(item, section(key, s, 1)));
			board.put(board.group(1, owner, title), item);
			found = true;
		}
	}
	for (const { from, to } of model.references) {
		const source = from && IN_PROTOCOLS.has(from.collection) ? board.find(from) : undefined;
		if (!source) {
			continue;
		}
		if (to.collection === 'interfaces') {
			board.link(board.find(to), source);
			continue;
		}
		const thing = lookup(model, to);
		const named = (thing ?? model.undefined.find((u) => u.to.collection === to.collection && u.to.key === to.key)) as { type: string; name: string } | undefined;
		const whole = refTo(to.collection, to.key);
		const row = thing ? board.row(2, whole, named!.name, thing) : board.ghost(2, whole, named?.name ?? to.key);
		const type = to.collection === 'locators' ? 'locator' : named?.type ?? to.collection;
		board.put(board.group(2, type, type), row);
		board.link(source, row);
	}
	return found ? board.finish() : undefined;
}
