// A containerlab node with the hardware of an SR OS config: the chassis of an SR-SIM, its line cards,
// XIOMs, MDAs and SFM, as the `components` of the `nokia_srsim` kind have them
// (containerlab.dev/manual/kinds/sros).

import type { Model } from '../model';
import { inOrder } from './access';

export interface Clab {
	chassis: string; // the one the config is for, as far as it tells
	nodes: Array<{ chassis: string; yaml: string }>;
}

const CHASSIS = ['sr-1', 'sr-1s', 'sr-1se', 'sr-2s', 'sr-2se', 'sr-7', 'sr-7s', 'sr-12', 'sr-14s', 'ixr-r6', 'ixr-e2', 'ixr-e2c', 'ixr-ec', 'ixr-e3c', 'ixr-e3x'];

/** The chassis that a card is for, by what its type starts with, where that tells. */
const BY_CARD: Array<[RegExp, string]> = [
	[/^iom-1$/, 'sr-1'], [/^imm.*-r6/, 'ixr-r6'],
	[/^xcm-1se/, 'sr-1se'], [/^xcm-1s/, 'sr-1s'], [/^xcm-2se/, 'sr-2se'], [/^xcm-2s/, 'sr-2s'], [/^xcm-7s/, 'sr-7s'], [/^xcm-14s/, 'sr-14s'],
	[/^cpiom-ixr-r6/, 'ixr-r6'], [/^cpm-ixr-e2c/, 'ixr-e2c'], [/^cpm-ixr-e2/, 'ixr-e2'], [/^cpm-ixr-ec/, 'ixr-ec'], [/^cpm-ixr-e3c/, 'ixr-e3c'],
	[/^iom(-e|[2-5]-)/, 'sr-7'],
];

const indent = (lines: string[], by: string): string[] => lines.map((line) => by + line);

/** An entry of a list in YAML. */
const entry = ([first, ...rest]: string[]): string[] => [`- ${first}`, ...indent(rest, '  ')];

/** The lines for the MDAs and the XIOMs of a card. */
function parts(model: Model, card: string): string[] {
	const mdas = (xiom?: string) => {
		const typed = inOrder(model.mdas).filter(([, mda]) => mda.card === card && mda.xiom === xiom && mda.type);
		return typed.length ? ['mda:', ...typed.flatMap(([, mda]) => indent(entry([`slot: ${mda.slot}`, `type: ${mda.type}`]), '  '))] : [];
	};
	const xioms = inOrder(model.xioms).filter(([, xiom]) => xiom.card === card);
	// `xiom x1` is slot 1.
	const each = xioms.flatMap(([key, xiom]) => indent(entry([`slot: ${xiom.slot.replace(/^x+/, '')}`, ...(xiom.type ? [`type: ${xiom.type}`] : []), ...mdas(key)]), '  '));
	return [...mdas(), ...(each.length ? ['xiom:', ...each] : [])];
}

function yaml(model: Model, chassis: string, name: string): string {
	const cards = inOrder(model.cards);
	let body: string[];
	// An integrated chassis is one component with no slot, and its card stays as it is.
	if (chassis === 'sr-1' || chassis === 'sr-1s' || chassis.startsWith('ixr-')) {
		const inner = cards.length ? parts(model, cards[0][0]) : [];
		body = inner.length ? ['components:', ...indent(entry(inner), '  ')] : [];
	} else {
		const slots = cards.flatMap(([key, card]) => entry([`slot: ${key}`, ...(card.type ? [`type: ${card.type}`] : []), ...parts(model, key)]));
		body = [...(model.sfm ? [`sfm: ${model.sfm}`] : []), 'components:', ...indent(['- slot: A', '- slot: B', ...slots], '  ')];
	}
	return [`${name}:`, ...indent(['kind: nokia_srsim', `type: ${chassis}`, ...body], '  ')].join('\n') + '\n';
}

export function clab(model: Model): Clab {
	const name = (model.system?.name?.value ?? '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).join('-') || 'sr1';
	const types = inOrder(model.cards).map(([, card]) => card.type ?? '');
	const chassis = types.map((type) => BY_CARD.find(([pattern]) => pattern.test(type))?.[1]).find(Boolean) ?? 'sr-1';
	return { chassis, nodes: CHASSIS.map((c) => ({ chassis: c, yaml: yaml(model, c, name) })) };
}
