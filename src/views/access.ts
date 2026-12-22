// Ways to read a model. Every lookup by a key goes through `get`: what the config refers to and does
// not define is not in its collection.

import type { Collection, Model, Range, Ref } from '../model';

type Collections = Pick<Model, Collection>;

export function get<T>(collection: { [key in string]: T }, key: string | undefined): T | undefined {
	// Not for a key such as `constructor`, which every object has.
	return key !== undefined && Object.hasOwn(collection, key) ? collection[key] : undefined;
}

/** The things of a collection as the document has them: the keys of an object are in an order of their own. */
export function inOrder<T extends { range: Range }>(collection: { [key in string]: T }): Array<[string, T]> {
	return Object.entries(collection).toSorted(([, a], [, b]) => a.range.line - b.range.line);
}

export function lookup<C extends Collection>(model: Model, ref: { collection: C; key: string }): Collections[C][string] | undefined {
	return get(model[ref.collection] as { [key in string]: Collections[C][string] }, ref.key);
}

export const refTo = (collection: Collection, key: string, part?: string): Ref => ({ collection, key, part });

export const refId = (ref: Ref): string => `${ref.collection}:${ref.key}${ref.part ? `#${ref.part}` : ''}`;

/** The key of the router or the service that has something, as keys of other things start with it. */
export const ownerOf = (thing: { router?: string; service?: string }): string => thing.service ?? thing.router ?? '';

const ownerRef = (thing: { router?: string; service?: string }): Ref =>
	thing.service !== undefined ? refTo('services', thing.service) : refTo('routers', thing.router ?? '');

/** What a thing or a part of one is in. */
function around(model: Model, ref: Ref): Ref | undefined {
	if (ref.part) {
		const at = ref.part.lastIndexOf('/');
		return refTo(ref.collection, ref.key, at > 0 ? ref.part.slice(0, at) : undefined);
	}
	switch (ref.collection) {
		case 'saps': {
			const sap = lookup(model, { collection: 'saps', key: ref.key });
			return sap && (sap.interface ? refTo('interfaces', sap.interface) : refTo('services', sap.service));
		}
		case 'sdpBindings': {
			const bind = lookup(model, { collection: 'sdpBindings', key: ref.key });
			return bind && (bind.interface ? refTo('interfaces', bind.interface) : ownerRef(bind));
		}
		case 'interfaces': {
			const inner = lookup(model, { collection: 'interfaces', key: ref.key });
			return inner && (inner.parent ? refTo('interfaces', inner.parent) : ownerRef(inner));
		}
		case 'bgpNeighbors': {
			const neighbor = lookup(model, { collection: 'bgpNeighbors', key: ref.key });
			return neighbor && (neighbor.group ? refTo('bgpGroups', neighbor.group) : refTo('protocols', `${ownerOf(neighbor)}/bgp`));
		}
		case 'bgpGroups': {
			const group = lookup(model, { collection: 'bgpGroups', key: ref.key });
			return group && refTo('protocols', `${ownerOf(group)}/bgp`);
		}
		case 'locators': {
			const locator = lookup(model, { collection: 'locators', key: ref.key });
			return locator && refTo('protocols', `${locator.router}/segment-routing`, `segment-routing-v6/${locator.microSegment ? 'micro-segment-locator' : 'locator'} ${locator.name}`);
		}
		case 'usidBlocks': {
			const block = lookup(model, { collection: 'usidBlocks', key: ref.key });
			return block && refTo('protocols', `${block.router}/segment-routing`, `segment-routing-v6/micro-segment/block ${ref.key}`);
		}
		case 'protocols': {
			const protocol = lookup(model, { collection: 'protocols', key: ref.key });
			return protocol && ownerRef(protocol);
		}
		default:
			return undefined;
	}
}

/** The first answer for a thing or for what is around it, from the inside out. */
export function nearest<T>(model: Model, ref: Ref | undefined, find: (id: string) => T | undefined): T | undefined {
	for (let at = ref; at; at = around(model, at)) {
		const found = find(refId(at));
		if (found !== undefined) {
			return found;
		}
	}
	return undefined;
}

/** What a line of the document is of. */
export const atLine = (model: Model, line: number): Ref | undefined => model.lines.findLast((entry) => entry.line <= line)?.of;

/** A flat config cannot be told apart before its YANG model is there. */
export const needsYang = (model: Model): boolean => model.format === 'flat' && !model.modelled;
