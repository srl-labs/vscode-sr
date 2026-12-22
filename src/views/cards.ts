// The basics of the system as cards.

import type { Model, Range, State, System, Value } from '../model';
import { clab, type Clab } from './clab';
import { dots, told } from './text';

/** A row of a card: a setting with its value, or a block with what is in it. */
export interface CardRow {
	label: string;
	value?: string;
	status?: State;
	range: Range;
	children?: CardRow[];
}

export interface Cards {
	id: string;
	title: string;
	cards: CardRow[];
	clab?: Clab;
}

const lineOf = (line: number): Range => ({ line, endLine: line });

const ACCESS: Record<string, string> = { grpc: 'gRPC', netconf: 'NETCONF', snmp: 'SNMP', ssh: 'SSH', telnet: 'Telnet', ftp: 'FTP' };
const AAA: Record<string, string> = { radius: 'RADIUS', tacplus: 'TACACS+' };

function basics(system: System): CardRow[] {
	const row = (name: string, value: Value | undefined, text = value?.value): CardRow[] => (value ? [{ label: name, value: text, range: lineOf(value.line) }] : []);
	const idle = system.idleTimeout?.value;
	const access = system.access.map((a): CardRow => ({
		label: ACCESS[a.type] ?? a.type,
		value: dots(told('TLS', a.tlsProfile), a.unsecured && 'unsecured allowed', told('packet size', a.packetSize)),
		status: a.state,
		range: a.range,
	}));
	const communities = system.snmpCommunities.map((c): CardRow => ({ label: 'Community', value: [c.version, c.access].filter(Boolean).join(' '), range: c.range }));
	const all: Array<[string, CardRow[]]> = [
		['System', [
			...row('Name', system.name), ...row('Contact', system.contact), ...row('Location', system.location), ...row('Coordinates', system.coordinates),
			...row('CLLI code', system.clliCode), ...row('Login banner', system.loginBanner), ...row('Message of the day', system.messageOfTheDay),
			...row('Idle timeout', system.idleTimeout, idle === 'none' ? idle : `${idle} min`),
		]],
		['Users', system.users.map((user) => ({
			label: user.name,
			value: dots(user.access.join(', ') || 'no access', told('profile', user.profiles.join(', '))),
			status: user.state,
			range: user.range,
		}))],
		['AAA', system.aaaServers.map((s) => ({
			label: `${AAA[s.type] ?? s.type} ${s.index}`, value: s.address && [s.address, told('port', s.port)].filter(Boolean).join(' '), status: s.state, range: s.range,
		}))],
		// The communities are SNMP's.
		['Management', access.flatMap((a) => (a.label === ACCESS.snmp ? [a, ...communities] : [a]))],
		['Time', [
			...row('Time zone', system.timeZone),
			...system.ntpServers.map((s) => ({ label: 'NTP server', value: s.prefer ? `${s.address} prefer` : s.address, status: s.state, range: s.range })),
		]],
	];
	return all.filter(([, rows]) => rows.length).map(([title, children]) => ({ label: title, range: system.range, children }));
}

export function cards(model: Model): Cards | undefined {
	return model.system && { id: 'system', title: 'System', cards: basics(model.system), clab: clab(model) };
}
