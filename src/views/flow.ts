// Policies and filters as flowcharts: what each entry asks, what it does, and how it ends.

import type { Entry, Model, Outcome, Range, Ref, RuleSet, Term } from '../model';
import { atLine, inOrder, lookup, refTo } from './access';

/** A condition or an action, with the lists that it names. */
export interface FlowTerm {
	text: string;
	range: Range;
	targets: Array<{ name: string; title: string; contents?: string; range: Range }>;
}

export interface Step {
	id: string;
	name: string;
	title: string;
	description?: string;
	range: Range;
	conditions: FlowTerm[]; // all must hold; none: everything matches
	actions: FlowTerm[]; // in order
	verb?: string; // `accept`, `next-entry`, `forward`; undefined: no action set
	outcome: Outcome;
}

export interface Field {
	name: string; // in the input of `simulate`
	label: string;
	example: string;
}

export interface Flow {
	id: string;
	ref: Ref;
	kind: 'policy' | 'filter';
	title: string;
	range: Range;
	steps: Step[];
	fallback: Step; // what applies when no entry matched
	fields: Field[]; // what a simulation asks for
}

const ROUTE: Field[] = [
	{ name: 'prefix', label: 'Prefix', example: '10.0.0.1/32' },
	{ name: 'protocol', label: 'Protocol', example: 'bgp' },
	{ name: 'community', label: 'Communities', example: '65000:100 no-export (empty: none)' },
];
const PACKET: Field[] = [
	{ name: 'src', label: 'Source IP', example: '10.0.0.1' },
	{ name: 'dst', label: 'Destination IP', example: '192.0.2.1' },
	{ name: 'protocol', label: 'Protocol', example: 'tcp' },
	{ name: 'sport', label: 'Source port', example: '49152' },
	{ name: 'dport', label: 'Destination port', example: '22' },
];

export const termText = ({ path, operator, value }: Term): string => (value ? `${path.join(' ')} ${operator} ${value}` : path.join(' '));

/** `10.0.0.0/24 and longer, 10.1.0.0/24`. */
function contents(model: Model, key: string): string | undefined {
	const all = lookup(model, { collection: 'lists', key })?.members ?? [];
	const texts = all.slice(0, 3).map(({ value, lengths, exclude }) => (exclude ? `not ${value}` : lengths === 'longer' ? `${value} and longer` : lengths ? `${value} length ${lengths}` : value));
	return texts.join(', ') + (all.length > 3 ? ` and ${all.length - 3} more` : '') || undefined;
}

export function flows(model: Model): Flow[] {
	const term = (from: Term): FlowTerm => ({
		text: termText(from),
		range: { line: from.line, endLine: from.line },
		targets: from.targets.flatMap(({ collection, key }) => {
			const list = collection === 'lists' ? lookup(model, { collection, key }) : undefined;
			const held = list && contents(model, key);
			return list ? [{ name: list.name, title: `${list.type.split(' ').at(-1)} ${list.name}`, contents: held === list.name ? undefined : held, range: list.range }] : [];
		}),
	});
	const step = (entry: Entry): Step => ({ ...entry, id: entry.part, title: entry.name ? entry.part : 'no entry matched', conditions: entry.conditions.map(term), actions: entry.actions.map(term) });
	const flow = (collection: 'policies' | 'filters') => ([key, set]: [string, RuleSet]): Flow => ({
		id: `${collection}:${key}`,
		ref: refTo(collection, key),
		kind: collection === 'policies' ? 'policy' : 'filter',
		title: `${set.type} ${set.name}${set.alias ? ` (${set.alias})` : ''}`,
		range: set.range,
		steps: set.entries.map(step),
		fallback: step(set.defaultAction),
		fields: collection === 'policies' ? ROUTE : PACKET,
	});
	return [...inOrder(model.policies).map(flow('policies')), ...inOrder(model.filters).map(flow('filters'))].toSorted((a, b) => a.range.line - b.range.line);
}

/** The flow and the step that a line of the document is in. */
export function flowAt(model: Model, line: number): { flow: string; step?: string } | undefined {
	const of = atLine(model, line);
	return of && (of.collection === 'policies' || of.collection === 'filters') ? { flow: `${of.collection}:${of.key}`, step: of.part } : undefined;
}
