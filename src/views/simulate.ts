// Runs a route or a packet through a policy or a filter: which entries it gets to, which of them
// match, and where it ends. A condition that cannot be tested (an AS path, a neighbor, a field that is
// not given) stops it there, rather than have it guess.

import type { Member, Model, Ref, Term } from '../model';
import { lookup } from './access';

/** A route or a packet: a text for each field of the flow that is given. */
export type Input = Record<string, string>;

export interface Trace {
	matched: Array<boolean | null>; // for each entry that it got to; the last is null if that cannot be told
	why?: string; // why it cannot be told
	end?: number; // the entry that decided; the one after the last is the default action
}

/** Why a condition cannot be tested. */
class Unknown extends Error {}

interface Prefix {
	bits: bigint;
	width: number; // 32 or 128
	length: number;
}

// ponytail: no IPv6 addresses that end as an IPv4 one
function address(text: string): { bits: bigint; width: number } | undefined {
	const number = (parts: string[], size: number, radix: string) => parts.reduce((bits, part) => (bits << BigInt(size)) | BigInt(radix + part), 0n);
	if (!text.includes(':')) {
		const parts = text.split('.');
		return parts.length === 4 && parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) < 256) ? { bits: number(parts, 8, ''), width: 32 } : undefined;
	}
	const halves = text.split('::').map((half) => (half ? half.split(':') : []));
	const missing = 8 - halves.flat().length;
	if (halves.length > 2 || (halves.length === 2 ? missing < 1 : missing !== 0)) {
		return undefined;
	}
	const parts = halves.length === 2 ? [...halves[0], ...Array<string>(missing).fill('0'), ...halves[1]] : halves[0];
	return parts.every((p) => /^[\da-f]{1,4}$/i.test(p)) ? { bits: number(parts, 16, '0x'), width: 128 } : undefined;
}

export function prefix(text: string): Prefix | undefined {
	const [host, length, ...more] = text.trim().split('/');
	const found = address(host);
	if (!found || more.length || (length !== undefined && !/^\d{1,3}$/.test(length)) || Number(length ?? 0) > found.width) {
		return undefined;
	}
	return { ...found, length: length === undefined ? found.width : Number(length) };
}

export function isIn(inner: Prefix, net: Prefix): boolean {
	const rest = BigInt(net.width - net.length);
	return inner.width === net.width && inner.length >= net.length && inner.bits >> rest === net.bits >> rest;
}

/** Whether a route is one that a line of a prefix list is for. A packet has only to be in the prefix. */
function fits(given: Prefix, { value, lengths }: Pick<Member, 'value' | 'lengths'>, route: boolean): boolean {
	const net = prefix(value);
	const [from, to] = lengths === 'longer' ? [net?.length, net?.width] : lengths ? lengths.split('..').map(Number) : [net?.length, net?.length];
	if (!net || !Number.isInteger(from) || !Number.isInteger(to)) {
		throw new Unknown(`cannot read ${value}`);
	}
	return isIn(given, net) && (!route || (given.length >= from! && given.length <= to!));
}

/** The ports of `22`, `1000..2000`, and with what is said before the value, `lt 1024` and `range 1000 2000`. */
export function ports(sign: string, value: string): [number, number] | undefined {
	const words = value.trim().split(/\s+|\.\./);
	const said = ['eq', 'lt', 'gt', 'range'].includes(words[0]) ? words.shift()! : sign;
	if (!words.length || words.length > 2 || !words.every((word) => /^\d+$/.test(word))) {
		return undefined;
	}
	const [first, last] = words.map(Number);
	if (last !== undefined) {
		return [first, last];
	}
	switch (said) {
		case 'lt': case '<': return [0, first - 1];
		case 'gt': case '>': return [first + 1, 65535];
		case '<=': return [0, first];
		case '>=': return [first, 65535];
		default: return [first, first];
	}
}

/** The numbers of IP protocols by the names that SR OS and SR Linux have for them. */
const PROTOCOLS = new Map<string, number[]>(Object.entries({
	'tcp-udp': [6, 17],
	'ipv6-hop': [0], icmp: [1], igmp: [2], ggp: [3], ip: [4], ipv4: [4], st: [5], tcp: [6], egp: [8], igp: [9], udp: [17], rdp: [27],
	ipv6: [41], 'ipv6-route': [43], 'ipv6-frag': [44], idrp: [45], rsvp: [46], gre: [47], esp: [50], ah: [51],
	'ipv6-icmp': [58], icmp6: [58], icmpv6: [58], 'ipv6-no-nxt': [59], 'no-next-hdr': [59], 'ipv6-opts': [60], 'ipv6-dest-opts': [60],
	'iso-ip': [80], eigrp: [88], 'ospf-igp': [89], ospf: [89], 'ether-ip': [97], encap: [98], pnni: [102], pim: [103], vrrp: [112], l2tp: [115],
	stp: [118], ptp: [123], isis: [124], crtp: [126], crudp: [127], sctp: [132], 'mpls-in-ip': [137], rohc: [142],
}));

function protocols(name: string): number[] {
	const found = /^\d+$/.test(name) ? [Number(name)] : PROTOCOLS.get(name.toLowerCase());
	if (!found) {
		throw new Unknown(`does not know the protocol ${name}`);
	}
	return found;
}

/** Whether an address is one of `10.0.0.0 mask 255.255.255.0`; classic has no `mask`. A set bit of a mask has to be the same on SR OS, and may be anything on SR Linux. */
function fitsMask(given: Prefix, net: string, mask: string, nos: Model['nos']): boolean {
	const [of, bits] = [address(net), address(mask)];
	if (!of || bits?.width !== of.width || given.length !== given.width) {
		throw new Unknown(`cannot read ${net} mask ${mask}`);
	}
	const same = nos === 'srlinux' ? BigInt.asUintN(of.width, ~bits.bits) : bits.bits;
	return given.width === of.width && (given.bits & same) === (of.bits & same);
}

const SOURCE = ['src-ip', 'source-ip'];
const DESTINATION = ['dst-ip', 'destination-ip'];
const SOURCE_PORT = new Set(['src-port', 'source-port']);
const DESTINATION_PORT = new Set(['dst-port', 'destination-port']);
/** All that may be in the path of a condition on the prefix of a route: `neighbor prefix-list` is on something else. */
const PREFIX = new Set(['address', 'prefix', 'prefix-list', 'prefix-set']);

/** Whether a condition holds. Throws Unknown if that cannot be told. */
function holds(model: Model, term: Term, input: Input, isRoute: boolean): boolean {
	const { path, value } = term;
	const last = path.at(-1) ?? '';
	const has = (...names: string[]) => path.some((step) => names.includes(step));
	const given = ([name, what]: readonly [string, string]): string => {
		const text = input[name]?.trim();
		if (!text) {
			throw new Unknown(`needs the ${what}`);
		}
		return text;
	};
	/** What each of the lists that it names holds. */
	const lists = (): Member[][] => {
		if (!term.targets.length) {
			throw new Unknown(`${value} is not in the config`);
		}
		return term.targets.map(({ collection, key }) => {
			const list = collection === 'lists' ? lookup(model, { collection, key }) : undefined;
			if (!list?.members.length) {
				throw new Unknown(list ? `cannot read ${list.name}` : `${key} is not in the config`);
			}
			return list.members;
		});
	};

	const isList = last.endsWith('prefix-list') || last.endsWith('prefix-set');
	if (isList || ['address', 'prefix', ...SOURCE, ...DESTINATION].includes(last)) {
		const field = has(...SOURCE) ? (['src', 'source IP'] as const) : has(...DESTINATION) ? (['dst', 'destination IP'] as const) : isRoute && path.every((step) => PREFIX.has(step)) ? (['prefix', 'prefix'] as const) : undefined;
		if (field) {
			const text = given(field);
			const parsed = prefix(text);
			if (!parsed) {
				throw new Unknown(`${text} is not an address`);
			}
			const masked = isList || field[0] === 'prefix' ? null : /^(\S+) (?:mask )?([\da-f.:]+)$/i.exec(value);
			if (masked) {
				return fitsMask(parsed, masked[1], masked[2], model.nos);
			}
			// Each is read, so that one that cannot be is not passed over.
			const some = (nets: Array<Pick<Member, 'value' | 'lengths'>>) => nets.map((net) => fits(parsed, net, field[0] === 'prefix')).includes(true);
			return isList ? lists().map((members) => {
				const excluded = some(members.filter((member) => member.exclude));
				return some(members.filter((member) => !member.exclude)) && !excluded;
			}).includes(true) : some([{ value }]);
		}
	}
	if ((last === 'protocol' || last === 'next-header') && !has('to')) {
		const name = given(['protocol', 'protocol']);
		const words = value.split(/\s+/);
		if (isRoute) { // where a route is from: `bgp`, `direct`
			return words.some((word) => word.toLowerCase() === name.toLowerCase());
		}
		const numbers = protocols(name);
		return words.map((word) => protocols(word).some((number) => numbers.includes(number))).includes(true);
	}
	if (last === 'community' || last === 'community-set') {
		// A route without communities is what there usually is.
		const route = (input.community ?? '').split(/[\s,]+/);
		const all = lists().map((members) => members.map((member) => member.value));
		if (all.flat().some((member) => /[.*^$[\]|\s]/.test(member))) {
			throw new Unknown(`cannot simulate community ${value}`);
		}
		// ponytail: SR OS wants all the members and SR Linux any, by its default `match-set-options`.
		// Other options are not read.
		return all.some((members) => (model.nos === 'sros' ? members.every((member) => route.includes(member)) : members.some((member) => route.includes(member))));
	}
	// Not what is further in, as a `port-list`, whose name may be a number.
	const port = DESTINATION_PORT.has(last) ? (['dport', 'destination port'] as const) : SOURCE_PORT.has(last) ? (['sport', 'source port'] as const) : undefined;
	if (port) {
		const text = given(port);
		if (!/^\d+$/.test(text)) {
			throw new Unknown(`${text} is not a port`);
		}
		const range = ports(term.operator === '=' ? last : term.operator, value);
		if (!range) {
			throw new Unknown(`cannot simulate port ${value}`);
		}
		return Number(text) >= range[0] && Number(text) <= range[1];
	}
	throw new Unknown(`cannot simulate ${path.join(' ')}`);
}

export function simulate(model: Model, policy: Ref, input: Input): Trace | undefined {
	const rules = policy.collection === 'policies' || policy.collection === 'filters' ? lookup(model, { collection: policy.collection, key: policy.key }) : undefined;
	if (!rules) {
		return undefined;
	}
	const matched: Trace['matched'] = [];
	for (const [at, entry] of rules.entries.entries()) {
		let why: string | undefined;
		// One that does not hold is enough, whatever the others are.
		const matches = entry.conditions.every((term) => {
			try {
				return holds(model, term, input, policy.collection === 'policies');
			} catch (err) {
				if (!(err instanceof Unknown)) {
					throw err;
				}
				why ??= err.message;
				return true;
			}
		});
		if (matches && why) {
			return { matched: [...matched, null], why };
		}
		matched.push(matches);
		if (matches && entry.outcome !== 'next' && entry.outcome !== 'none') {
			return { matched, end: at };
		}
	}
	return { matched, end: rules.entries.length };
}
